// The time of Doc Desk itself: 10 synthetic invoices go through the site on this computer to the real Gemini, one after another.
//   npm run build && npm run time:live            says what would be sent and stops
//   npm run time:live -- --yes                    sends them once and saves benchmark/doc-desk-time.json
// The clock of an invoice runs from choosing the file until the result is on the screen. Waiting and repeats stay in it.
import { spawn } from "node:child_process";
import { createHash, createHmac } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { chromium } from "@playwright/test";
import pg from "pg";
import { dbConfig, isLocal } from "./db-connection.ts";
import { FIELDS, mistakes, type Right } from "./timing-score.ts";

const RESULT = "benchmark/doc-desk-time.json";
const ANSWERS = "benchmark/answers/timing";
const MAX_REQUESTS = 20;
const PER_READ = 2; // an answer in a wrong form is asked for once more at once
const GAP = 15_000; // below the site's own limit of 5 reads a minute, as with a person who works through a pile
const SITE = "http://127.0.0.1:3200";

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
if (existsSync(RESULT)) throw new Error("The result is already saved. It is not replaced.");
const url = process.env.SUPABASE_DB_URL!;
if (!isLocal(url) || !isLocal(process.env.NEXT_PUBLIC_SUPABASE_URL!)) throw new Error("Only with the local database");
for (const k of ["GEMINI_API_KEY", "JOBS_SIGNING_KEY", "OWNER_EMAIL", "OWNER_PASSWORD"]) if (!process.env[k]) throw new Error(`${k} is not set`);
const lock = JSON.parse(readFileSync("benchmark/timing-lock.json", "utf8")) as { truth: string; files: Record<string, string> };
const text = readFileSync("benchmark/timing-truth.json", "utf8").replace(/\r\n/g, "\n");
const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
if (sha(text) !== lock.truth) throw new Error("STOP: the right answers were changed after they were locked.");
const invoices = (JSON.parse(text) as Right[]).filter((r) => r.position > 0);
for (const r of invoices) if (sha(readFileSync(`benchmark/timing/${r.file}`)) !== lock.files[r.file]) throw new Error(`STOP: ${r.file} was changed after it was locked.`);
console.log(`${invoices.length} synthetic invoices, at most ${MAX_REQUESTS} requests to Gemini with repeats.`);
if (!process.argv.includes("--yes")) { console.log("Nothing was sent. Add -- --yes to send them."); process.exit(0); }

const db = new pg.Client(dbConfig(url));
await db.connect();
if ((await db.query("select 1 from documents where scope = 'live'")).rowCount) throw new Error("My uploads is not empty in the local database");
const since = (await db.query("select now() as t")).rows[0].t;
const sent = async (from: Date | string) => (await db.query("select count(*)::int as n from extractions where scope = 'live' and created_at >= $1", [from])).rows[0].n as number;
/** The permission covers every request of the day, a try that was cut off included. */
const requests = () => sent(new Date(Date.now() - 24 * 3_600_000));

