import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type pg from "pg";
import { actAs, denied, newUser, sandbox } from "./helpers";

const NO_RIGHTS = "42501";
const X = "gen_random_uuid()";
const SERVER_ONLY = [
  `select review_gate(${X}, 1, ${X}, ${X}, array['needs_review']::doc_status[])`, `select facts_for(${X}, '{}')`, `select store_checks(${X}, '{}', '{}')`,
  `select save_correction(${X}, 1, ${X}, ${X}, '{}', '[]', '{}', '{}')`, `select refresh_checks(${X}, 1, '{}', '{}', '{}')`,
  `select approve_document(${X}, 1, ${X}, ${X}, '{}', '{}', true, null, null)`, `select reject_document(${X}, 1, ${X}, ${X}, 'x')`,
  `select reopen_document(${X}, 1, ${X}, ${X})`, `select waiting_relatives(${X})`, "select * from review_actions", "select bank_hash from supplier_accounts",
  "insert into field_edits (document_id, field, new_value, actor_label) select id, 'total', '1', 'x' from documents limit 1", "delete from supplier_accounts",
];
const waiting = async (db: pg.Client, scope = "live") => {
  const id = randomUUID();
  await db.query("insert into documents (id, scope, source, file_name, file_hash) values ($1,$2,'upload','x.pdf',$3)", [id, scope, id]);
  await db.query("insert into invoices (document_id, supplier_name, invoice_number, issue_date, currency, total) values ($1,'Zed','Z-1','2026-12-01','EUR',10)", [id]);
  await db.query("update documents set status='extracting' where id=$1", [id]);
  await db.query("update documents set status='needs_review', primary_reason='new_supplier' where id=$1", [id]);
  return id;
};
const statusOf = async (db: pg.Client, id: string) => (await db.query("select status from documents where id=$1", [id])).rows[0].status;

describe("stage 3 rights", () => {
  it("nobody signed in can correct, decide or see fingerprints directly", () => sandbox(async (db) => {
    for (const user of [null, await newUser(db, null), await newUser(db, "guest"), await newUser(db, "owner")]) {
      await db.query("reset role");
      await actAs(db, user);
      for (const sql of SERVER_ONLY) expect(await denied(db, sql), sql).toBe(NO_RIGHTS);
    }
  }));

  it("the server refuses a guest and a stranger, and any change of sample data", () => sandbox(async (db) => {
    const [owner, guest] = [(await db.query("select user_id from profiles where role='owner'")).rows[0].user_id, await newUser(db, "guest")];
    const id = await waiting(db);
    for (const who of [guest, randomUUID()]) expect(await denied(db, "select reject_document($1,1,gen_random_uuid(),$2,'x')", [id, who])).toBe(NO_RIGHTS);
    const sample = (await db.query("select id, status, version from documents where scope='sample'")).rows;
    for (const d of sample) {
      expect((await db.query("select reject_document($1,$2,gen_random_uuid(),$3,'x') as r", [d.id, d.version, owner])).rows[0].r).toBe("refused");
      expect((await db.query("select reopen_document($1,$2,gen_random_uuid(),$3) as r", [d.id, d.version, owner])).rows[0].r).toBe("refused");
    }
    const approved = sample.find((d) => d.status === "approved").id;
    expect(await denied(db, "update documents set status='needs_review', decided_at=null where id=$1", [approved])).toBe("23514");
    expect((await db.query("select id, status, version from documents where scope='sample'")).rows).toEqual(sample);
  }));

  it("corrections are visible exactly with their document", () => sandbox(async (db) => {
    const id = await waiting(db);
    await db.query("insert into field_edits (document_id, field, old_value, new_value, actor_label) values ($1,'total','1','2','User')", [id]);
    const count = async () => (await db.query("select count(*) as n from field_edits where document_id=$1", [id])).rows[0].n;
    await actAs(db, await newUser(db, "guest"));
    expect(await count()).toBe(0);
    await db.query("reset role");
    await actAs(db, await newUser(db, "owner"));
    expect(await count()).toBe(1);
  }));
});

describe("decisions in the database", () => {
  it("the same request is answered once more without a second decision", () => sandbox(async (db) => {
    const owner = (await db.query("select user_id from profiles where role='owner'")).rows[0].user_id;
    const [id, request] = [await waiting(db), randomUUID()];
    const reject = async (v: number, r: string) => (await db.query("select reject_document($1,$2,$3,$4,'No') as r", [id, v, r, owner])).rows[0].r;
    expect(await reject(2, randomUUID())).toBe("stale");
    expect(await reject(1, request)).toBe("done");
    expect(await reject(1, request)).toBe("done");
    expect(await reject(1, randomUUID())).toBe("decided");
    expect((await db.query("select count(*) as n from events where document_id=$1 and to_status='rejected'", [id])).rows[0].n).toBe(1);
    expect((await db.query("select reopen_document($1,2,gen_random_uuid(),$2) as r", [id, owner])).rows[0].r).toBe("done");
    expect(await statusOf(db, id)).toBe("needs_review");
  }));

  it("every supplier account loaded before is known, with the same fingerprint", () => sandbox(async (db) => {
    const { rows } = await db.query(`select s.id from suppliers s where s.bank_hash is not null and not exists
      (select 1 from supplier_accounts a where a.supplier_id = s.id and a.bank_hash = s.bank_hash and a.bank_last4 = s.bank_last4)`);
    expect(rows).toEqual([]);
    expect((await db.query("select count(*) as n from supplier_accounts a join suppliers s on s.id = a.supplier_id where s.scope = 'sample'")).rows[0].n).toBe(7);
  }));

  it("the CSV holds approved documents only, as many as the tabs count", () => sandbox(async (db) => {
    await actAs(db, await newUser(db, "owner"));
    for (const [days, reason] of [[null, null], [30, null], [null, "new_supplier"]]) {
      const c = (await db.query("select * from queue_counts('sample', null, $1, $2)", [reason, days])).rows[0];
      const rows = (await db.query("select status from export_documents('sample', array['approved','auto_approved','rejected']::doc_status[], null, $1, $2)", [reason, days])).rows;
      expect(rows.length).toBe(c.approved + c.auto_approved);
      expect(rows.every((r) => r.status === "approved" || r.status === "auto_approved")).toBe(true);
    }
    await db.query("reset role");
    await waiting(db);
    await actAs(db, await newUser(db, "guest"));
    expect((await db.query("select count(*) as n from export_documents('live', array['approved']::doc_status[])")).rows[0].n).toBe(0);
  }));
});
