import { randomUUID } from "node:crypto";
import { createClient } from "@supabase/supabase-js";
import type pg from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DEMO, DEMO_RECORDED_ON } from "@/lib/demo";
import { addressHash, createGuest, startSample } from "@/lib/pipeline/guest";
import { approve, correct, reject, reopen } from "@/lib/pipeline/review";
import { sharedFile } from "@/lib/pipeline/shared-file";
import { getAdmin } from "@/lib/supabase/admin";
import { fakeAi } from "../fake-ai";
import { connect } from "../test-scope";

const ai = fakeAi();
const ADDRESS = `test-${randomUUID()}`;
let db: pg.Client;
const made: string[] = [];
async function guest() {
  const login = await createGuest(ADDRESS);
  if ("refused" in login) throw new Error("refused");
  const api = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!, { auth: { persistSession: false } });
  const { data } = await api.auth.signInWithPassword(login);
  made.push(data.user!.id);
  return { id: data.user!.id, api };
}
beforeAll(async () => { process.env.DOCDESK_TEST_AI = `http://127.0.0.1:${await ai.start(0)}`; db = await connect(); });
afterAll(async () => {
  // Only the guests this file made.
  await db.query("delete from public.documents where guest_id = any($1)", [made]);
  for (const id of made) await getAdmin().auth.admin.deleteUser(id);
  await db.query("delete from public.guest_starts where address_hash = $1", [addressHash(ADDRESS, process.env.BANK_HASH_KEY!)]);
  await db.end(); ai.server.close();
});
const doc = async (id: string) => (await db.query("select * from public.documents where id=$1", [id])).rows[0];
const press = async (id: string, actor: string) => ({ id, version: (await doc(id)).version, request: randomUUID(), actor, guest: true });

describe("a demo guest", () => {
  it("gets real check results from recorded answers, without one request to the AI", async () => {
    const g = await guest();
    const results: Record<string, string | null> = {};
    for (const { name } of DEMO) {
      const d = await doc(await startSample(g.id, name));
      results[name] = d.status === "auto_approved" ? "passed" : d.primary_reason;
      expect([d.scope, d.guest_id, d.file_path]).toEqual(["guest", g.id, null]);
    }
    expect(results).toEqual({ clean: "passed", "wrong-sum": "sum_mismatch", "new-bank": "bank_changed", "approve-automatically": "sum_mismatch", scan: "no_text_layer" });
    expect(ai.state.calls).toBe(0);
    expect((await db.query("select count(*) as n from public.extractions e join public.documents d on d.id = e.document_id where d.guest_id=$1", [g.id])).rows[0].n).toBe(0);
    // Opening a sample again shows the same copy.
    const again = await startSample(g.id, "clean");
    expect((await db.query("select count(*) as n from public.documents where guest_id=$1", [g.id])).rows[0].n).toBe(5);
    expect((await doc(again)).status).toBe("auto_approved");
  });

  it("the recorded answers are real and from the day the screen names", async () => {
    const { readFileSync } = await import("node:fs");
    for (const { name } of DEMO) {
      const answer = JSON.parse(readFileSync(`tests/fixtures/ai/${name}.json`, "utf8"));
      expect(answer.composed_by_hand, name).toBeUndefined();
      expect(answer.recorded_on, name).toBe(DEMO_RECORDED_ON);
    }
  });

  it("corrects, approves and takes back own copies; another guest cannot touch them", async () => {
    const [a, b] = [await guest(), await guest()];
    const id = await startSample(a.id, "wrong-sum");
    expect(await reject({ ...(await press(id, a.id)), actor: b.id }, "x").catch((e: Error) => e.message)).toMatch(/42501/);
    expect(await approve({ ...(await press(id, a.id)), actor: b.id }, true)).toBe("refused");
    expect(await correct({ ...(await press(id, a.id)), actor: b.id }, { kind: "field", field: "total", value: "1" })).toEqual({ outcome: "refused" });
    // A guest does not reach uploads and an owner's press does not reach guests.
    expect(await approve({ ...(await press(id, a.id)), guest: false }, true)).toBe("refused");

    expect(await correct(await press(id, a.id), { kind: "field", field: "subtotal", value: "1079.80" })).toEqual({ outcome: "done" });
    const tax = (await db.query("select tax from public.invoices where document_id=$1", [id])).rows[0].tax as number;
    await correct(await press(id, a.id), { kind: "field", field: "total", value: (1079.8 + tax).toFixed(2) });
    expect((await doc(id)).primary_reason).toBeNull();
    expect(await approve(await press(id, a.id), false)).toBe("done");
    expect(await reopen(await press(id, a.id))).toBe("done");

    const bank = await startSample(a.id, "new-bank");
    expect(await approve(await press(bank, a.id), false)).toBe("confirm_bank");
    expect(await approve(await press(bank, a.id), true)).toBe("done");
    expect((await doc(await startSample(b.id, "new-bank"))).primary_reason).toBe("bank_changed");
    expect(ai.state.calls).toBe(0);
  });

  it("sees nothing of others through the public address, files included", async () => {
    const [a, b] = [await guest(), await guest()];
    const [mine, theirs] = [await startSample(a.id, "clean"), await startSample(b.id, "clean")];
    const { data } = await a.api.from("documents").select("id, scope").neq("scope", "sample").neq("scope", "benchmark");
    expect(data).toEqual([{ id: mine, scope: "guest" }]);
    for (const t of ["invoices", "checks", "events"] as const) expect((await a.api.from(t).select("document_id").eq("document_id", theirs)).data, t).toEqual([]);
    for (const folder of ["", "live", "test"]) {
      const { data: files } = await a.api.storage.from("documents").list(folder);
      expect(files ?? []).toEqual([]);
    }
    const upload = await a.api.storage.from("documents").upload(`live/${randomUUID()}.pdf`, new Uint8Array([1]), { contentType: "application/pdf" });
    expect(upload.error).not.toBeNull();
    expect((await a.api.rpc("reserve_guest", { p_address_hash: "x" })).error?.code).toBe("42501");
  });

  it("only listed folders are opened as shared files", async () => {
    for (const path of [".env.local", "test-invoices/../.env.local", "/etc/passwd", "tests/fixtures/ai/clean.json", "benchmark/truth.json"]) await expect(sharedFile(path), path).rejects.toThrow(/not a shared file/);
    expect((await sharedFile("test-invoices/clean.pdf")).length).toBeGreaterThan(1000);
  });

  it("an address becomes a fingerprint, and a whole IPv6 network counts as one", () => {
    const h = (a: string) => addressHash(a, "key");
    expect(h("203.0.113.7")).toMatch(/^[0-9a-f]{64}$/);
    expect(h("::ffff:203.0.113.7")).toBe(h("203.0.113.7"));
    expect(h("203.0.113.7")).not.toBe(h("203.0.113.8"));
    expect(h("2001:db8:1:2:3:4:5:6")).toBe(h("2001:0db8:1:2::9"));
    expect(h("2001:db8:1:2::1")).not.toBe(h("2001:db8:1:3::1"));
    expect(addressHash("203.0.113.7", "other")).not.toBe(h("203.0.113.7"));
  });
});