const env = { ...process.env };
delete env.DOCDESK_TEST;
const server = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", "3200", "-H", "127.0.0.1"], { env, stdio: ["ignore", "ignore", "inherit"] });
const browser = await chromium.launch({ channel: "chrome" });
const rows: Record<string, unknown>[] = [];
try {
  for (let i = 0; ; i++) { if (await fetch(`${SITE}/login`).then((r) => r.ok, () => false)) break; if (i > 60) throw new Error("The site did not start"); await sleep(500); }
  const page = await browser.newPage({ viewport: { width: 1440, height: 900 } });
  await page.goto(`${SITE}/login`);
  await page.getByLabel("Email").fill(process.env.OWNER_EMAIL!);
  await page.getByLabel("Password").fill(process.env.OWNER_PASSWORD!);
  await page.getByRole("button", { name: "Sign in" }).click();
  await page.waitForURL(/\/overview/);
  mkdirSync(ANSWERS, { recursive: true });

  let last = 0;
  for (const r of invoices) {
    await page.goto(`${SITE}/upload`);
    await sleep(Math.max(0, last + GAP - Date.now()));
    if (await requests() > MAX_REQUESTS - PER_READ) throw new Error("STOP: the allowed number of requests could be passed");
    const started = last = Date.now();
    await page.getByLabel("Invoice file").setInputFiles(`benchmark/timing/${r.file}`);
    await page.waitForURL(/\/documents\//, { timeout: 60_000 });
    const id = page.url().split("/").pop()!;
    const result = page.locator("main").getByText(/^(Auto-approved|Needs review|This document could not be read)$/).filter({ visible: true });
    // Online the database calls the site every five minutes for what has to wait. Here the same call is made at the same minutes.
    let slot = Math.floor(Date.now() / 300_000), jobs = 0;
    while ((await result.count()) === 0) {
      const now = Math.floor(Date.now() / 300_000);
      if (now !== slot) {
        slot = now;
        const due = (await db.query("select 1 from documents where id = $1 and status = 'received' and next_attempt_at <= now()", [id])).rowCount;
        if (due) {
          if (await requests() > MAX_REQUESTS - PER_READ) throw new Error("STOP: the allowed number of requests could be passed");
          const time = String(Math.floor(Date.now() / 1000));
          await fetch(`${SITE}/api/jobs/retry`, { method: "POST", headers: { "x-docdesk-time": time, "x-docdesk-signature": createHmac("sha256", process.env.JOBS_SIGNING_KEY!).update(`${time}.retry`).digest("hex") } });
          jobs++;
        }
      }
      if (Date.now() - started > 3_600_000) throw new Error(`${r.file}: no result in an hour`);
      await sleep(100);
    }
    const ms = Date.now() - started;
    const doc = (await db.query("select d.status, d.primary_reason, i.* from documents d left join invoices i on i.document_id = d.id where d.id = $1", [id])).rows[0];
    const asked = (await db.query("select outcome, duration_ms, model, response from extractions where document_id = $1 order by created_at", [id])).rows;
    const iso = (v: unknown) => (v instanceof Date ? v.toLocaleDateString("sv-SE") : v === null || v === undefined ? "" : String(v));
    const column = { supplier: "supplier_name", tax_id: "supplier_tax_id" } as Record<string, string>;
    const wrong = mistakes(r.truth, Object.fromEntries(FIELDS.map((f) => [f, iso(doc[column[f] ?? f])])));
    writeFileSync(`${ANSWERS}/${r.file.replace(/\.\w+$/, ".json")}`, `${JSON.stringify(asked.map((a) => a.response), null, 2)}\n`);
    rows.push({ invoice: r.position, kind: r.kind, seconds: Math.round(ms / 100) / 10, status: doc.status, reason: doc.primary_reason, requests: asked.map((a) => ({ outcome: a.outcome, seconds: a.duration_ms === null ? null : Math.round(a.duration_ms / 100) / 10 })), scheduled_repeats: jobs, wrong });
    console.log(JSON.stringify(rows.at(-1)));
  }
  const sorted = rows.map((r) => r.seconds as number).sort((a, b) => a - b);
  const model = (await db.query("select distinct model from extractions where scope = 'live' and created_at >= $1", [since])).rows.map((m) => m.model).join(", ");
  const out = { measured_on: new Date().toLocaleDateString("sv-SE"), model, where: "the site on one computer with a local database, the real Gemini API", requests: await sent(since),
    median_seconds: Math.round((sorted[4]! + sorted[5]!) * 5) / 10, longest_seconds: sorted[9], sent_to_a_person: rows.filter((r) => r.status === "needs_review").length, invoices: rows };
  writeFileSync(RESULT, `${JSON.stringify(out, null, 1)}\n`);
  console.log(`Median ${out.median_seconds}s, longest ${out.longest_seconds}s, to a person ${out.sent_to_a_person} of 10, requests ${out.requests}`);
} catch (error) {
  // What was measured before the stop is kept, and it is not a result.
  if (rows.length) writeFileSync("benchmark/doc-desk-time.partial.json", `${JSON.stringify(rows, null, 1)}\n`);
  throw error;
} finally {
  await browser.close();
  server.kill();
  await db.end();
}
