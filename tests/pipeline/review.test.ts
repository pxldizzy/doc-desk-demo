import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { processNext } from "@/lib/pipeline/process";
import { approve, correct, refresh, reject, reopen, type Change } from "@/lib/pipeline/review";
import { completeUpload } from "@/lib/pipeline/upload";
import { getAdmin } from "@/lib/supabase/admin";
import { fakeAi } from "../fake-ai";
import { connect, resetTestScope } from "../test-scope";

const ai = fakeAi();
let db: pg.Client;
let owner: string;
const log = vi.spyOn(console, "error").mockImplementation(() => {});

beforeAll(async () => {
  process.env.DOCDESK_TEST_AI = `http://127.0.0.1:${await ai.start(0)}`;
  db = await connect();
  owner = (await db.query("select user_id from public.profiles where role = 'owner'")).rows[0].user_id;
});
beforeEach(async () => { await resetTestScope(db); ai.state.calls = 0; ai.state.next = []; log.mockClear(); });
afterAll(async () => { await resetTestScope(db); await db.end(); ai.server.closeAllConnections(); ai.server.close(); });

async function read(name: string) {
  const id = randomUUID();
  const type = name.endsWith(".jpg") ? "image/jpeg" : "application/pdf";
  const path = `test/${id}.${name.split(".").pop()}`;
  const bytes = readFileSync(`test-invoices/${name}`);
  await db.query("insert into public.uploads (id, scope, user_id, file_name, file_path, mime_type, size_bytes) values ($1,'test',$2,$3,$4,$5,$6)", [id, owner, name, path, type, bytes.length]);
  const link = await getAdmin().storage.from("documents").createSignedUploadUrl(path);
  await fetch(link.data!.signedUrl, { method: "PUT", headers: { "Content-Type": type }, body: new Uint8Array(bytes) });
  await completeUpload(id);
  await processNext(id);
  return id;
}
const doc = async (id: string) => (await db.query(`select d.status, d.version, d.primary_reason, d.reject_reason, d.decided_by, d.decided_at, d.supplier_id, i.*,
  (select array_agg(c.code::text order by c.code) from public.checks c where c.document_id = d.id and c.result = 'fail') as failed
  from public.documents d left join public.invoices i on i.document_id = d.id where d.id = $1`, [id])).rows[0];
const press = async (id: string, request: string = randomUUID()) => ({ id, version: (await doc(id)).version as number, request, actor: owner });
const edit = async (id: string, change: Change) => correct(await press(id), change);
const field = (name: string, value: string) => ({ kind: "field", field: name, value }) as Change;
const edits = async (id: string) => (await db.query("select field, line, old_value, new_value from public.field_edits where document_id = $1 order by id", [id])).rows;
const last = async (id: string) => (await db.query("select from_status, to_status, actor_id, actor_label, message, details from public.events where document_id = $1 order by id desc limit 1", [id])).rows[0];
const known = async () => (await db.query("select s.name, a.bank_last4 from public.suppliers s left join public.supplier_accounts a on a.supplier_id = s.id where s.scope = 'test' order by 1, 2")).rows.map((r) => `${r.name} ${r.bank_last4}`);
const messageOf = async (id: string, code: string) => (await db.query("select result, message from public.checks where document_id = $1 and code = $2", [id, code])).rows[0];

