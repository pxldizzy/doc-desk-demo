import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import pg from "pg";
import { LOCAL_URL, copyMeasurements, others } from "../../scripts/cloud-measurements";
import { loadTimes } from "../../scripts/timing";
import { actAs, denied, newUser, sandbox } from "./helpers";

const NO_RIGHTS = "42501";
const X = "gen_random_uuid()";
const SERVER_ONLY = [
  "select reserve_guest('x')", `select open_guest(${X})`, `select * from start_guest_sample(${X}, 'a', 'b', 'c', 'application/pdf', 1, current_date)`,
  "select private.cleanup_guests()", "select * from guests", "select * from guest_starts", "delete from documents", "update guests set expires_at = now() + interval '1 year'",
  "insert into benchmark_times (invoice, method, kind, seconds) values (1, 'hand', 'clean', 5)", "update benchmark_fields set correct = true", "delete from benchmark_runs",
];
const n = async (db: pg.Client, sql: string, params: unknown[] = []) => (await db.query(`select count(*) as n from ${sql}`, params)).rows[0].n as number;
const guest = async (db: pg.Client) => {
  const id = await newUser(db, null);
  await db.query("select open_guest($1)", [id]);
  return id;
};
const start = async (db: pg.Client, who: string, file = "test-invoices/clean.pdf") =>
  (await db.query("select * from start_guest_sample($1, 'clean.pdf', $2, 'hash', 'application/pdf', 100, '2026-12-27')", [who, file])).rows[0] as { document_id: string; claim: string | null };
const INVOICE = { supplier_name: "Fernway Logistics", supplier_tax_id: "TEST-TAX-1004", invoice_number: "G-1", issue_date: "2026-12-20", currency: "USD", total: 10 };
/** A guest's copy that has stopped and waits for a decision. */
const waiting = async (db: pg.Client, who: string, file?: string, invoice: Record<string, unknown> = INVOICE) => {
  const { document_id: id, claim } = await start(db, who, file);
  const facts = (await db.query("select facts_for($1, $2) as f", [id, invoice])).rows[0].f;
  const done = await db.query("select finish_document($1,$2,$3,$4) as r", [id, claim, { invoice, checks: [{ code: "sum_mismatch", result: "fail", message: "x" }], primary_reason: "sum_mismatch" }, facts]);
  expect(done.rows[0].r).toBe("done");
  return id;
};
const as = async (db: pg.Client, who: string | null) => { await db.query("reset role"); if (who) await actAs(db, who); };
const versionOf = async (db: pg.Client, id: string) => (await db.query("select version from documents where id=$1", [id])).rows[0].version;

