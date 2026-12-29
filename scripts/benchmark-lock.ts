import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const text = (file: string) => readFileSync(file, "utf8").replace(/\r\n/g, "\n");
const LAST_MIGRATION = "20261230000500";

/** The measurements. The first one stays as it was; the rules of the site are compared with the last one. */
export const ROUNDS = {
  final: { round: 1, folder: "benchmark/final", truth: "benchmark/truth.json", lock: "benchmark/lock.json" },
  second: { round: 2, folder: "benchmark/second", truth: "benchmark/second-truth.json", lock: "benchmark/second-lock.json" },
} as const;
export type Round = keyof typeof ROUNDS;
export const LAST: Round = "second";

/** Everything that decides whether an answer passes, and how it is compared with the truth. */
const RULES = () => [
  ...readdirSync("src/lib/invoice").map((f) => `src/lib/invoice/${f}`), "src/lib/benchmark/score.ts", "scripts/benchmark-set.ts", "scripts/benchmark-second.ts", "scripts/sample-data.ts",
  ...readdirSync("supabase/migrations").filter((f) => f.slice(0, 14) <= LAST_MIGRATION).map((f) => `supabase/migrations/${f}`),
].sort();

/** Fingerprints of the measurement. They are saved before its first request and compared before every later step. */
export function fingerprints(request: { model: string; prompt: unknown; response_format: unknown }, whole: string, round: Round = LAST) {
  const { folder, truth } = ROUNDS[round];
  return {
    request: whole, model: request.model, prompt: sha(JSON.stringify(request.prompt)), schema: sha(JSON.stringify(request.response_format)),
    rules: sha(RULES().map((f) => `${f} ${sha(text(f))}`).join("\n")), truth: sha(text(truth)),
    final: Object.fromEntries(readdirSync(folder).sort().map((f) => [f, sha(readFileSync(`${folder}/${f}`))])),
  };
}
export type Fingerprints = ReturnType<typeof fingerprints>;
export const NAMES = ["request", "model", "prompt", "schema", "rules", "truth", "final"] as const;
/** The names of everything that is not the same as when it was saved. */
export const changed = (saved: Partial<Fingerprints>, now: Fingerprints) => NAMES.filter((n) => JSON.stringify(saved[n]) !== JSON.stringify(now[n]));
