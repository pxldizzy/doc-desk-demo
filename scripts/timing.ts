// The measurement of time.
//   npm run timing -- score <doc-desk-times.json> <export.csv>   compares both with the right answers and saves benchmark/timing-result.json
//   npm run timing -- load                                       puts the saved result into the database for the Quality screen
//   npm run cloud:times                                          the same for the cloud database
// Neither asks the AI. A result that is already there is never replaced.
import { createHash } from "node:crypto";
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import pg from "pg";
import { dbConfig } from "./db-connection.ts";
import { scoreTimes, type Right, type TimeRow } from "./timing-score.ts";

const RESULT = "benchmark/timing-result.json";

export async function loadTimes(db: pg.Client, rows: TimeRow[], part: "final" | "placeholder" = "final") {
  if (rows.length !== 20) throw new Error(`${rows.length} rows instead of 20`);
  const { rows: old } = await db.query("select count(*)::int as n from public.benchmark_times where part = $1", [part]);
  if (old[0].n) throw new Error("The times are already in this database. They are not replaced.");
  for (const r of rows) {
    await db.query("insert into public.benchmark_times (part, invoice, method, kind, seconds, hands_on_seconds, mistakes, interrupted) values ($1, $2, $3, $4, $5, $6, $7, $8)",
      [part, r.invoice, r.method, r.kind, r.seconds, r.hands_on_seconds, r.mistakes, r.interrupted]);
  }
}

async function main() {
  const [command, times, csv] = process.argv.slice(2);
  if (command === "score" && times && csv) {
    if (existsSync(RESULT)) throw new Error("The result is already saved. It is not replaced.");
    const truth = readFileSync("benchmark/timing-truth.json", "utf8").replace(/\r\n/g, "\n");
    if (createHash("sha256").update(truth).digest("hex") !== JSON.parse(readFileSync("benchmark/timing-lock.json", "utf8")).truth) throw new Error("STOP: the right answers were changed after they were locked.");
    const rows = scoreTimes(JSON.parse(truth) as Right[], JSON.parse(readFileSync(times, "utf8")), readFileSync(csv, "utf8"));
    for (const r of rows) {
      console.log(`${r.invoice} ${r.kind}, ${r.method}: ${r.seconds}s${r.hands_on_seconds === null ? "" : `, hands-on ${r.hands_on_seconds}s`}, ${r.mistakes} wrong${r.interrupted ? ", interrupted" : ""}${r.notes.length ? ` (${r.notes.join("; ")})` : ""}`);
      for (const w of r.wrong) console.log(`   ${w.field}: right ${w.right}, got ${w.got}`);
    }
    // What was measured is kept next to the result.
    mkdirSync("benchmark/answers/timing", { recursive: true });
    copyFileSync(times, "benchmark/answers/timing/doc-desk-times.json");
    copyFileSync(csv, "benchmark/answers/timing/export.csv");
    writeFileSync(RESULT, `${JSON.stringify(rows, null, 1)}\n`);
    console.log(`Saved: ${RESULT}`);
  } else if (command === "load") {
    if (!process.env.SUPABASE_DB_URL) throw new Error("SUPABASE_DB_URL is not set");
    const rows = JSON.parse(readFileSync(RESULT, "utf8")) as TimeRow[];
    const db = new pg.Client(dbConfig(process.env.SUPABASE_DB_URL));
    await db.connect();
    try {
      await db.query("begin");
      await loadTimes(db, rows);
      const { rows: seen } = await db.query("select * from public.quality_times()");
      await db.query("commit");
      console.log(`Loaded: ${rows.length} rows`);
      for (const s of seen) console.log(`${s.method}: median ${s.median_seconds}s${s.median_hands_on === null ? "" : `, hands-on ${s.median_hands_on}s`}, ${s.mistakes} wrong values`);
    } catch (error) { await db.query("rollback").catch(() => {}); throw error; } finally { await db.end(); }
  } else throw new Error("Use: score <doc-desk-times.json> <export.csv>, or load");
}
if (import.meta.main) await main().catch((e) => { console.error(e.message); process.exitCode = 1; });
