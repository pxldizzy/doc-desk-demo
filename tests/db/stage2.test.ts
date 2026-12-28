import { randomUUID } from "node:crypto";
import { describe, expect, it } from "vitest";
import type pg from "pg";
import { actAs, denied, newUser, sandbox } from "./helpers";

const NO_RIGHTS = "42501";
const SERVER_ONLY = [
  "select * from claim_document('live')", "select * from reserve_ai_call(gen_random_uuid(), gen_random_uuid(), 'm')",
  "select release_document(gen_random_uuid(), gen_random_uuid(), now(), 'x', true)", "select fail_document(gen_random_uuid(), gen_random_uuid(), 'x')",
  "select invoice_facts(gen_random_uuid(), 'x', 'x', 'x', current_date, 1, 'EUR')", "select finish_document(gen_random_uuid(), gen_random_uuid(), '{}', '{}')",
  "select * from complete_upload(gen_random_uuid(), 'x')",
];
const addLive = async (db: pg.Client, status = "received") => {
  const id = randomUUID();
  await db.query("insert into documents (id, scope, source, file_name, file_hash, file_path) values ($1,'live','upload','x.pdf',$2,$2)", [id, id]);
  if (status === "failed") {
    await db.query("update documents set status='extracting' where id=$1", [id]);
    await db.query("update documents set status='failed', failed_at=now(), attempts=3 where id=$1", [id]);
  }
  return id;
};

describe("stage 2 rights", () => {
  it("only the server may move documents, whoever is signed in", () => sandbox(async (db) => {
    for (const user of [null, await newUser(db, null), await newUser(db, "guest"), await newUser(db, "owner")]) {
      await db.query("reset role");
      await actAs(db, user);
      for (const sql of SERVER_ONLY) expect(await denied(db, sql), sql).toBe(NO_RIGHTS);
    }
  }));

  it("raw AI answers, unfinished uploads and the key check are closed to everyone signed in", () => sandbox(async (db) => {
    for (const user of [null, await newUser(db, "guest"), await newUser(db, "owner")]) {
      await db.query("reset role");
      await actAs(db, user);
      for (const sql of ["select * from extractions", "select * from uploads", "select bank_key_check from app_settings"]) expect(await denied(db, sql), sql).toBe(NO_RIGHTS);
    }
  }));

  it("the file storage is private and has no way in without a link from the server", () => sandbox(async (db) => {
    const { rows } = await db.query("select public, file_size_limit, allowed_mime_types from storage.buckets where id = 'documents'");
    expect(rows).toEqual([{ public: false, file_size_limit: 10485760, allowed_mime_types: ["application/pdf", "image/jpeg", "image/png"] }]);
    expect((await db.query("select count(*) as n from pg_policies where schemaname = 'storage'")).rows[0].n).toBe(0);
    await db.query("insert into storage.objects (bucket_id, name) values ('documents', 'live/secret.pdf')");
    for (const user of [null, await newUser(db, "guest"), await newUser(db, "owner")]) {
      await db.query("reset role");
      await actAs(db, user);
      const code = await denied(db, "select 1 / (select count(*) from storage.objects)::int");
      expect(["22012", NO_RIGHTS], "no rows or no access").toContain(code);
      expect(await denied(db, "insert into storage.objects (bucket_id, name) values ('documents', 'live/new.pdf')")).toBe(NO_RIGHTS);
    }
  }));

  it("Try again works for the owner only, and only for failed uploads", () => sandbox(async (db) => {
    const [failed, fresh] = [await addLive(db, "failed"), await addLive(db)];
    await actAs(db, await newUser(db, "guest"));
    expect(await denied(db, "select retry_document($1)", [failed])).toBe(NO_RIGHTS);
    expect(await denied(db, "select * from ai_usage('live')")).toBe(NO_RIGHTS);
    await db.query("reset role");
    await actAs(db, await newUser(db, "owner"));
    expect((await db.query("select retry_document($1) as ok", [fresh])).rows[0].ok).toBe(false);
    expect((await db.query("select retry_document(id) as ok from documents where scope='sample' and status='failed' limit 1")).rows[0].ok).toBe(false);
    expect((await db.query("select retry_document($1) as ok", [failed])).rows[0].ok).toBe(true);
    expect((await db.query("select status, attempts from documents where id=$1", [failed])).rows[0]).toEqual({ status: "received", attempts: 0 });
  }));

  it("the site takes only its part of the shared free limit of Google: 100 a day, 5 a minute", () => sandbox(async (db) => {
    const { ai_daily_limit, ai_minute_limit } = (await db.query("select ai_daily_limit, ai_minute_limit from app_settings")).rows[0];
    expect(ai_daily_limit).toBe(100);
    expect(ai_minute_limit).toBe(5);
  }));

  it("sample documents are never sent to the AI", () => sandbox(async (db) => {
    expect((await db.query("select count(*) as n from claim_document('sample')")).rows[0].n).toBe(0);
  }));
});

describe("schedule", () => {
  it("runs every five minutes and does nothing until both secrets are in Vault", () => sandbox(async (db) => {
    const { rows } = await db.query("select jobname, schedule, active from cron.job where jobname like 'docdesk-%' order by jobname");
    expect(rows).toEqual([{ jobname: "docdesk-cron-log", schedule: "17 3 * * *", active: true }, { jobname: "docdesk-guest-cleanup", schedule: "23 * * * *", active: true }, { jobname: "docdesk-retry", schedule: "*/5 * * * *", active: true }]);
    await addLive(db);
    await db.query("delete from vault.secrets where name in ('jobs_signing_key', 'jobs_url')");
    const call = async () => (await db.query("select private.call_jobs() as id")).rows[0].id;
    expect(await call()).toBeNull();
    await db.query("select vault.create_secret('test-key', 'jobs_signing_key'), vault.create_secret('http://127.0.0.1:9/api/jobs/retry', 'jobs_url')");
    expect(await call()).not.toBeNull();
    const sent = (await db.query("select headers, convert_from(body, 'utf8') as body from net.http_request_queue order by id desc limit 1")).rows[0];
    expect(JSON.stringify(sent)).not.toContain("test-key");
    const { signatureOk } = await import("@/lib/pipeline/bank");
    const headers = new Headers(sent.headers);
    expect(signatureOk(headers, "retry", "test-key")).toBe(true);
    expect(signatureOk(headers, "retry", "other-key")).toBe(false);
    expect(signatureOk(headers, "retry", undefined)).toBe(false);
    expect(signatureOk(headers, "retry", "test-key", Date.now() + 6 * 60_000)).toBe(false);
  }));

  it("stays silent when there is no work", () => sandbox(async (db) => {
    await db.query("delete from vault.secrets where name in ('jobs_signing_key', 'jobs_url')");
    await db.query("select vault.create_secret('test-key', 'jobs_signing_key'), vault.create_secret('http://127.0.0.1:9/x', 'jobs_url')");
    await db.query("update documents set next_attempt_at = now() + interval '1 hour' where scope <> 'sample' and status = 'received'");
    await db.query("delete from uploads");
    expect((await db.query("select private.call_jobs() as id")).rows[0].id).toBeNull();
  }));
});
