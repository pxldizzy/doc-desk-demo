// Looks at the cloud database and changes nothing: the whole connection is read-only, so the database itself refuses any write.
// Tests that write run only on the local database.
import { readdirSync } from "node:fs";
import pg from "pg";
import { cloudTarget, dbConfig } from "./db-connection.ts";

const url = process.env.SUPABASE_DB_URL ?? "";
const api = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const local = process.argv.includes("--local"); // to try these checks out on the local database
if (!local) console.log(`Reading the cloud project ${cloudTarget(api, url).ref}`);

const db = new pg.Client({ ...dbConfig(url), options: "-c default_transaction_read_only=on", connectionTimeoutMillis: 10_000, query_timeout: 20_000 });
let failed = 0;
const say = (name: string, ok: boolean, more = "") => { if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${name}${more && `: ${more}`}`); };
const rows = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
const refused = async (sql: string) => {
  await db.query("savepoint s");
  try { await db.query(sql); return null; } catch (e) { return (e as { code: string }).code; } finally { await db.query("rollback to savepoint s"); }
};
await db.connect();
try {
  // Set again here, because a pooler may drop the option given while connecting.
  await db.query("begin read only");
  say("the connection cannot write", (await refused("create table public.x (id int)")) === "25006");

  const files = readdirSync("supabase/migrations").map((f) => f.split("_")[0]).sort();
  const applied = (await rows("select version from supabase_migrations.schema_migrations order by 1")).map((r) => r.version);
  say("all migrations are applied", applied.join() === files.join(), `${applied.length} of ${files.length}`);
  const tables = await rows("select relname, relrowsecurity from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1");
  say("row security is on for every table", tables.length > 0 && tables.every((t) => t.relrowsecurity), `${tables.length} tables`);
  const open = await rows("select p.proname from pg_proc p where p.pronamespace = 'public'::regnamespace and has_function_privilege('anon', p.oid, 'execute')");
  say("without sign-in only keep_alive can be called", open.map((r) => r.proname).join() === "keep_alive");
  const writable = await rows(`select c.relname from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r','v')
    and (has_table_privilege('anon', c.oid, 'select,insert,update,delete') or has_table_privilege('authenticated', c.oid, 'insert,update,delete'))`);
  say("nobody can write tables directly", writable.length === 0, writable.map((r) => r.relname).join());
  const owners = await rows("select u.email = lower($1) as right from public.profiles p join auth.users u on u.id = p.user_id where p.role = 'owner'", [process.env.OWNER_EMAIL]);
  say("one owner, the right one", owners.length === 1 && owners[0].right === true);
  const sample = (await rows("select count(*)::int as n, count(*) filter (where status = 'needs_review')::int as waiting from public.documents where scope = 'sample'"))[0];
  say("60 sample documents, 8 waiting", sample.n === 60 && sample.waiting === 8, `${sample.n}, ${sample.waiting}`);
  const [m, first] = [(await rows("select * from public.quality_summary('final')"))[0], (await rows("select * from public.quality_history('final')"))[0]];
  say("both measurements are there as they came", Boolean(m && first) && [m.missed, m.fields_right, first.missed, first.fields_right].map(Number).join() === "0,199,1,199", m && first ? `latest ${m.missed} missed, first ${first.missed} missed` : "not loaded");
  const jobs = (await rows("select jobname from cron.job where active order by 1")).map((r) => r.jobname);
  say("the schedule is on", ["docdesk-cron-log", "docdesk-guest-cleanup", "docdesk-retry"].every((j) => jobs.includes(j)), jobs.join(", "));
  const late = (await rows("select count(*)::int as n from public.guests where expires_at < now() - interval '2 hours'"))[0].n;
  say("no guest is left after the 24 hours", late === 0, String(late));

  // A signed-in stranger and a visitor without sign-in.
  await db.query("select set_config('request.jwt.claims', $1, true)", [JSON.stringify({ sub: "00000000-0000-4000-a000-000000000000", role: "authenticated" })]);
  await db.query("set local role authenticated");
  const seen: string[] = [];
  for (const t of tables) if ((await refused(`select 1 / (1 - least(count(*), 1)) from public.${t.relname}`)) === "22012") seen.push(t.relname);
  say("an account without a role sees 0 rows", seen.length === 0, seen.join());
  await db.query("reset role");
  await db.query("set local role anon");
  const readable: string[] = [];
  for (const t of tables) if ((await refused(`select * from public.${t.relname} limit 1`)) !== "42501") readable.push(t.relname);
  say("without sign-in every table is closed", readable.length === 0, readable.join());
} finally {
  await db.query("rollback").catch(() => {});
  await db.end();
}
const settings = await fetch(`${api}/auth/v1/settings`, { headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "" } });
say("sign-up is closed", ((await settings.json()) as { disable_signup?: boolean }).disable_signup === true);
console.log(failed ? `${failed} checks failed` : "All checks passed, nothing was written");
process.exitCode = failed ? 1 : 0;