describe("a guest", () => {
  it("cannot call anything meant for the server, and neither can anyone else who is signed in", () => sandbox(async (db) => {
    const users = [null, await newUser(db, null), await guest(db), await newUser(db, "owner")];
    for (const user of users) {
      await db.query("reset role");
      await actAs(db, user);
      for (const sql of SERVER_ONLY) expect(await denied(db, sql), sql).toBe(NO_RIGHTS);
    }
  }));

  it("sees sample data and own copies, and nothing of the owner or of another guest in any table", () => sandbox(async (db) => {
    const [a, b] = [await guest(db), await guest(db)];
    const [mine, theirs] = [await waiting(db, a), await waiting(db, b)];
    const live = randomUUID();
    await db.query("insert into documents (id, scope, source, file_name, file_hash, file_path) values ($1,'live','upload','x.pdf','x','live/x.pdf')", [live]);
    await db.query("insert into invoices (document_id, invoice_number) values ($1,'SECRET')", [live]);
    await db.query("insert into suppliers (scope, name, tax_id, bank_last4, bank_hash) values ('live','Secret Ltd','S-1','1111','h')");
    for (const id of [theirs, live]) await db.query("insert into field_edits (document_id, field, old_value, new_value, actor_label) values ($1,'total','1','2','User')", [id]);
    const sampleDocs = await n(db, "documents where scope='sample'");
    await as(db, a);
    expect(await n(db, "documents where scope='sample'")).toBe(sampleDocs);
    expect(await n(db, "documents where id=$1", [mine])).toBe(1);
    expect(await n(db, "documents where scope not in ('sample','benchmark') and id<>$1", [mine])).toBe(0);
    for (const t of ["invoices", "line_items", "checks", "events", "field_edits"]) expect(await n(db, `${t} where document_id in ($1,$2)`, [theirs, live]), t).toBe(0);
    for (const t of ["extractions", "uploads"]) expect(await denied(db, `select * from ${t}`) === NO_RIGHTS || await n(db, t) === 0, t).toBe(true);
    expect(await n(db, "suppliers where scope='guest'")).toBe(7);
    expect(await n(db, "suppliers where name='Secret Ltd'")).toBe(0);
    expect(await n(db, "supplier_accounts x join suppliers s on s.id=x.supplier_id where s.scope='guest'")).toBe(7);
    expect(await n(db, "document_rows where scope='guest'")).toBe(1);
    expect(await n(db, "queue_documents('live')")).toBe(0);
    expect(await n(db, "queue_documents('guest')")).toBe(1);
    expect((await db.query("select user_id from profiles")).rows).toEqual([{ user_id: a }]);
    expect(await denied(db, "select retry_document($1)", [mine])).toBe(NO_RIGHTS);
    expect(await denied(db, "select * from ai_usage('live')")).toBe(NO_RIGHTS);
  }));

  it("decides on own copies only, and the owner stays out of them", () => sandbox(async (db) => {
    const [a, b, owner] = [await guest(db), await guest(db), (await db.query("select user_id from profiles where role='owner'")).rows[0].user_id];
    const id = await waiting(db, a);
    const live = randomUUID();
    await db.query("insert into documents (id, scope, source, file_name, file_hash) values ($1,'live','upload','x.pdf','x')", [live]);
    const reject = "select reject_document($1,$2,gen_random_uuid(),$3,'x') as r";
    for (const who of [b, owner, randomUUID()]) expect(await denied(db, reject, [id, await versionOf(db, id), who])).toBe(NO_RIGHTS);
    for (const other of [live, (await db.query("select id from documents where scope='sample' limit 1")).rows[0].id]) {
      expect(await denied(db, reject, [other, 1, a])).toBe(NO_RIGHTS);
    }
    expect((await db.query(reject, [id, await versionOf(db, id), a])).rows[0].r).toBe("done");
    expect((await db.query("select reopen_document($1,$2,gen_random_uuid(),$3) as r", [id, await versionOf(db, id), a])).rows[0].r).toBe("done");
  }));

  it("teaches a new supplier and a new account to nobody else", () => sandbox(async (db) => {
    const [a, b] = [await guest(db), await guest(db)];
    const fresh = { ...INVOICE, supplier_name: "Only For A", supplier_tax_id: "A-1" };
    const id = await waiting(db, a, undefined, fresh);
    const facts = (await db.query("select facts_for($1,$2) as f", [id, fresh])).rows[0].f;
    const r = await db.query("select approve_document($1,$2,gen_random_uuid(),$3,$4,$5,true,'hash-a','9999') as r", [id, await versionOf(db, id), a, fresh, facts]);
    expect(r.rows[0].r).toBe("done");
    expect(await n(db, "suppliers where name='Only For A' and guest_id=$1", [a])).toBe(1);
    expect(await n(db, "suppliers where name='Only For A' and scope<>'guest'")).toBe(0);
    const other = await start(db, b);
    const seen = (await db.query("select facts_for($1,$2) as f", [other.document_id, fresh])).rows[0].f;
    // Neither the supplier nor the same file and number of guest A are known to guest B.
    expect(seen).toEqual({ supplier: null, same_file: null, same_number: null, similar: null });
  }));

  it("gets one copy of each demo invoice, and no request to the AI", () => sandbox(async (db) => {
    const a = await guest(db);
    const first = await start(db, a);
    const again = await start(db, a);
    expect(again.document_id).toBe(first.document_id);
    expect(await n(db, "documents where guest_id=$1", [a])).toBe(1);
    expect(await denied(db, "select * from reserve_ai_call($1,$2,'model')", [again.document_id, again.claim])).toBe("23514");
    // The schedule of the uploads never takes it either.
    await db.query("update documents set claimed_at = now() - interval '1 hour' where id=$1", [first.document_id]);
    expect((await db.query("select * from claim_document('guest')")).rows).toEqual([]);
  }));
});

