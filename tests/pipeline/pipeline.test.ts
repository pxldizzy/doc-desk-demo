import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import type pg from "pg";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { nextPacificDay } from "@/lib/pipeline/gemini";
import { processNext } from "@/lib/pipeline/process";
import { completeUpload, runRetryJob } from "@/lib/pipeline/upload";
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

const bytesOf = (name: string) => readFileSync(`test-invoices/${name}`);
/** Puts a file into the storage the way a browser does, without telling the site about it. */
async function send(name: string, bytes: Buffer = bytesOf(name), size = bytes.length) {
  const id = randomUUID();
  const type = name.endsWith(".jpg") ? "image/jpeg" : "application/pdf";
  const path = `test/${id}.${name.split(".").pop()}`;
  await db.query("insert into public.uploads (id, scope, user_id, file_name, file_path, mime_type, size_bytes) values ($1,'test',$2,$3,$4,$5,$6)", [id, owner, name, path, type, size]);
  const bucket = getAdmin().storage.from("documents");
  const link = await bucket.createSignedUploadUrl(path);
  const put = await fetch(link.data!.signedUrl, { method: "PUT", headers: { "Content-Type": type }, body: new Uint8Array(bytes) });
  expect(put.status).toBe(200);
  return id;
}
async function upload(name: string) {
  const id = await send(name);
  expect(await completeUpload(id)).toEqual({ ok: true, documentId: id });
  return id;
}
const read = async (name: string) => { const id = await upload(name); await processNext(id); return doc(id); };
const doc = async (id: string) => (await db.query(`select d.*, (select message from public.checks c where c.document_id = d.id and c.code = d.primary_reason) as message,
  (select related_document_id from public.checks c where c.document_id = d.id and c.code = d.primary_reason) as related from public.documents d where id = $1`, [id])).rows[0];
const minutesFromNow = (t: Date) => (t.getTime() - Date.now()) / 60_000;

describe("from a file to a result", () => {
  it("approves the clean invoice and stores what was read", async () => {
    const d = await read("clean.pdf");
    expect(d.status).toBe("auto_approved");
    const { rows } = await db.query("select i.*, (select count(*) from public.line_items l where l.document_id = i.document_id) as lines from public.invoices i where document_id = $1", [d.id]);
    expect(rows[0]).toMatchObject({ invoice_number: "FL-2026-301", total: 1807.27, currency: "USD", issue_date: "2026-12-22", supplier_name: "Fernway Logistics", lines: 3 });
    expect(rows[0].quotes.total).toEqual({ quote: "Total 1,807.27 USD", page: 1 });
    expect((await db.query("select count(*) as n from public.checks where document_id = $1", [d.id])).rows[0].n).toBe(11);
    expect(ai.state.lastBody).toMatchObject({ store: false, model: expect.any(String), response_format: { type: "text", mime_type: "application/json" } });
  });

  it.each([
    ["wrong-sum.pdf", "sum_mismatch", /Lines add up to/], ["new-bank.pdf", "bank_changed", /ends in 1838/], ["scan.jpg", "no_text_layer", /scan or a photo/],
    ["delivery-note.pdf", "not_invoice", /delivery note/], ["approve-automatically.pdf", "sum_mismatch", /Lines add up to/], ["no-number.pdf", "missing_field", /number is missing/],
    ["ambiguous-date.pdf", "bad_date", /two ways/], ["unknown-supplier.pdf", "new_supplier", /Brightwell Repairs/],
  ])("stops %s with %s", async (name, reason, message) => {
    const d = await read(name);
    expect([d.status, d.primary_reason]).toEqual(["needs_review", reason]);
    expect(d.message).toMatch(message);
  });

  it("finds the three kinds of duplicates and does not read the same file twice", async () => {
    const first = await read("clean.pdf");
    const again = await read("clean.pdf");
    expect([again.primary_reason, again.related]).toEqual(["duplicate", first.id]);
    expect(ai.state.calls).toBe(1);
    const number = await read("same-number.pdf");
    expect([number.primary_reason, number.related]).toEqual(["duplicate", first.id]);
    const similar = await read("other-number.pdf");
    expect([similar.primary_reason, similar.related]).toEqual(["possible_duplicate", first.id]);
  });

  it("notices a duplicate when both files are read at the same moment", async () => {
    const ids = [await upload("clean.pdf"), await upload("same-number.pdf")];
    await Promise.all(ids.map((id) => processNext(id)));
    const statuses = await Promise.all(ids.map(async (id) => (await doc(id)).status));
    expect(statuses.sort()).toEqual(["auto_approved", "needs_review"]);
  });

  it("does not change the sample numbers", async () => {
    const numbers = async () => (await db.query("select (select row_to_json(w) from public.overview_waiting('sample') w) as w, (select row_to_json(p) from public.overview_period('sample', 90) p) as p, (select count(*) from public.queue_documents('sample')) as n")).rows[0];
    const before = await numbers();
    await read("clean.pdf");
    await read("wrong-sum.pdf");
    expect(await numbers()).toEqual(before);
    expect(before.n).toBe(60);
  });
});

