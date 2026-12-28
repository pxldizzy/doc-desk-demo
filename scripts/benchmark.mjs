// The measurement on the synthetic invoices, with the same code as the site.
//   npm run benchmark -- ask tuning          shows what would be sent and stops
//   npm run benchmark -- ask tuning --yes    asks the real Gemini, one request per file that has no saved answer yet
//   npm run benchmark -- score tuning        compares the saved answers with the truth; no requests, no database
//   npm run benchmark -- ask final --yes     the measurement itself: fixes the request for good on its first start
//   npm run benchmark -- load                puts the final result into the database for the Quality screen; no requests
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const [command, partName] = process.argv.slice(2);
const part = command === "load" ? "final" : partName;
if (!["ask", "score", "load"].includes(command) || !["tuning", "final"].includes(part)) throw new Error("Use: ask tuning, ask final, score tuning, score final or load");
const sha = (b) => createHash("sha256").update(b).digest("hex");
const readJson = (f) => JSON.parse(readFileSync(f, "utf8"));
const save = (f, v) => writeFileSync(f, `${JSON.stringify(v, null, 1)}\n`);

const truthText = readFileSync("benchmark/truth.json", "utf8");
const lock = readJson("benchmark/lock.json");
if (sha(truthText.replace(/\r\n/g, "\n")) !== lock.truth) throw new Error("STOP: the right answers were changed after they were locked.");
for (const [file, hash] of Object.entries(lock.final)) if (sha(readFileSync(`benchmark/final/${file}`)) !== hash) throw new Error(`STOP: ${file} was changed after it was locked.`);
const items = JSON.parse(truthText).filter((i) => i.part === part);

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const vite = await createServer({ configFile: false, root: path(".."), logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null },
  resolve: { alias: { "@": path("../src"), "server-only": path("../node_modules/server-only/empty.js") } } });
