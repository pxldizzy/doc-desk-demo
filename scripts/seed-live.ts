// Adds the six fictional suppliers that uploads are compared with, and the control value for BANK_HASH_KEY.
// Adds only: never changes or deletes what is already there.
import pg from "pg";
import { dbConfig } from "./db-connection.ts";
import { SUPPLIERS, bankHash } from "./sample-data.ts";

export const KEY_CHECK = "DOC-DESK-KEY-CHECK";
/** Brightwell Repairs is left out on purpose: its first invoice has to stop as a new supplier. */
export const KNOWN = SUPPLIERS.slice(0, 6);

/**
 * Stops when BANK_HASH_KEY is not the key this database was prepared with. The first time there is no control value yet:
 * then the suppliers already saved must fit the key, and only after that the control value is written.
 */
export async function confirmKey(db: pg.Client, key: string) {
  const right = bankHash(KEY_CHECK, key);
  const { rows } = await db.query("select bank_key_check from public.app_settings");
  if (!rows[0]) throw new Error("The settings row is missing. Load the sample documents first.");
  let fits = rows[0].bank_key_check === right;
  if (rows[0].bank_key_check === null) {
    const saved = await db.query("select tax_id, bank_hash from public.suppliers where bank_hash is not null");
    fits = saved.rows.every((r) => { const s = SUPPLIERS.find((x) => x.taxId === r.tax_id); return !s || r.bank_hash === bankHash(s.bank, key); });
    if (fits) await db.query("update public.app_settings set bank_key_check = $1", [right]);
  }
  if (!fits) throw new Error("STOP: BANK_HASH_KEY is not the key the suppliers in this database were saved with. Nothing was changed.");
}

export async function addSuppliers(db: pg.Client, scope: "live" | "test", key: string) {
  await confirmKey(db, key);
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
