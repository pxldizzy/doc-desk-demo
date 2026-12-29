import pg from "pg";
import { createClient } from "@supabase/supabase-js";
import { dbConfig, isLocal } from "../scripts/db-connection.ts";
import { addSuppliers } from "../scripts/seed-live.ts";

pg.types.setTypeParser(20, Number); // bigint
pg.types.setTypeParser(1700, Number); // numeric
pg.types.setTypeParser(1082, String); // date

/** Clears only what automated tests made: rows in the scope "test" and files in the folder test/. */
export async function resetTestScope(db: pg.Client) {
  if (!isLocal(process.env.SUPABASE_DB_URL!) || !isLocal(process.env.NEXT_PUBLIC_SUPABASE_URL!)) throw new Error("Local database only");
  const bucket = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL!, process.env.SUPABASE_SECRET_KEY!, { auth: { persistSession: false } }).storage.from("documents");
  for (;;) {
    const { data } = await bucket.list("test", { limit: 100 });
    if (!data?.length) break;
    const { error } = await bucket.remove(data.map((f) => `test/${f.name}`));
    if (error) throw error;
  }
  for (const t of ["extractions", "uploads", "documents"]) await db.query(`delete from public.${t} where scope = 'test'`);
  await db.query("delete from public.benchmark_runs where part = 'placeholder'");
  await db.query("delete from public.benchmark_times where part = 'placeholder'");
  // Suppliers that became known through approvals go too; the six fictional ones come back.
  await db.query("delete from public.suppliers where scope = 'test'");
  await addSuppliers(db, "test", process.env.BANK_HASH_KEY!);
}
export async function connect() {
  const db = new pg.Client(dbConfig(process.env.SUPABASE_DB_URL!));
  await db.connect();
  return db;
}