try {
  const load = (p) => vite.ssrLoadModule(p);
  const { readDocument, readAnswer, aiModel, requestFingerprint } = await load("/src/lib/pipeline/gemini.ts");
  const { Extraction } = await load("/src/lib/invoice/schema.ts");
  const now = requestFingerprint();
  if (part === "final" && lock.request && lock.request !== now) throw new Error("STOP: the request to the AI was changed after the measurement. It needs 20 new documents.");
  // Every version of the request has a folder of its own, so a change of the prompt asks again and old answers stay.
  const folder = `benchmark/answers/${part}/${now}`;
  const answerFile = (i) => `${folder}/${i.file.replace(/\.\w+$/, ".json")}`;
  const parse = (body) => { try { return Extraction.parse(JSON.parse(readAnswer(body).text ?? "")); } catch { return null; } };
  const usable = (i) => { const s = readJson(answerFile(i)); return parse(s.response); };

  if (command === "ask") {
    const missing = items.filter((i) => !existsSync(answerFile(i)));
    console.log(`${part}: ${items.length} documents, ${missing.length} requests to ${aiModel()}, about ${Math.ceil((missing.length * 13) / 60)} minutes. Request version ${now}.`);
    console.log(`The key is ${process.env.GEMINI_API_KEY ? "set" : "NOT set"}. These requests are not counted in the limit shown on the Upload page.`);
    if (!process.argv.includes("--yes")) console.log("Nothing was sent. Add --yes to send them.");
    else {
      if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");
      if (part === "final" && !lock.request) save("benchmark/lock.json", { ...lock, request: now, measured_on: new Date().toLocaleDateString("sv-SE") });
      mkdirSync(folder, { recursive: true });
      let sent = 0;
      asking: for (const i of missing) {
        const bytes = new Uint8Array(readFileSync(`benchmark/${part}/${i.file}`));
        for (let tries = 1; tries <= 2; tries++) {
          if (sent++) await new Promise((r) => setTimeout(r, 13_000)); // below five requests a minute
          const a = await readDocument(bytes, i.file.endsWith(".jpg") ? "image/jpeg" : "application/pdf");
          if (a.outcome === "ok" || (a.outcome === "bad_json" && tries === 2)) {
            save(answerFile(i), { asked_on: new Date().toLocaleDateString("sv-SE"), model: aiModel(), tries, response: a.response });
            console.log(`${i.file}: ${a.outcome === "ok" ? "answer saved" : "no usable answer twice, saved as it is"}`);
            break;
          }
          if (a.outcome === "bad_json") { console.log(`${i.file}: the answer had a wrong form, asking once more`); continue; }
          console.log(`${i.file}: ${a.outcome}${a.status ? ` ${a.status}` : ""}. Stopped. Start the same command again later: saved answers are not asked again.`);
          process.exitCode = 1;
          break asking;
        }
      }
      console.log(`Requests sent: ${sent}`);
    }
  }

  if (command === "score") {
    const { score } = await load("/src/lib/benchmark/score.ts");
    const { normalize, runChecks } = await load("/src/lib/invoice/checks.ts");
    const { pdfPages } = await load("/src/lib/pipeline/file.ts");
    const { SUPPLIERS, HIGH_AMOUNT_LIMITS, bankHash } = await load("/scripts/sample-data.ts");
    const { CHECKED_AS_OF } = await load("/scripts/benchmark-set.ts");
    const ready = items.filter((i) => existsSync(answerFile(i)));
    let [right, all, full, reasons] = [0, 0, 0, 0];
    for (const i of ready) {
      const answer = usable(i);
      const rows = score(i.truth, answer);
      const values = rows.filter((r) => r.field !== "is_invoice" && r.field !== "lines");
      right += values.filter((r) => r.correct).length; all += values.length;
      if (rows.every((r) => r.correct)) full++;
      const invoice = answer && normalize(answer);
      const s = SUPPLIERS.slice(0, 6).find((x) => (invoice?.supplier_tax_id ? x.taxId === invoice.supplier_tax_id : x.name.toLowerCase() === invoice?.supplier_name?.toLowerCase()));
      const result = answer && runChecks(answer, invoice, { today: CHECKED_AS_OF, limits: HIGH_AMOUNT_LIMITS, hash: (a) => bankHash(a, "local"),
        pages: i.file.endsWith(".pdf") ? await pdfPages(new Uint8Array(readFileSync(`benchmark/${part}/${i.file}`))) : null,
        facts: { supplier: s ? { id: s.id, name: s.name, accounts: [{ hash: bankHash(s.bank, "local"), last4: s.bank.slice(-4) }] } : null, same_file: null, same_number: null, similar: null } });
      const reason = result?.primary_reason ?? null;
      if (answer && reason === i.expected_reason) reasons++;
      console.log(`${i.file} ${i.kind}${i.trap ? ` (${i.trap})` : ""}: ${!answer ? "no usable answer" : reason ?? "all checks passed"}${answer && reason !== i.expected_reason ? `, expected ${i.expected_reason ?? "all checks passed"}: ${result.checks.find((c) => c.code === reason)?.message ?? ""}` : ""}`);
      for (const r of rows.filter((x) => !x.correct)) console.log(`   ${r.field}: right ${r.expected ?? "(nothing)"}, read ${r.found ?? "(nothing)"}`);
    }
    console.log(`Answers: ${ready.length} of ${items.length}. Fields right: ${right} of ${all}. Fully right: ${full} of ${ready.length}. Checks as expected: ${reasons} of ${ready.length}. Request version ${now}.`);
  }

  if (command === "load") {
    if (!lock.request) throw new Error("There is no final measurement yet.");
    const missing = items.filter((i) => !existsSync(answerFile(i)));
    if (missing.length) throw new Error(`${missing.length} answers are missing. Run: npm run benchmark -- ask final --yes`);
    const { loadMeasurement } = await load("/src/lib/benchmark/load.ts");
    const { CHECKED_AS_OF } = await load("/scripts/benchmark-set.ts");
    const { SUPPLIERS } = await load("/scripts/sample-data.ts");
    const r = await loadMeasurement({ part: "final", model: aiModel(), fingerprint: now, measuredOn: lock.measured_on, checkedAsOf: CHECKED_AS_OF, suppliers: SUPPLIERS.slice(0, 6), items: items.map((item) => ({ item, answer: usable(item) })) });
    console.log(`Loaded: ${r.documents} documents`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally { await vite.close(); }
