// Runs the database tests against the cloud project. Every test rolls back what it adds.
import { spawnSync } from "node:child_process";
import { cloudTarget } from "./db-connection.ts";

const { ref } = cloudTarget(process.env.NEXT_PUBLIC_SUPABASE_URL ?? "", process.env.SUPABASE_DB_URL ?? "");
console.log(`Testing the cloud project ${ref}`);
const run = spawnSync(process.execPath, ["node_modules/vitest/vitest.mjs", "run", "--project", "db", "--reporter=verbose", "--testTimeout=30000", "--maxWorkers=3"],
  { stdio: "inherit", env: { ...process.env, DOCDESK_CLOUD: "1" } });
process.exitCode = run.status ?? 1;
