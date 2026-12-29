// Tries the move to the cloud on a copy: restores the newest backup into a temporary local database, applies the migrations
// that the copy does not have yet, copies the measurements and removes the temporary database. The cloud is not touched.
import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { LOCAL_URL, others, transfer } from "./cloud-measurements.ts";

const BOX = "supabase_db_doc-desk", NAME = "docdesk_rehearsal";
const folder = join(homedir(), "Documents", "doc-desk-backups");
const file = readdirSync(folder).filter((f) => f.endsWith(".dump")).sort().at(-1);
if (!file) throw new Error("There is no backup yet. Run: npm run cloud:backup");
const docker = (args: string[], input?: Buffer | string) => {
  const r = spawnSync("docker", ["exec", "-i", BOX, ...args], { input, maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(r.stderr.toString().slice(0, 1500));
  return r.stdout.toString().trim();
};
const sql = (text: string, database = NAME, user = "postgres") => docker(["psql", "-U", user, "-d", database, "-v", "ON_ERROR_STOP=1", "-Atq", "--single-transaction"], text);

console.log(`Copy: ${file}`);
const drop = () => docker(["dropdb", "-U", "supabase_admin", "--if-exists", "--force", NAME]);
drop();
docker(["createdb", "-U", "supabase_admin", "-T", "template0", NAME]);
try {
  sql(`drop schema public; create schema extensions; create extension if not exists "uuid-ossp" schema extensions; create extension if not exists pgcrypto schema extensions;
    grant usage on schema extensions to postgres; grant create on database ${NAME} to postgres;`, NAME, "supabase_admin");
  docker(["pg_restore", "-U", "supabase_admin", "-d", NAME, "--exit-on-error"], readFileSync(join(folder, file)));
  // The clock of the database works only in the main one, so here it just takes the orders.
  sql("grant all on schema public to postgres; create schema cron; create function cron.schedule(text, text, text) returns bigint language sql as 'select 1::bigint'; grant usage on schema cron to postgres;", NAME, "supabase_admin");
  const url = Object.assign(new URL(LOCAL_URL), { pathname: `/${NAME}` }).toString();
  const look = async () => { const db = new pg.Client(url); await db.connect(); try { return JSON.stringify(await others(db)); } finally { await db.end(); } };
  const before = await look();
  const applied = sql("select version from supabase_migrations.schema_migrations").split("\n");
  for (const m of readdirSync("supabase/migrations").sort().filter((f) => !applied.includes(f.split("_")[0]!))) {
    sql(readFileSync(`supabase/migrations/${m}`, "utf8"));
    console.log(`Migration: ${m}`);
  }
  if ((await look()) !== before) throw new Error("STOP: the migrations changed documents");
  await transfer(url, process.env.BANK_HASH_KEY ?? "", true);
  await transfer(url, process.env.BANK_HASH_KEY ?? "", true).then(() => { throw new Error("STOP: a second copy was accepted"); }, (e: Error) => { if (!e.message.includes("already holds")) throw e; });
  console.log(`A second copy is refused.\nDocuments before and after: ${before}`);
} catch (error) { console.error((error as Error).message); process.exitCode = 1; } finally {
  drop();
}