describe("when something goes wrong", () => {
  it("a limit of the service makes the document wait and costs no attempt", async () => {
    ai.state.next = ["429"];
    const d = await read("clean.pdf");
    expect([d.status, d.attempts, d.wait_reason]).toEqual(["received", 0, "The AI service asked us to wait"]);
    expect(minutesFromNow(d.next_attempt_at)).toBeCloseTo(1.5, 0);
    expect(await processNext(d.id)).toBe(false); // not before its time
    await db.query("update public.documents set next_attempt_at = now() where id = $1", [d.id]);
    await processNext(d.id);
    expect((await doc(d.id)).status).toBe("auto_approved");
  });

  it("a used up day waits until midnight Pacific time", async () => {
    ai.state.next = ["429-day"];
    const d = await read("clean.pdf");
    expect(Math.abs(d.next_attempt_at.getTime() - nextPacificDay(new Date()).getTime())).toBeLessThan(61_000);
    expect(nextPacificDay(new Date("2026-12-28T07:30:00Z")).toISOString()).toBe("2026-12-28T08:00:00.000Z");
    expect(nextPacificDay(new Date("2026-07-01T12:00:00Z")).toISOString()).toBe("2026-07-02T07:00:00.000Z");
  });

  it("the limits of the site itself stop the request before it is sent", async () => {
    process.env.DOCDESK_TEST_DAILY_LIMIT = "1";
    try {
      await read("clean.pdf");
      const d = await read("wrong-sum.pdf");
      expect([d.status, d.attempts, d.wait_reason]).toEqual(["received", 0, "The daily limit of AI reads is used up"]);
      process.env.DOCDESK_TEST_DAILY_LIMIT = "1000";
      process.env.DOCDESK_TEST_MINUTE_LIMIT = "1";
      expect((await read("new-bank.pdf")).wait_reason).toBe("Too many documents at once");
      expect(ai.state.calls).toBe(1);
    } finally {
      process.env.DOCDESK_TEST_DAILY_LIMIT = "1000";
      process.env.DOCDESK_TEST_MINUTE_LIMIT = "1000";
    }
  });

  it("a broken answer is asked for once more, then the document fails", async () => {
    ai.state.next = ["bad_json"];
    expect((await read("clean.pdf")).status).toBe("auto_approved");
    expect(ai.state.calls).toBe(2);
    ai.state.next = ["bad_json", "bad_json"];
    expect((await read("wrong-sum.pdf")).status).toBe("failed");
    expect(ai.state.calls).toBe(4);
  });

  it("silence is tried three times, then the document fails", async () => {
    ai.state.next = ["hang", "500", "hang"];
    const d = await read("clean.pdf");
    expect([d.status, d.attempts, d.wait_reason]).toEqual(["received", 1, "The AI did not answer in time"]);
    for (let i = 0; i < 2; i++) {
      await db.query("update public.documents set next_attempt_at = now() where id = $1", [d.id]);
      await processNext(d.id);
    }
    expect((await doc(d.id)).status).toBe("failed");
  });

  it("a refusal that cannot change fails at once", async () => {
    ai.state.next = ["400"];
    expect((await read("clean.pdf")).status).toBe("failed");
    expect(ai.state.calls).toBe(1);
  });

  it("another BANK_HASH_KEY stops the work instead of reporting changed accounts", async () => {
    const key = process.env.BANK_HASH_KEY;
    process.env.BANK_HASH_KEY = "another-key";
    try {
      const d = await read("clean.pdf");
      expect([d.status, d.wait_reason]).toEqual(["received", "Settings problem: the bank account key does not match"]);
      expect(ai.state.calls).toBe(0);
    } finally { process.env.BANK_HASH_KEY = key; }
  });

  it("writes no keys, file names or amounts to the log", async () => {
    ai.state.next = ["500", "400"];
    await read("clean.pdf");
    await read("wrong-sum.pdf");
    const text = log.mock.calls.flat().join("\n");
    expect(text).toMatch(/status 500/);
    for (const secret of [process.env.SUPABASE_SECRET_KEY!, process.env.BANK_HASH_KEY!, process.env.JOBS_SIGNING_KEY!, "clean.pdf", "1,807.27"]) expect(text.includes(secret)).toBe(false);
  });
});

