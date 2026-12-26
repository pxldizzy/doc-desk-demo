// Adds the six fictional suppliers that uploads are compared with, and the control value for BANK_HASH_KEY.
// Adds only: never changes or deletes what is already there.
import pg from "pg";
import { dbConfig } from "./db-connection.ts";
import { SUPPLIERS, bankHash } from "./sample-data.ts";

export const KEY_CHECK = "DOC-DESK-KEY-CHECK";
/** Brightwell Repairs is left out on purpose: its first invoice has to stop as a new supplier. */
export const KNOWN = SUPPLIERS.slice(0, 6);

export async function addSuppliers(db: pg.Client, scope: "live" | "test", key: string) {
  await db.query("update public.app_settings set bank_key_check = $1 where bank_key_check is null", [bankHash(KEY_CHECK, key)]);
  const { rows } = await db.query("select bank_key_check from public.app_settings");
  if (rows[0]?.bank_key_check !== bankHash(KEY_CHECK, key)) {
    throw new Error("BANK_HASH_KEY is not the one this database was prepared with. Nothing was added.");
  }
  let added = 0;
  for (const s of KNOWN) {
    const r = await db.query(
      "insert into public.suppliers (scope, name, tax_id, bank_last4, bank_hash) values ($1, $2, $3, $4, $5) on conflict (scope, tax_id) do nothing",
      [scope, s.name, s.taxId, s.bank.slice(-4), bankHash(s.bank, key)],
    );
    added += r.rowCount ?? 0;
  }
  return added;
}

if (import.meta.main) {
  const url = process.env.SUPABASE_DB_URL;
  const key = process.env.BANK_HASH_KEY;
  if (!url || !key) throw new Error("SUPABASE_DB_URL and BANK_HASH_KEY must be set");
  const db = new pg.Client(dbConfig(url));
  await db.connect();
  try {
    await db.query("begin");
    const added = await addSuppliers(db, "live", key);
    await db.query("commit");
    console.log(`Suppliers added: ${added} of ${KNOWN.length}`);
  } catch (error) {
    await db.query("rollback").catch(() => {});
    throw error;
  } finally {
    await db.end();
  }
}
