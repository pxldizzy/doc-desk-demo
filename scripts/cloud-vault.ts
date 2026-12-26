// Puts the two settings of the retry schedule into Supabase Vault. The owner runs it. Prints no values.
import pg from "pg";
import { cloudTarget, dbConfig } from "./db-connection.ts";

const JOBS_URL = "https://doc-desk-ecru.vercel.app/api/jobs/retry";
const url = process.env.SUPABASE_DB_URL ?? "";
const key = process.env.JOBS_SIGNING_KEY ?? "";
const { ref } = cloudTarget(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", url);
if (!/^[0-9a-f]{64}$/.test(key)) throw new Error("JOBS_SIGNING_KEY is not filled in .env.cloud.local");
const db = new pg.Client(dbConfig(url));
await db.connect();
try {
  await db.query("begin");
  for (const [name, value] of [["jobs_signing_key", key], ["jobs_url", JOBS_URL]] as const) {
    const { rows } = await db.query("select id, decrypted_secret = $2 as same from vault.decrypted_secrets where name = $1", [name, value]);
    if (rows[0] && !rows[0].same) throw new Error(`${name} is already in Vault with another value. Nothing was changed.`);
    if (!rows[0]) await db.query("select vault.create_secret($1, $2)", [value, name]);
    console.log(`${name}: ${rows[0] ? "already there" : "added"}`);
  }
  await db.query("commit");
  console.log(`Done. Project ${ref}`);
} catch (error) {
  await db.query("rollback").catch(() => {});
  // Database errors may quote the values, so only our own messages are shown in full.
  console.error(error instanceof pg.DatabaseError ? `Database error ${error.code}. Nothing was changed.` : (error as Error).message);
  process.exitCode = 1;
} finally {
  await db.end();
}
