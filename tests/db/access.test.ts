import { createClient } from "@supabase/supabase-js";
import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type pg from "pg";
import { actAs, denied, newUser, sandbox } from "./helpers";

const TABLES = ["profiles", "app_settings", "suppliers", "documents", "invoices", "line_items", "checks", "events"];
const NO_RIGHTS = "42501";

const addDoc = async (db: pg.Client, scope: string, guest: string | null = null) => {
  const id = randomUUID();
  await db.query("insert into documents (id, scope, source, file_name, file_hash, guest_id) values ($1,$2,'upload','x.pdf','x',$3)", [id, scope, guest]);
  await db.query("insert into invoices (document_id, invoice_number) values ($1, 'SECRET-1')", [id]);
  return id;
};
const sees = async (db: pg.Client, id: string) =>
  (await db.query("select (select count(*) from documents where id=$1) + (select count(*) from invoices where document_id=$1) + (select count(*) from events where document_id=$1) as n", [id])).rows[0].n;

describe("access rules", () => {
  it("row level security is on for every public table", () => sandbox(async (db) => {
    const { rows } = await db.query("select relname, relrowsecurity from pg_class where relnamespace='public'::regnamespace and relkind='r'");
    expect(rows.map((r) => r.relname).sort()).toEqual([...TABLES].sort());
    expect(rows.every((r) => r.relrowsecurity)).toBe(true);
  }));

  it("without sign-in every table and function is closed", () => sandbox(async (db) => {
    await actAs(db, null);
    for (const t of [...TABLES, "document_rows"]) expect(await denied(db, `select * from ${t}`), t).toBe(NO_RIGHTS);
    expect(await denied(db, "select * from overview_waiting('sample')")).toBe(NO_RIGHTS);
    expect(await denied(db, "select * from queue_documents('sample')")).toBe(NO_RIGHTS);
  }));

  it("the public key alone gets nothing over the network", async () => {
    const api = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY!);
    for (const t of TABLES) {
      const { data, error } = await api.from(t).select("*").limit(1);
      expect(error, t).not.toBeNull();
      expect(data, t).toBeNull();
    }
    const signUp = await api.auth.signUp({ email: `${randomUUID()}@docdesk.test`, password: randomUUID() });
    expect(signUp.error).not.toBeNull();
  });

  it("a signed-in user without a profile sees no rows", () => sandbox(async (db) => {
    const user = await newUser(db, null);
    await actAs(db, user);
    for (const t of ["documents", "invoices", "checks", "events", "app_settings", "profiles"]) {
      expect((await db.query(`select count(*) as n from ${t}`)).rows[0].n, t).toBe(0);
    }
  }));

  it("a guest reads sample and own documents only, even when asking directly", () => sandbox(async (db) => {
    const [guest, other] = [await newUser(db, "guest"), await newUser(db, "guest")];
    const live = await addDoc(db, "live");
    const mine = await addDoc(db, "guest", guest);
    const theirs = await addDoc(db, "guest", other);
    const sample = await addDoc(db, "sample");
    await actAs(db, guest);
    expect(await sees(db, sample)).toBe(3);
    expect(await sees(db, mine)).toBe(3);
    expect(await sees(db, live)).toBe(0);
    expect(await sees(db, theirs)).toBe(0);
    expect((await db.query("select count(*) as n from queue_documents('live')")).rows[0].n).toBe(0);
  }));

  it("nobody signed in can write or read bank hashes at this stage", () => sandbox(async (db) => {
    const users = [await newUser(db, "guest"), await newUser(db, "owner")];
    const id = await addDoc(db, "sample");
    for (const user of users) {
      await db.query("reset role");
      await actAs(db, user);
      expect(await denied(db, "update documents set file_name='hacked' where id=$1", [id])).toBe(NO_RIGHTS);
      expect(await denied(db, "delete from documents where id=$1", [id])).toBe(NO_RIGHTS);
      expect(await denied(db, "insert into documents (scope, source, file_name, file_hash) values ('sample','upload','x','x')")).toBe(NO_RIGHTS);
      expect(await denied(db, "update profiles set role='owner'")).toBe(NO_RIGHTS);
      expect(await denied(db, "select bank_hash from suppliers")).toBe(NO_RIGHTS);
    }
  }));

  it("the owner sees every scope", () => sandbox(async (db) => {
    const owner = await newUser(db, "owner");
    const ids = [await addDoc(db, "live"), await addDoc(db, "sample")];
    await actAs(db, owner);
    for (const id of ids) expect(await sees(db, id)).toBe(3);
  }));
});

describe("status rules", () => {
  it("logs each change and refuses impossible ones", () => sandbox(async (db) => {
    const id = await addDoc(db, "live");
    expect(await denied(db, "update documents set status='approved', decided_at=now() where id=$1", [id])).toBe("23514");
    await db.query("update documents set status='extracting' where id=$1", [id]);
    await db.query("update documents set status='needs_review', primary_reason='sum_mismatch' where id=$1", [id]);
    await db.query("update documents set status='approved', decided_at=now() where id=$1", [id]);
    const { rows } = await db.query("select from_status, to_status from events where document_id=$1 order by id", [id]);
    expect(rows.map((r) => `${r.from_status}>${r.to_status}`)).toEqual(["null>received", "received>extracting", "extracting>needs_review", "needs_review>approved"]);
    expect(await denied(db, "update documents set status='received', decided_at=null where id=$1", [id])).toBe("23514");
  }));
});
