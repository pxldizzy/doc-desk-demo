import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const text = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const LAST_MIGRATION = "20261230000400";

/** Everything that decides whether an answer passes, and how it is compared with the truth. */
const RULES = () => [
  ...readdirSync("src/lib/invoice").map((f) => `src/lib/invoice/${f}`), "src/lib/benchmark/score.ts", "scripts/benchmark-set.ts", "scripts/sample-data.ts",
  ...readdirSync("supabase/migrations").filter((f) => f.slice(0, 14) <= LAST_MIGRATION).map((f) => `supabase/migrations/${f}`),
].sort();

/** Fingerprints of the measurement. They are saved before its first request and compared before every later step. */
export function fingerprints(request: { model: string; prompt: unknown; response_format: unknown }, whole: string) {
  return {
    request: whole, model: request.model, prompt: sha(JSON.stringify(request.prompt)), schema: sha(JSON.stringify(request.response_format)),
    rules: sha(RULES().map((f) => `${f} ${sha(text(f))}`).join("\n")), truth: sha(text("benchmark/truth.json")),
    final: Object.fromEntries(readdirSync("benchmark/final").sort().map((f) => [f, sha(readFileSync(`benchmark/final/${f}`))])),
  };
}
export type Fingerprints = ReturnType<typeof fingerprints>;
export const NAMES = ["request", "model", "prompt", "schema", "rules", "truth", "final"] as const;
/** The names of everything that is not the same as when it was saved. */
export const changed = (saved: Partial<Fingerprints>, now: Fingerprints) => NAMES.filter((n) => JSON.stringify(saved[n]) !== JSON.stringify(now[n]));