describe("corrections", () => {
  it("keeps both values, checks again at once and waits for a person", async () => {
    const id = await read("wrong-sum.pdf");
    expect((await doc(id)).failed).toEqual(["sum_mismatch"]);
    const before = await doc(id);
    expect(await edit(id, field("subtotal", "1 079,80"))).toEqual({ outcome: "done" });
    const half = await doc(id);
    expect(half.subtotal).toBe(1079.8);
    expect(half.failed).toEqual(["sum_mismatch"]);
    expect((await messageOf(id, "sum_mismatch")).message).toMatch(/Subtotal and tax add up to/);
    await edit(id, field("total", String(Math.round((1079.8 + (before.tax ?? 0)) * 100) / 100)));
    const right = await doc(id);
    expect([right.status, right.failed, right.primary_reason, right.version]).toEqual(["needs_review", null, null, 3]);
    expect(right.ai_values).toMatchObject({ subtotal: before.subtotal, total: before.total, quote_check: "pass" });
    expect(right.quotes).toEqual(before.quotes);
    expect((await edits(id))[0]).toEqual({ field: "subtotal", line: null, old_value: String(before.subtotal), new_value: "1079.8" });
    expect(ai.state.calls).toBe(1);
  });

  it("a lost bank account: typed by a person it is compared, left empty the invoice can still be approved", async () => {
    const id = await read("wrong-sum.pdf");
    const [before, accounts] = [await doc(id), await known()];
    await edit(id, field("subtotal", "1 079,80"));
    await edit(id, field("total", String(Math.round((1079.8 + (before.tax ?? 0)) * 100) / 100)));
    expect((await doc(id)).failed).toBeNull();
    expect(await edit(id, field("bank_account", ""))).toEqual({ outcome: "done" });
    expect([(await doc(id)).failed, (await doc(id)).primary_reason]).toEqual([["missing_field"], "missing_field"]);
    expect((await messageOf(id, "missing_field")).message).toBe(`Bank account was not found, but earlier invoices from ${before.supplier_name} had one`);
    await edit(id, field("bank_account", "TEST-0000-1111"));
    expect((await doc(id)).failed).toEqual(["bank_changed"]);
    await edit(id, field("bank_account", before.bank_account));
    expect((await doc(id)).failed).toBeNull();
    await edit(id, field("bank_account", ""));
    expect(await approve(await press(id), false)).toBe("done");
    expect((await last(id)).details).toMatchObject({ failed: ["missing_field"], bank_confirmed: false });
    expect(await known()).toEqual(accounts);
  });

  it("typing the same value changes nothing, a value that cannot be read is refused", async () => {
    const id = await read("wrong-sum.pdf");
    expect(await edit(id, field("currency", "eur"))).toEqual({ outcome: "done" });
    for (const [name, value, words] of [["total", "1,234", /1234 or 1.234/], ["total", "abc", /Write a number/], ["issue_date", "03/04/2026", /2026-12-31/], ["currency", "euros", /three letters/]] as const) {
      expect(await edit(id, field(name, value)), value).toEqual({ problem: expect.stringMatching(words) });
    }
    expect((await doc(id)).version).toBe(1);
    expect(await edits(id)).toEqual([]);
  });

  it("lines can be changed, added and removed", async () => {
    const id = await read("wrong-sum.pdf");
    const lines = (await db.query("select description, quantity, unit_price, amount from public.line_items where document_id = $1 order by position", [id])).rows as { description: string; quantity: number; unit_price: number; amount: number }[];
    const raw = lines.map((l) => ({ description: l.description, quantity: String(l.quantity), unit_price: String(l.unit_price), amount: String(l.amount) }));
    const missing = 1169.8 - 1079.8;
    expect(await edit(id, { kind: "lines", lines: [...raw, { description: "Delivery", quantity: "1", unit_price: "90", amount: missing.toFixed(2) }] })).toEqual({ outcome: "done" });
    expect((await doc(id)).failed).toBeNull();
    expect(await edits(id)).toEqual([{ field: "line", line: lines.length + 1, old_value: null, new_value: "Delivery: 1 × 90 = 90.00" }]);
    expect(await edit(id, { kind: "lines", lines: raw.slice(1) })).toEqual({ outcome: "done" });
    expect((await doc(id)).failed).toEqual(["sum_mismatch"]);
    expect(await edit(id, { kind: "lines", lines: [{ ...raw[0]!, amount: "x" }] })).toMatchObject({ problem: expect.stringMatching(/^Line 1\. Amount/), line: 0 });
  });

  it("a missing number and an unclear date are filled in by a person", async () => {
    const number = await read("no-number.pdf");
    expect(await approve(await press(number), false)).toBe("missing");
    await edit(number, field("invoice_number", "HP-77"));
    expect((await doc(number)).failed).toBeNull();
    const date = await read("ambiguous-date.pdf");
    expect(await approve(await press(date), false)).toBe("missing");
    await edit(date, field("issue_date", "2026-12-03"));
    expect((await doc(date)).failed ?? []).not.toContain("bad_date");
  });

  it("a corrected account and supplier are compared with what is known", async () => {
    const id = await read("new-bank.pdf");
    expect((await doc(id)).failed).toEqual(["bank_changed"]);
    await edit(id, field("bank_account", "TEST-0000-4821"));
    expect((await doc(id)).failed ?? []).not.toContain("quote_not_found");
    await edit(id, field("tax_id", "TEST-TAX-9999"));
    expect((await doc(id)).failed).toEqual(["new_supplier"]);
  });

  it("a document taken for something else becomes an invoice", async () => {
    const id = await read("delivery-note.pdf");
    expect(await approve(await press(id), false)).toBe("missing");
    expect(await edit(id, { kind: "invoice" })).toEqual({ outcome: "done" });
    const d = await doc(id);
    expect(d.failed).not.toContain("not_invoice");
    expect(await edits(id)).toEqual([{ field: "is_invoice", line: null, old_value: "no", new_value: "yes" }]);
    expect(d.ai_values.lines).toBeInstanceOf(Array);
  });
});