describe("24 hours", () => {
  it("closes everything at once when the time is over, before the cleanup", () => sandbox(async (db) => {
    const a = await guest(db);
    const id = await waiting(db, a);
    await db.query("update guests set expires_at = now() where user_id=$1", [a]);
    expect(await denied(db, "select reject_document($1,2,gen_random_uuid(),$2,'x')", [id, a])).toBe(NO_RIGHTS);
    expect(await denied(db, "select * from start_guest_sample($1,'a','b','c','application/pdf',1,current_date)", [a])).toBe(NO_RIGHTS);
    await as(db, a);
    for (const t of ["documents", "invoices", "checks", "events", "suppliers", "supplier_accounts", "app_settings", "profiles", "document_rows", "benchmark_runs"]) expect(await n(db, t), t).toBe(0);
  }));

  it("the cleanup removes the old guest and touches nothing else", () => sandbox(async (db) => {
    const [old, young] = [await guest(db), await guest(db)];
    const owner = (await db.query("select user_id from profiles where role='owner'")).rows[0].user_id;
    await waiting(db, old); await waiting(db, young);
    // Even a wrong row about the owner in the table of guests does no harm.
    await db.query("insert into guests (user_id, expires_at) values ($1, now() - interval '2 days')", [owner]);
    const stranger = await newUser(db, null);
    await db.query("update auth.users set created_at = now() - interval '9 days' where id=$1", [stranger]);
    await db.query("update guests set expires_at = now() - interval '1 minute' where user_id=$1", [old]);
    const rest = async () => (await db.query(`select (select count(*) from documents where guest_id is distinct from $1) as docs, (select count(*) from suppliers where guest_id is distinct from $1) as suppliers,
      (select count(*) from auth.users where id<>$1) as users, (select md5(string_agg(d::text, '|' order by d.id)) from documents d where d.scope in ('sample','live')) as same`, [old])).rows[0];
    const before = await rest();
    expect((await db.query("select private.cleanup_guests() as n")).rows[0].n).toBe(1);
    expect(await rest()).toEqual(before);
    for (const sql of ["auth.users where id=$1", "profiles where user_id=$1", "guests where user_id=$1", "documents where guest_id=$1", "suppliers where guest_id=$1"]) expect(await n(db, sql, [old]), sql).toBe(0);
    expect(await n(db, "documents where guest_id=$1", [young])).toBe(1);
    expect((await db.query("select private.cleanup_guests() as n")).rows[0].n).toBe(0);
  }));

  it("forgets half-opened accounts and address fingerprints, and runs every hour", () => sandbox(async (db) => {
    const [half, fresh] = [await newUser(db, null), await newUser(db, null)];
    await db.query("update auth.users set raw_app_meta_data='{\"guest\":true}' where id = any($1)", [[half, fresh]]);
    await db.query("update auth.users set created_at = now() - interval '25 hours' where id=$1", [half]);
    await db.query("update auth.users set created_at = now() where id=$1", [fresh]);
    await db.query("insert into guest_starts (address_hash, created_at) values ('old', now() - interval '25 hours'), ('new', now())");
    await db.query("select private.cleanup_guests()");
    expect(await n(db, "auth.users where id = any($1)", [[half, fresh]])).toBe(1);
    expect(await n(db, "guest_starts where address_hash='old'")).toBe(0);
    expect(await n(db, "guest_starts where address_hash='new'")).toBe(1);
    expect((await db.query("select schedule, active from cron.job where jobname='docdesk-guest-cleanup'")).rows).toEqual([{ schedule: "23 * * * *", active: true }]);
  }));
});

