import { readFileSync } from "node:fs";
import type pg from "pg";

const LOCAL = ["127.0.0.1", "localhost", "[::1]"];
export const isLocal = (url: string) => LOCAL.includes(new URL(url).hostname);

/** The cloud database is reached only over an encrypted connection whose certificate is checked. */
export function dbConfig(url: string, caFile = process.env.SUPABASE_DB_CA): pg.ClientConfig {
  if (isLocal(url)) return { connectionString: url };
  if (!caFile) throw new Error("SUPABASE_DB_CA is not set: the cloud database needs its certificate file");
  const target = new URL(url);
  target.search = "";
  return { connectionString: target.toString(), ssl: { ca: readFileSync(caFile, "utf8"), rejectUnauthorized: true } };
}

/** Reads the project name and region out of the settings and refuses a mix of two projects. */
export function cloudTarget(apiUrl: string, dbUrl: string) {
  const ref = new URL(apiUrl).hostname.match(/^([a-z0-9]{20})\.supabase\.co$/)?.[1];
  if (!ref) throw new Error("NEXT_PUBLIC_SUPABASE_URL should look like https://<project>.supabase.co");
  const db = new URL(dbUrl);
  const region = db.hostname.match(/^aws-\d+-([a-z0-9-]+)\.pooler\.supabase\.com$/)?.[1];
  if (!region || db.port !== "5432") throw new Error("SUPABASE_DB_URL should be the Session pooler string (port 5432)");
  if (db.username !== `postgres.${ref}`) throw new Error("SUPABASE_DB_URL and NEXT_PUBLIC_SUPABASE_URL belong to different projects");
  return { ref, region };
}