describe("decisions", () => {
  it("approves with a failed check and writes it down", async () => {
    const id = await read("wrong-sum.pdf");
    expect(await approve(await press(id), false)).toBe("done");
    const d = await doc(id);
    expect([d.status, d.decided_by, d.primary_reason]).toEqual(["approved", owner, "sum_mismatch"]);
    expect(await last(id)).toMatchObject({ to_status: "approved", actor_id: owner, actor_label: "User", details: { failed: ["sum_mismatch"], bank_confirmed: false } });
  });

  it("the same press twice, even at once, gives one decision and one line of history", async () => {
    const id = await read("wrong-sum.pdf");
    const p = await press(id);
    const answers = await Promise.all([approve(p, false), approve(p, false), approve(p, false)]);
    expect(answers).toEqual(["done", "done", "done"]);
    expect(await approve(p, false)).toBe("done");
    expect((await db.query("select count(*) as n from public.events where document_id = $1 and to_status = 'approved'", [id])).rows[0].n).toBe(1);
  });

  it("another tab cannot overwrite a decision or a correction", async () => {
    const id = await read("wrong-sum.pdf");
    const old = await press(id);
    await edit(id, field("tax_id", "X-1"));
    expect(await approve(old, false)).toBe("stale");
    expect(await correct({ ...old, request: randomUUID() }, field("total", "5"))).toEqual({ outcome: "stale" });
    expect(await reject(await press(id), "Wrong amounts")).toBe("done");
    expect(await approve(await press(id), false)).toBe("decided");
    expect(await edit(id, field("total", "5"))).toEqual({ outcome: "decided" });
    expect([(await doc(id)).status, (await doc(id)).reject_reason]).toEqual(["rejected", "Wrong amounts"]);
  });

  it("a rejection needs a reason", async () => {
    const id = await read("wrong-sum.pdf");
    expect(await reject(await press(id), "  ")).toBe("missing");
    expect((await doc(id)).status).toBe("needs_review");
  });

  it("only the owner decides, whatever the server is told", async () => {
    const id = await read("wrong-sum.pdf");
    await expect(reject({ ...(await press(id)), actor: randomUUID() }, "x")).rejects.toThrow("42501");
  });

  it("another BANK_HASH_KEY stops decisions", async () => {
    const id = await read("wrong-sum.pdf");
    const right = process.env.BANK_HASH_KEY;
    process.env.BANK_HASH_KEY = "another";
    try { expect(await approve(await press(id), false)).toBe("key"); } finally { process.env.BANK_HASH_KEY = right; }
    expect((await doc(id)).status).toBe("needs_review");
  });
});