describe("limits on new guests", () => {
  it("five an hour from one address and a daily number for the site", () => sandbox(async (db) => {
    await db.query("delete from guest_starts");
    const ask = async (address: string, site = 100) => (await db.query("select reserve_guest($1, 5, $2) as r", [address, site])).rows[0].r;
    for (let i = 0; i < 5; i++) expect(await ask("a")).toBe("ok");
    expect(await ask("a")).toBe("address");
    expect(await ask("b")).toBe("ok");
    expect(await ask("c", 6)).toBe("site");
    await db.query("update guest_starts set created_at = now() - interval '61 minutes' where address_hash='a'");
    expect(await ask("a")).toBe("ok");
    expect(await ask("c", 7)).toBe("site");
  }));
  it("an account with a role cannot be turned into a guest", () => sandbox(async (db) => {
    const owner = (await db.query("select user_id from profiles where role='owner'")).rows[0].user_id;
    expect(await denied(db, "select open_guest($1)", [owner])).toBe("23505");
  }));
});

describe("quality numbers", () => {
  /** A small measurement with answers known by heart. */
  async function measured(db: pg.Client) {
    await db.query("delete from benchmark_runs where part='placeholder'");
    const run = (await db.query("insert into benchmark_runs (part, model, fingerprint, measured_on, checked_as_of) values ('placeholder','m','f','2026-12-28','2026-12-28') returning id")).rows[0].id;
    const add = async (position: number, kind: string, o: { trap?: string; fresh?: boolean; expected?: string; reason?: string; wrong?: string[] } = {}) => {
      const id = randomUUID();
      await db.query("insert into documents (id, scope, source, file_name, file_hash, shared_file) values ($1,'benchmark','upload',$2,$3,$2)", [id, `f${position}.pdf`, id]);
      await db.query("update documents set status='extracting' where id=$1", [id]);
      if (o.reason) await db.query("update documents set status='needs_review', primary_reason=$2 where id=$1", [id, o.reason]);
      else await db.query("update documents set status='auto_approved', decided_at=now() where id=$1", [id]);
      await db.query("insert into benchmark_results (run_id, document_id, position, kind, trap, new_supplier, expected_reason, reason_found, answered) values ($1,$2,$3,$4,$5,$6,$7,$8,true)",
        [run, id, position, kind, o.trap ?? null, o.fresh ?? false, o.expected ?? null, Boolean(o.expected && o.reason === o.expected)]);
      for (const f of ["is_invoice", "total", "tax", "lines"]) await db.query("insert into benchmark_fields values ($1,$2,$3,'1',$4,$5)", [run, id, f, o.wrong?.includes(f) ? "2" : "1", !o.wrong?.includes(f)]);
      return id;
    };
    await add(1, "clean");
    await add(2, "clean", { wrong: ["total"] });                                   // approved with a wrong value: missed
    await add(3, "layout", { reason: "quote_not_found" });                         // an extra stop
    await add(4, "scan", { expected: "no_text_layer", reason: "no_text_layer", wrong: ["lines"] });
    await add(5, "clean", { fresh: true, expected: "new_supplier", reason: "new_supplier" });
    await add(6, "trap", { trap: "wrong sum", expected: "sum_mismatch" });         // approved although it had to stop: missed
    return run as string;
  }
  it("are counted from the rows", () => sandbox(async (db) => {
    await measured(db);
    const s = (await db.query("select * from quality_summary('placeholder')")).rows[0];
    expect(s).toMatchObject({ documents: 6, fields_right: 11, fields_all: 12, fully_right: 4, passed: 3, missed: 2, should_pass: 3, extra_stops: 1, scans: 1, scans_stopped: 1, new_suppliers: 1, new_suppliers_stopped: 1 });
    const fields = (await db.query("select * from quality_fields('placeholder') order by field")).rows;
    expect(fields).toEqual([{ field: "lines", correct: 5, total: 6 }, { field: "tax", correct: 6, total: 6 }, { field: "total", correct: 5, total: 6 }]);
    expect((await db.query("select position, field, expected, found, passed from quality_mistakes('placeholder')")).rows).toEqual([
      { position: 2, field: "total", expected: "1", found: "2", passed: true }, { position: 4, field: "lines", expected: "1", found: "2", passed: false }]);
  }));
  it("are open to guests, never to strangers, and nobody can decide on a measured document", () => sandbox(async (db) => {
    const run = await measured(db);
    const doc = (await db.query("select document_id from benchmark_results where run_id=$1 and position=3", [run])).rows[0].document_id;
    const [a, owner] = [await guest(db), (await db.query("select user_id from profiles where role='owner'")).rows[0].user_id];
    expect((await db.query("select reject_document($1,1,gen_random_uuid(),$2,'x') as r", [doc, owner])).rows[0].r).toBe("refused");
    expect(await denied(db, "select reject_document($1,1,gen_random_uuid(),$2,'x')", [doc, a])).toBe(NO_RIGHTS);
    for (const [who, count] of [[a, 1], [owner, 1], [await newUser(db, null), 0]] as const) {
      await as(db, who);
      expect(await n(db, "quality_summary('placeholder')")).toBe(count);
      expect(await n(db, "benchmark_results where run_id=$1", [run])).toBe(count * 6);
    }
    await db.query("reset role");
    await actAs(db, null);
    expect(await denied(db, "select * from quality_summary('placeholder')")).toBe(NO_RIGHTS);
  }));
  it("appear only for a whole measurement", () => sandbox(async (db) => {
    const run = await measured(db);
    const doc = (await db.query("select document_id from benchmark_results where run_id=$1 and position=6", [run])).rows[0].document_id;
    await db.query("savepoint whole");
    await db.query("delete from benchmark_fields where document_id=$1", [doc]);
    expect(await n(db, "quality_summary('placeholder')")).toBe(0);
    await db.query("rollback to savepoint whole");
    await db.query("delete from benchmark_runs where part='final'");
    await db.query("update benchmark_runs set part='final' where id=$1", [run]);
    expect(await n(db, "quality_summary('final')")).toBe(0); // 6 of 20
  }));
  it("a repeated measurement takes the screen, the earlier one stays in the history", () => sandbox(async (db) => {
    const first = await measured(db);
    const now = async () => (await db.query("select * from quality_summary('placeholder')")).rows[0];
    const [before, history] = [await now(), async () => (await db.query("select round, documents, missed, fields_right, fields_all from quality_history('placeholder')")).rows];
    expect(await history()).toEqual([]);
    const second = (await db.query("insert into benchmark_runs (part, round, model, fingerprint, measured_on, checked_as_of) values ('placeholder',2,'m','f','2026-12-30','2026-12-28') returning id")).rows[0].id;
    await db.query("insert into benchmark_results select $2, document_id, position, kind, trap, new_supplier, expected_reason, reason_found, answered from benchmark_results where run_id=$1", [first, second]);
    await db.query("insert into benchmark_fields select $2, document_id, field, expected, expected, true from benchmark_fields where run_id=$1", [first, second]);
    // All values are right now; the trap that got through is still missed.
    expect(await now()).toMatchObject({ documents: 6, fields_right: 12, fields_all: 12, missed: 1 });
    expect(await n(db, "quality_mistakes('placeholder')")).toBe(0);
    expect((await db.query("select sum(total)::int as n from quality_fields('placeholder')")).rows[0].n).toBe(18);
    expect(await n(db, "benchmark_documents where part='placeholder' and latest")).toBe(6);
    expect(await history()).toEqual([{ round: 1, documents: 6, missed: before.missed, fields_right: before.fields_right, fields_all: before.fields_all }]);
    await db.query("savepoint twice");
    expect(await denied(db, "insert into benchmark_runs (part, round, model, fingerprint, measured_on, checked_as_of) values ('placeholder',2,'m','f','2026-12-30','2026-12-28')")).toBe("23505");
    await db.query("rollback to savepoint twice");
    await as(db, await newUser(db, null));
    expect(await history()).toEqual([]);
    await db.query("reset role");
    await actAs(db, null);
    expect(await denied(db, "select * from quality_history('placeholder')")).toBe(NO_RIGHTS);
  }));
  it("the finished measurements are copied to another database as they are, once, and nothing else changes", () => sandbox(async (db) => {
    const from = new pg.Client(LOCAL_URL);
    await from.connect();
    try {
      if ((await from.query("select 1 from benchmark_runs where part='final'")).rowCount === 0) return; // nothing measured in this database yet
      const key = process.env.BANK_HASH_KEY!;
      await expect(copyMeasurements(from, db, key)).rejects.toThrow("already holds a measurement");
      await db.query("delete from benchmark_runs");
      await db.query("delete from documents where scope='benchmark'");
      await db.query("delete from suppliers where scope='benchmark'");
      await expect(copyMeasurements(from, db, "another key")).rejects.toThrow("BANK_HASH_KEY is not the key");
      const before = await others(db);
      const right = (await from.query("select * from quality_summary('final')")).rows[0];
      expect((await copyMeasurements(from, db, key)).latest).toEqual(right);
      expect((await db.query("select * from quality_summary('final')")).rows[0]).toEqual(right);
      expect(await others(db)).toEqual(before);
    } finally { await from.end(); }
  }));
  describe("times", () => {
    const add = (db: pg.Client, ...row: unknown[]) => db.query("insert into benchmark_times (part, invoice, method, kind, seconds, hands_on_seconds, mistakes, interrupted) values ('placeholder', $1, $2, 'clean', $3, $4, $5, $6)", row);
    it("the middle value, all mistakes, and every invoice with the slower ones named", () => sandbox(async (db) => {
      await db.query("delete from benchmark_times where part = 'placeholder'");
      for (const [i, s] of [100, 300, 200].entries()) { await add(db, i + 1, "hand", s, null, 1, false); await add(db, i + 1, "doc_desk", i === 0 ? 150 : 30, 10 + i, 0, i === 2); }
      expect((await db.query("select * from quality_times('placeholder') order by method")).rows).toEqual([
        { method: "doc_desk", invoices: 3, median_seconds: 30, median_hands_on: 11, mistakes: 0 }, { method: "hand", invoices: 3, median_seconds: 200, median_hands_on: null, mistakes: 3 }]);
      expect((await db.query("select invoice, desk_slower, interrupted, slower_invoices from quality_time_pairs('placeholder')")).rows).toEqual([
        { invoice: 1, desk_slower: true, interrupted: false, slower_invoices: 1 }, { invoice: 2, desk_slower: false, interrupted: false, slower_invoices: 1 }, { invoice: 3, desk_slower: false, interrupted: true, slower_invoices: 1 }]);
    }));
    it.each([["without hands-on time", null], ["with more hands-on time than there was", 31]])("Doc Desk %s is refused", (_, busy) => sandbox(async (db) => {
      await expect(add(db, 90, "doc_desk", 30, busy, 0, false)).rejects.toMatchObject({ code: "23514" });
    }));
    it("without sign-in the times are closed", () => sandbox(async (db) => {
      await actAs(db, null);
      await expect(db.query("select * from quality_time_pairs()")).rejects.toMatchObject({ code: NO_RIGHTS });
    }));
    it("the result goes in as a whole and is never replaced", () => sandbox(async (db) => {
      await db.query("delete from benchmark_times where part = 'placeholder'");
      const rows = (["hand", "doc_desk"] as const).flatMap((method) => Array.from({ length: 10 }, (_, i) => ({ invoice: i + 1, kind: "clean" as const, method, seconds: 60, hands_on_seconds: method === "hand" ? null : 5, mistakes: 0, interrupted: false, wrong: [], notes: [] })));
      await expect(loadTimes(db, rows.slice(1), "placeholder")).rejects.toThrow("19 rows");
      await loadTimes(db, rows, "placeholder");
      expect((await db.query("select sum(invoices) as n from quality_times('placeholder')")).rows[0].n).toBe(20);
      await expect(loadTimes(db, rows, "placeholder")).rejects.toThrow("not replaced");
    }));
  });
});
