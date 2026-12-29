// Copies the finished measurements from the local database to the cloud one, as they are.
// The checks are not run again: with today's rules the first measurement would come out differently.
//   npm run cloud:measurements            looks, copies, compares and takes everything back
//   npm run cloud:measurements -- --yes   the same, but keeps the result
// All or nothing. Makes no request to the AI. Prints no keys or passwords.
import pg from "pg";
import { cloudTarget, dbConfig } from "./db-connection.ts";
import { SUPPLIERS, bankHash } from "./sample-data.ts";
import { confirmKey } from "./seed-live.ts";

export const LOCAL_URL = "postgresql://postgres:postgres@127.0.0.1:54322/postgres";
const DOCS = "(select id from public.documents where scope = 'benchmark')";
/** In the order in which they refer to each other. The first account of a supplier is added by the database itself. */
const TABLES: [table: string, rows: string, order: string][] = [
  ["suppliers", "scope = 'benchmark'", "id"],
  ["documents", "scope = 'benchmark'", "id"],
  ...["invoices", "line_items", "checks", "events"].map((t): [string, string, string] => [t, `document_id in ${DOCS}`, t === "invoices" ? "document_id" : t === "checks" ? "document_id, code" : "id"]),
  ["benchmark_runs", "part = 'final'", "id"],
  ["benchmark_results", "run_id in (select id from public.benchmark_runs where part = 'final')", "run_id, position"],
  ["benchmark_fields", "run_id in (select id from public.benchmark_runs where part = 'final')", "run_id, document_id, field"],
];

/** Everything a visitor can see of the measurements. Generated ids of rows are left out. */
async function picture(db: pg.Client) {
  const out: Record<string, unknown> = {};
  for (const [name, sql] of Object.entries({
    latest: "select * from public.quality_summary('final')", earlier: "select * from public.quality_history('final')",
    mistakes: "select * from public.quality_mistakes('final')", fields: "select * from public.quality_fields('final') order by field",
    ...Object.fromEntries(TABLES.map(([t, where, order]) => [t, `select to_jsonb(x) - 'bank_hash' ${["line_items", "events"].includes(t) ? "- 'id'" : ""} as r from public.${t} x where ${where} order by ${order}`])),
  })) out[name] = (await db.query(sql)).rows;
  return out;
}
/** Everything that is not a measurement, to see that it stayed as it was. */
export async function others(db: pg.Client) {
  return (await db.query(`select d.scope, count(*)::int as documents, md5(string_agg(d.id || d.status::text || coalesce(to_jsonb(d) ->> 'version', '1') || coalesce(d.primary_reason::text, '') || d.received_at || coalesce(i.total::text, '') || coalesce(i.bank_account, ''), ',' order by d.id)) as mark
    from public.documents d left join public.invoices i on i.document_id = d.id where d.scope not in ('benchmark', 'guest') group by 1 order by 1`)).rows;
}

/** Works inside a transaction opened by the caller. Throws when anything differs. */
export async function copyMeasurements(from: pg.Client, to: pg.Client, key: string) {
  await confirmKey(to, key);
  const there = (await to.query("select (select count(*) from public.documents where scope = 'benchmark') + (select count(*) from public.suppliers where scope = 'benchmark') + (select count(*) from public.benchmark_runs) as n")).rows[0].n;
  if (Number(there) > 0) throw new Error("STOP: this database already holds a measurement. Nothing was changed.");
  const before = JSON.stringify(await others(to));
  for (const [table, where, order] of TABLES) {
    const columns = (await to.query("select string_agg(quote_ident(column_name), ', ' order by ordinal_position) as c from information_schema.columns where table_schema = 'public' and table_name = $1 and is_generated = 'NEVER' and is_identity = 'NO'", [table])).rows[0].c;
    const rows = (await from.query(`select to_jsonb(x) as r from public.${table} x where ${where} order by ${order}`)).rows.map((x) => x.r);
    if (table === "suppliers") for (const r of rows) {
      // The local fingerprint was made with another key.
      const s = SUPPLIERS.find((x) => x.taxId === r.tax_id);
      if (!s || s.bank.slice(-4) !== r.bank_last4) throw new Error(`STOP: ${r.name} is not one of the known fictional suppliers`);
      r.bank_hash = bankHash(s.bank, key);
    }
    // The database wrote an event of its own for every new document; the real ones follow.
    if (table === "events") await to.query(`delete from public.events where document_id in ${DOCS}`);
    await to.query(`insert into public.${table} (${columns}) select ${columns} from jsonb_populate_recordset(null::public.${table}, $1::jsonb)`, [JSON.stringify(rows)]);
  }
  const [a, b] = [await picture(from), await picture(to)];
  for (const name of Object.keys(a)) if (JSON.stringify(a[name]) !== JSON.stringify(b[name])) throw new Error(`STOP: ${name} differs from the local database. Nothing was changed.`);
  const accounts = (await to.query("select count(*)::int as n from public.supplier_accounts a join public.suppliers s on s.id = a.supplier_id where s.scope = 'benchmark' and a.bank_hash = s.bank_hash")).rows[0].n;
  if (accounts !== (a.suppliers as unknown[]).length) throw new Error("STOP: the known bank accounts differ. Nothing was changed.");
  if (JSON.stringify(await others(to)) !== before) throw new Error("STOP: other documents changed. Nothing was kept.");
  return { latest: (a.latest as Record<string, unknown>[])[0], earlier: a.earlier as Record<string, unknown>[], documents: (a.documents as unknown[]).length };
}

export async function transfer(url: string, key: string, keep: boolean) {
  const [from, to] = [new pg.Client(LOCAL_URL), new pg.Client(dbConfig(url))];
  await Promise.all([from.connect(), to.connect()]);
  try {
    await from.query("begin isolation level repeatable read read only");
    await to.query("begin");
    const r = await copyMeasurements(from, to, key);
    const of = (m: Record<string, unknown> | undefined) => (m ? `${m.missed} missed, ${m.fields_right} of ${m.fields_all} values right` : "none");
    console.log(`Documents: ${r.documents}\nLatest measurement: ${of(r.latest)}\nEarlier: ${r.earlier.map(of).join("; ") || "none"}\nOther documents: unchanged`);
    await to.query(keep ? "commit" : "rollback");
    console.log(keep ? "Kept." : "Taken back: this was only a try. Add --yes to keep it.");
  } catch (error) {
    await to.query("rollback").catch(() => {});
    throw error;
  } finally { await Promise.all([from.end(), to.end()]); }
}

if (import.meta.main) {
  try {
    const [url, key] = [process.env.SUPABASE_DB_URL ?? "", process.env.BANK_HASH_KEY ?? ""];
    if (!url || !key) throw new Error("SUPABASE_DB_URL and BANK_HASH_KEY must be set in .env.cloud.local");
    console.log(`Project ${cloudTarget(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", url).ref}`);
    await transfer(url, key, process.argv.includes("--yes"));
  } catch (error) { console.error((error as Error).message); process.exitCode = 1; }
}
