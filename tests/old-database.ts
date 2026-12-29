import { readFileSync } from "node:fs";
import type pg from "pg";

const sql = (name: string) => readFileSync(`supabase/migrations/${name}.sql`, "utf8");
const LATEST = sql("20261230000600_hands_on_time");
const BEFORE = sql("20261230000300_benchmark");
const isNew = async (db: pg.Client) => (await db.query("select to_regprocedure('public.quality_time_pairs(text)') is not null as yes")).rows[0].yes as boolean;

/** Everything the migration touches, as the database itself describes it. */
export async function shape(db: pg.Client): Promise<string> {
  const { rows } = await db.query(`
    select 'column ' || attname || ' ' || format_type(atttypid, atttypmod) || ' ' || attnotnull as line from pg_attribute where attrelid = 'public.benchmark_times'::regclass and attnum > 0 and not attisdropped
    union all select 'rule ' || conname || ' ' || pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.benchmark_times'::regclass
    union all select 'function ' || pg_get_functiondef(oid) || proacl::text from pg_proc where pronamespace = 'public'::regnamespace and proname like 'quality_time%' order by 1`);
  return rows.map((r) => r.line).join("\n");
}

/** Only on this computer, only for one test: the database as it is online, without the last migration. */
export async function withoutLatest(db: pg.Client) {
  if ((await db.query("select 1 from public.benchmark_times limit 1")).rowCount) throw new Error("There are measured times in this database. They would be lost.");
  const old = /create function public\.quality_times\(\)[\s\S]*?\$\$;/.exec(BEFORE)![0];
  await db.query(`begin;
    drop function public.quality_time_pairs(text);
    drop function public.quality_times(text);
    alter table public.benchmark_times drop column part, drop column kind, drop column hands_on_seconds, drop column interrupted, add primary key (invoice, method);
    ${old}
    revoke all on function public.quality_times() from public, anon, authenticated;
    grant execute on function public.quality_times() to authenticated, service_role;
    commit; notify pgrst, 'reload schema'`);
}
/** Runs the migration itself again. Does nothing when it is already there. */
export async function withLatest(db: pg.Client) {
  if (await isNew(db)) return;
  await db.query(`begin; ${LATEST}; commit; notify pgrst, 'reload schema'`);
}
