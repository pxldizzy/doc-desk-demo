// Copies the cloud database to a file outside the project, then restores that file into a temporary local
// database to prove that it works. Changes nothing in the cloud. Needs Docker. Prints no keys or passwords.
import { spawnSync } from "node:child_process";
import { mkdirSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { join } from "node:path";
import pg from "pg";
import { cloudTarget, dbConfig } from "./db-connection.ts";

const url = process.env.SUPABASE_DB_URL ?? "";
const { ref } = cloudTarget(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", url);
const target = new URL(url);
const BOX = "supabase_db_doc-desk";
const CHECK = "docdesk_restore_check";
const docker = (args: string[], options: { input?: Buffer; env?: Record<string, string> } = {}) => {
  const r = spawnSync("docker", args, { input: options.input, env: { ...process.env, ...options.env }, maxBuffer: 1 << 30 });
  if (r.status !== 0) throw new Error(`${args.slice(0, 4).join(" ")}: ${r.stderr.toString().replaceAll(decodeURIComponent(target.password), "***").slice(0, 1500)}`);
  return r.stdout;
};
const local = (database: string, sql: string) => docker(["exec", BOX, "psql", "-U", "supabase_admin", "-d", database, "-v", "ON_ERROR_STOP=1", "-Atc", sql]).toString().trim();
const COUNTS = ["auth.users", "public.profiles", "public.app_settings", "public.suppliers", "public.documents", "public.invoices", "public.line_items", "public.checks", "public.events", "supabase_migrations.schema_migrations"]
  .map((t) => `select '${t} ' || count(*) from ${t}`).join(" union all ") + " order by 1";

const now = new Date();
const stamp = `${now.toLocaleDateString("sv-SE")}-${now.toTimeString().slice(0, 5).replace(":", "")}`;
const folder = join(homedir(), "Documents", "doc-desk-backups");
mkdirSync(folder, { recursive: true });
const file = join(folder, `doc-desk-${stamp}.dump`);

docker(["cp", process.env.SUPABASE_DB_CA ?? "", `${BOX}:/tmp/docdesk-ca.crt`]);
const connection = `host=${target.hostname} port=${target.port} user=${target.username} dbname=postgres sslmode=verify-full sslrootcert=/tmp/docdesk-ca.crt`;
const dump = docker(["exec", "-e", "PGPASSWORD", BOX, "pg_dump", "-Fc", "-n", "public", "-n", "private", "-n", "auth", "-n", "supabase_migrations", connection], { env: { PGPASSWORD: decodeURIComponent(target.password) } });
writeFileSync(file, dump, { flag: "wx" });

const db = new pg.Client(dbConfig(url));
await db.connect();
const cloud = (await db.query(COUNTS)).rows.map((r) => Object.values(r)[0]).join("\n");
await db.end();

local("postgres", `drop database if exists ${CHECK}`);
local("postgres", `create database ${CHECK} template template0`);
try {
  local(CHECK, "drop schema public; create schema extensions; create extension if not exists \"uuid-ossp\" schema extensions; create extension if not exists pgcrypto schema extensions");
  docker(["exec", "-i", BOX, "pg_restore", "-U", "supabase_admin", "-d", CHECK, "--exit-on-error"], { input: dump });
  const restored = local(CHECK, COUNTS);
  if (restored !== cloud) throw new Error(`The restored copy differs.\nCloud:\n${cloud}\nCopy:\n${restored}`);
  console.log(`Project ${ref}\nCopy: ${file}, ${Math.round(statSync(file).size / 1024)} KB\nRestored into a temporary local database, all rows match:\n${restored}`);
} finally {
  local("postgres", `drop database if exists ${CHECK}`);
}