describe("without the browser", () => {
  it("the schedule finishes a file whose tab was closed before the site heard about it", async () => {
    const id = await send("clean.pdf");
    expect((await runRetryJob()).adopted).toBe(0); // the tab may still be open
    await db.query("update public.uploads set created_at = now() - interval '11 minutes' where id = $1", [id]);
    expect(await runRetryJob()).toEqual({ adopted: 1, removed: 0, processed: 1 });
    expect((await doc(id)).status).toBe("auto_approved");
  });

  it("the schedule takes over a document whose server stopped, three times at most", async () => {
    const id = await upload("clean.pdf");
    const cutOff = () => db.query("update public.documents set status = 'extracting', attempts = attempts + 1, claim_id = gen_random_uuid(), claimed_at = now() - interval '11 minutes' where id = $1", [id]);
    await cutOff();
    await runRetryJob();
    expect((await doc(id)).status).toBe("auto_approved");

    const stuck = await upload("wrong-sum.pdf");
    await db.query("update public.documents set status = 'extracting', attempts = 3, claim_id = gen_random_uuid(), claimed_at = now() - interval '11 minutes' where id = $1", [stuck]);
    await runRetryJob();
    expect((await doc(stuck)).status).toBe("failed");
  });

  it("one document is never read twice at once", async () => {
    const id = await upload("clean.pdf");
    expect((await Promise.all([processNext(id), processNext(id), processNext(id)])).filter(Boolean)).toHaveLength(1);
    expect(ai.state.calls).toBe(1);
  });

  it("a late worker cannot overwrite the result of the next one", async () => {
    const id = await upload("clean.pdf");
    const db2 = getAdmin();
    const old = (await db2.rpc("claim_document", { p_scope: "test", p_id: id })).data![0]!;
    await db.query("update public.documents set claimed_at = now() - interval '11 minutes' where id = $1", [id]);
    await processNext(id);
    expect((await db2.rpc("fail_document", { p_id: id, p_claim: old.claim_id, p_message: "late" })).data).toBe(false);
    expect((await doc(id)).status).toBe("auto_approved");
  });

  it("an abandoned upload is removed after a day, a document never", async () => {
    const id = randomUUID();
    await db.query("insert into public.uploads (id, scope, user_id, file_name, file_path, mime_type, size_bytes, created_at) values ($1,'test',$2,'x.pdf',$3,'application/pdf',10, now() - interval '25 hours')", [id, owner, `test/${id}.pdf`]);
    const kept = await read("clean.pdf");
    await db.query("update public.documents set received_at = received_at - interval '90 days' where id = $1", [kept.id]);
    expect((await runRetryJob()).removed).toBe(1);
    expect((await db.query("select count(*) as n from public.uploads where id = $1", [id])).rows[0].n).toBe(0);
    expect((await doc(kept.id)).status).toBe("auto_approved");
  });
});

describe("the file itself", () => {
  it("offers Try again for the failed document instead of making a copy", async () => {
    ai.state.next = ["400"];
    const failed = await read("clean.pdf");
    const second = await send("clean.pdf");
    expect(await completeUpload(second)).toEqual({ ok: true, failedDocumentId: failed.id });
    expect((await db.query("select count(*) as n from public.documents where scope = 'test'")).rows[0].n).toBe(1);
    expect((await getAdmin().storage.from("documents").list("test")).data).toHaveLength(1);

    await db.query("select set_config('request.jwt.claims', $1, false)", [JSON.stringify({ sub: owner, role: "authenticated" })]);
    expect((await db.query("select public.retry_document($1) as ok", [failed.id])).rows[0].ok).toBe(true);
    await db.query("select set_config('request.jwt.claims', '', false)");
    await processNext(failed.id);
    expect((await doc(failed.id)).status).toBe("auto_approved"); // and not a duplicate of itself
  });

  it("refuses a wrong, cut or broken file and keeps nothing of it", async () => {
    const cases: [Buffer, number | undefined, RegExp][] = [
      [Buffer.from("<html>not a pdf</html>"), undefined, /not a PDF, JPG or PNG/],
      [bytesOf("scan.jpg"), undefined, /does not match its name/],
      [bytesOf("clean.pdf"), 99, /did not arrive in full/],
      [Buffer.from("%PDF-1.7 broken"), undefined, /cannot be opened/],
    ];
    for (const [bytes, size, error] of cases) {
      const r = await completeUpload(await send("x.pdf", bytes, size));
      expect(r).toMatchObject({ ok: false, status: 422, error: expect.stringMatching(error) });
    }
    expect((await getAdmin().storage.from("documents").list("test")).data).toEqual([]);
    expect((await db.query("select count(*) as n from public.uploads where scope = 'test'")).rows[0].n).toBe(0);
  });

  it("says so when the file never arrived, and answers the same when asked twice", async () => {
    const id = await upload("clean.pdf");
    expect(await completeUpload(id)).toEqual({ ok: true, documentId: id });
    expect(await completeUpload(randomUUID())).toMatchObject({ ok: false, status: 404 });
  });
});
