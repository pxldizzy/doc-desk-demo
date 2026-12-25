// Fills .env.local from the local Supabase stack. Prints names only, never values.
import { execSync } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { randomBytes } from "node:crypto";

if (existsSync(".env.local")) {
  console.log(".env.local already exists, left unchanged");
  process.exit(0);
}
const raw = execSync("npx supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] });
const status = Object.fromEntries(
  [...raw.matchAll(/^([A-Z0-9_]+)="?(.*?)"?\r?$/gm)].map((m) => [m[1], m[2]]),
);
const values = {
  NEXT_PUBLIC_SUPABASE_URL: status.API_URL,
  NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: status.PUBLISHABLE_KEY,
  SUPABASE_SECRET_KEY: status.SECRET_KEY,
  SUPABASE_DB_URL: status.DB_URL,
  BANK_HASH_KEY: randomBytes(32).toString("hex"),
  OWNER_EMAIL: "owner@docdesk.test",
  OWNER_PASSWORD: randomBytes(12).toString("base64url"),
};
const missing = Object.keys(values).filter((k) => !values[k]);
if (missing.length) throw new Error(`Local Supabase did not report: ${missing.join(", ")}`);
writeFileSync(".env.local", Object.entries(values).map(([k, v]) => `${k}=${v}`).join("\n") + "\n");
console.log("Written to .env.local:", Object.keys(values).join(", "));
