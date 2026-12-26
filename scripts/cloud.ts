// Moves the database structure to the cloud project named in .env.cloud.local.
//   check    shows which project this is and what is in it, changes nothing
//   migrate  applies the files from supabase/migrations
// Prints no keys, passwords or connection strings.
import { spawnSync } from "node:child_process";
import { readdirSync } from "node:fs";
import { resolve } from "node:path";
import pg from "pg";
import { cloudTarget, dbConfig } from "./db-connection.ts";

const REGION = "ap-southeast-1";
const NAMES = ["NEXT_PUBLIC_SUPABASE_URL", "NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY", "SUPABASE_DB_URL", "SUPABASE_DB_CA", "BANK_HASH_KEY", "OWNER_EMAIL"] as const;
const env = Object.fromEntries(NAMES.map((n) => [n, process.env[n] ?? ""])) as Record<(typeof NAMES)[number], string>;
const files = readdirSync("supabase/migrations").filter((f) => f.endsWith(".sql")).map((f) => f.split("_")[0]).sort();

async function check() {
  const empty = NAMES.filter((n) => !env[n]);
  if (empty.length) throw new Error(`Not filled in .env.cloud.local: ${empty.join(", ")}`);
  if (!env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY.startsWith("sb_publishable_")) throw new Error("NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY should start with sb_publishable_");
  if (/\[|YOUR-/.test(env.SUPABASE_DB_URL)) throw new Error("Replace [YOUR-PASSWORD] in SUPABASE_DB_URL with the database password");
  const { ref, region } = cloudTarget(env.NEXT_PUBLIC_SUPABASE_URL, env.SUPABASE_DB_URL);
  if (region !== REGION) throw new Error(`Region is ${region}, expected ${REGION} (Singapore)`);

  const settings = await fetch(`${env.NEXT_PUBLIC_SUPABASE_URL}/auth/v1/settings`, { headers: { apikey: env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY } });
  if (!settings.ok) throw new Error(`The project did not accept the publishable key (${settings.status})`);
  const { disable_signup } = (await settings.json()) as { disable_signup: boolean };

  const db = new pg.Client(dbConfig(env.SUPABASE_DB_URL));
  await db.connect();
  try {
    const one = async (sql: string, params: unknown[] = []) => (await db.query(sql, params)).rows;
    const tables = (await one("select relname from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r','v') order by 1")).map((r) => r.relname as string);
    const history = (await one("select to_regclass('supabase_migrations.schema_migrations') is not null as yes"))[0].yes;
    const applied: string[] = history ? (await one("select version from supabase_migrations.schema_migrations order by 1")).map((r) => r.version) : [];
    const owner = (await one("select 1 from auth.users where email = lower($1)", [env.OWNER_EMAIL])).length === 1;
    const users = (await one("select count(*)::int as n from auth.users"))[0].n;
    console.log(`Project:       ${ref}\nRegion:        ${region} (Singapore)\nSign-up:       ${disable_signup ? "closed" : "OPEN"}`);
    console.log(`Users:         ${users}, owner account ${owner ? "found" : "NOT found"}\nTables:        ${tables.length ? tables.join(", ") : "none, the database is empty"}`);
    console.log(`Migrations:    ${applied.length} of ${files.length} applied`);
    const unknown = applied.filter((v) => !files.includes(v));
    const foreign = unknown.length > 0 || (applied.length === 0 && tables.length > 0);
    return { ready: disable_signup && owner, foreign, applied };
  } finally {
    await db.end();
  }
}

/** Runs the Supabase tool against this one database only, without signing in to the account. */
function supabase(...args: string[]) {
  const target = new URL(env.SUPABASE_DB_URL);
  target.search = "";
  target.searchParams.set("sslmode", "verify-full");
  target.searchParams.set("sslrootcert", resolve(env.SUPABASE_DB_CA));
  const run = spawnSync(process.execPath, ["node_modules/supabase/dist/supabase.js", ...args, `--remote=${target}`], { encoding: "utf8" });
  const password = decodeURIComponent(target.password);
  let text = `${run.stdout}${run.stderr}`;
  for (const secret of [target.toString(), target.password, password]) text = text.replaceAll(secret, "***");
  console.log(text.trim());
  if (run.status !== 0) throw new Error(`supabase ${args.join(" ")} failed`);
}

try {
  const command = process.argv[2];
  if (command !== "check" && command !== "migrate") throw new Error("Use: check or migrate");
  const state = await check();
  if (state.foreign) throw new Error("STOP: this database already holds something that is not Doc Desk. Nothing was changed.");
  if (!state.ready) throw new Error("STOP: close sign-up and create the owner account first. Nothing was changed.");
  if (command === "migrate") {
    supabase("db", "push", "--dry-run");
    supabase("db", "push", "--yes");
    const after = await check();
    if (after.applied.join() !== files.join()) throw new Error("The list of applied migrations differs from the local files");
  }
} catch (error) {
  console.error((error as Error).message);
  process.exitCode = 1;
}