describe("what becomes known", () => {
  it("a new account needs its own confirmation, then both accounts are known", async () => {
    const id = await read("new-bank.pdf");
    expect(await approve(await press(id), false)).toBe("confirm_bank");
    expect(await known()).not.toContain("Harbor & Pine Supplies 1838");
    expect(await approve(await press(id), true)).toBe("done");
    expect((await known()).filter((k) => k.startsWith("Harbor"))).toEqual(["Harbor & Pine Supplies 1838", "Harbor & Pine Supplies 4821"]);
    expect((await last(id)).details).toEqual({ failed: ["bank_changed"], bank_confirmed: true });
  });

  it("rejecting or only correcting teaches nothing", async () => {
    const before = await known();
    const id = await read("new-bank.pdf");
    await edit(id, field("invoice_number", "HP-1"));
    await reject(await press(id), "Supplier did not confirm the new account");
    const other = await read("unknown-supplier.pdf");
    await reject(await press(other), "Not our supplier");
    expect(await known()).toEqual(before);
  });

  it("returning an approval forgets the supplier, checks the waiting invoices again and names those that passed", async () => {
    const first = await read("unknown-supplier.pdf");
    const second = await read("unknown-supplier.pdf"); // the same file: waits as a duplicate and as a new supplier
    expect((await doc(second)).failed).toEqual(["duplicate", "new_supplier"]);
    await approve(await press(first), false);
    expect((await known()).some((k) => k.startsWith("Brightwell"))).toBe(true);
    expect([(await doc(second)).failed, (await doc(second)).status]).toEqual([["duplicate"], "needs_review"]);

    // An invoice that passed only because the supplier was known.
    const supplier = (await doc(first)).supplier_id;
    const passed = randomUUID();
    await db.query("insert into public.documents (id, scope, source, file_name, file_hash) values ($1,'test','upload','later.pdf','later')", [passed]);
    await db.query("insert into public.invoices (document_id, supplier_name, bank_account) select $1, supplier_name, bank_account from public.invoices where document_id = $2", [passed, first]);
    await db.query("update public.documents set status = 'extracting' where id = $1", [passed]);
    await db.query("update public.documents set status = 'auto_approved', decided_at = now(), supplier_id = $2 where id = $1", [passed, supplier]);

    expect(await reopen(await press(first))).toBe("done");
    const back = await doc(first);
    expect([back.status, back.decided_at, back.decided_by, back.failed]).toEqual(["needs_review", null, null, ["new_supplier"]]);
    expect((await known()).some((k) => k.startsWith("Brightwell"))).toBe(false);
    expect((await doc(second)).failed).toEqual(["duplicate", "new_supplier"]);
    expect(await last(first)).toMatchObject({ from_status: "approved", to_status: "needs_review", actor_id: owner, details: { passed: [passed] } });
    expect((await last(first)).details.forgotten.sort()).toEqual(["account", "supplier"]);
    expect((await doc(passed)).status).toBe("auto_approved");
  });

  it("another approval of the same account keeps it known", async () => {
    const first = await read("new-bank.pdf");
    const second = await read("new-bank.pdf");
    await approve(await press(first), true);
    expect((await doc(second)).failed).toEqual(["duplicate"]);
    await approve(await press(second), false);
    await reopen(await press(first));
    expect(await known()).toContain("Harbor & Pine Supplies 1838");
    expect((await last(first)).details).toEqual({ forgotten: [], passed: [] });
    await reopen(await press(second));
    expect(await known()).not.toContain("Harbor & Pine Supplies 1838");
  });

  it("a known supplier without any confirmed account is not trusted with the first one", async () => {
    const id = await read("unknown-supplier.pdf");
    await edit(id, field("bank_account", ""));
    await approve(await press(id), false);
    const next = await read("unknown-supplier.pdf");
    expect((await doc(next)).failed).toEqual(["bank_changed", "duplicate"]);
    expect((await messageOf(next, "bank_changed")).message).toMatch(/no account of Brightwell Repairs was confirmed/);
  });

  it("an auto-approved document can be returned and then counts as decided by a person", async () => {
    const numbers = async () => (await db.query("select processed, no_touch from public.overview_period('test', 7)")).rows[0];
    const id = await read("clean.pdf");
    expect(await numbers()).toEqual({ processed: 1, no_touch: 1 });
    expect(await reopen(await press(id))).toBe("done");
    expect(await numbers()).toEqual({ processed: 0, no_touch: 0 });
    expect((await doc(id)).primary_reason).toBeNull();
    expect((await db.query("select * from public.overview_reasons('test')")).rows).toEqual([]);
    expect(await approve(await press(id), false)).toBe("done");
    expect(await numbers()).toEqual({ processed: 1, no_touch: 0 });
  });

  it("checking again changes nothing when nothing is new", async () => {
    for (const name of ["wrong-sum.pdf", "scan.jpg", "delivery-note.pdf", "new-bank.pdf", "ambiguous-date.pdf"]) {
      const id = await read(name);
      expect(await refresh(id), name).toBe("same");
    }
    expect(ai.state.calls).toBe(5);
  });
});
