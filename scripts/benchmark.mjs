// The measurement on the synthetic invoices, with the same code as the site.
//   npm run benchmark -- ask tuning          shows what would be sent and stops
//   npm run benchmark -- ask tuning --yes    asks the real Gemini, one request per file that has no saved answer yet
//                                            --max=6 stops after six requests
//   npm run benchmark -- score tuning        compares the saved answers with the truth; no requests, no database
//   npm run benchmark -- freeze              saves the fingerprints of the request, the rules and the files, once, before the measurement
//   npm run benchmark -- verify              compares them with what is here now
//   npm run benchmark -- ask second --yes    the measurement itself
//   npm run benchmark -- load                puts the result into the database for the Quality screen; no requests
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const [command, partName] = process.argv.slice(2);
const max = Number(process.argv.find((a) => a.startsWith("--max="))?.slice(6) ?? 40);
if (!Number.isInteger(max) || max < 1) throw new Error("--max needs a number");
const part = ["load", "freeze", "verify"].includes(command) && !["final", "second"].includes(partName) ? "second" : partName;
if (!["ask", "score", "load", "freeze", "verify"].includes(command) || !["tuning", "final", "second"].includes(part)) throw new Error("Use: ask second, score tuning, score final, score second, freeze, verify or load");
// The first measurement also keeps the 10 tuning documents.
const at = part === "second" ? { truth: "benchmark/second-truth.json", lock: "benchmark/second-lock.json", files: "benchmark/second" } : { truth: "benchmark/truth.json", lock: "benchmark/lock.json", files: "benchmark/final" };
const sha = (b) => createHash("sha256").update(b).digest("hex");
const readJson = (f) => JSON.parse(readFileSync(f, "utf8"));
const save = (f, v) => writeFileSync(f, `${JSON.stringify(v, null, 1)}\n`);

const truthText = readFileSync(at.truth, "utf8");
const lock = readJson(at.lock);
if (sha(truthText.replace(/\r\n/g, "\n")) !== lock.truth) throw new Error("STOP: the right answers were changed after they were locked.");
for (const [file, hash] of Object.entries(lock.final)) if (sha(readFileSync(`${at.files}/${file}`)) !== hash) throw new Error(`STOP: ${file} was changed after it was locked.`);
const items = JSON.parse(truthText).filter((i) => i.part === part);

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const vite = await createServer({ configFile: false, root: path(".."), logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null },
  resolve: { alias: { "@": path("../src"), "server-only": path("../node_modules/server-only/empty.js") } } });
try {
  const load = (p) => vite.ssrLoadModule(p);
  const { readDocument, readAnswer, aiModel, request, requestFingerprint } = await load("/src/lib/pipeline/gemini.ts");
  const { Extraction } = await load("/src/lib/invoice/schema.ts");
  const now = requestFingerprint();
  const { fingerprints, changed, NAMES, ROUNDS } = await load("/scripts/benchmark-lock.ts");
  const prints = fingerprints(request(), now, part === "second" ? "second" : "final");
  if (command === "freeze") {
    if (lock.request) throw new Error("The fingerprints are already saved. They are not replaced.");
    save(at.lock, { ...prints, measured_on: null });
    Object.assign(lock, prints);
    console.log("Saved.");
  }
  // The first measurement was made with the rules of its day, so it can only be looked at again, not asked or loaded.
  if (part !== "tuning" && !(part === "final" && command === "score")) {
    if (!lock.request) throw new Error("The fingerprints are not saved yet. Run: npm run benchmark -- freeze");
    const other = changed(lock, prints);
    if (command === "freeze" || command === "verify") for (const n of NAMES) console.log(`${other.includes(n) ? "CHANGED" : "same"}  ${n}: ${n === "final" ? `${Object.keys(prints.final).length} files` : n === "model" ? prints.model : prints[n].slice(0, 16)}`);
    if (other.length) throw new Error(`STOP: changed after it was fixed for the measurement: ${other.join(", ")}. A new measurement needs 20 new documents.`);
  }
  // Every version of the request has a folder of its own, so a change of the prompt asks again and old answers stay.
  const folder = `benchmark/answers/${part}/${now}`;
  const answerFile = (i) => `${folder}/${i.file.replace(/\.\w+$/, ".json")}`;
  const parse = (body) => { try { return Extraction.parse(JSON.parse(readAnswer(body).text ?? "")); } catch { return null; } };
  const usable = (i) => { const s = readJson(answerFile(i)); return parse(s.response); };

  if (command === "ask") {
    const missing = items.filter((i) => !existsSync(answerFile(i)));
    console.log(`${part}: ${items.length} documents, ${missing.length} without an answer, at most ${Math.min(max, missing.length * 2)} requests to ${aiModel()}, about ${Math.ceil((missing.length * 13) / 60)} minutes or more. Request version ${now}.`);
    console.log(`The key is ${process.env.GEMINI_API_KEY ? "set" : "NOT set"}. These requests are not counted in the limit shown on the Upload page.`);
    if (!process.argv.includes("--yes")) console.log("Nothing was sent. Add --yes to send them.");
    else {
      if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");
      if (part !== "tuning" && !lock.measured_on) save(at.lock, { ...lock, measured_on: new Date().toLocaleDateString("sv-SE") });
      mkdirSync(folder, { recursive: true });
      const { askAll } = await load("/scripts/benchmark-ask.ts");
      const { sent, waiting } = await askAll(missing, {
        max,
        read: (i) => readDocument(new Uint8Array(readFileSync(`benchmark/${part}/${i.file}`)), i.file.endsWith(".jpg") ? "image/jpeg" : "application/pdf"),
        save: (i, a) => save(answerFile(i), { asked_on: new Date().toLocaleDateString("sv-SE"), model: aiModel(), response: a.response }),
        pause: () => new Promise((r) => setTimeout(r, 13_000)), // below five requests a minute
        say: (i, text) => console.log(`${i.file}: ${text}`),
      });
      if (waiting.length) { process.exitCode = 1; console.log(`Still without an answer: ${waiting.map((i) => i.file).join(", ")}. Start the same command later: saved answers are not asked again.`); }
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
    const missing = items.filter((i) => !existsSync(answerFile(i)));
    if (missing.length) throw new Error(`${missing.length} answers are missing. Run: npm run benchmark -- ask ${part} --yes`);
    const { loadMeasurement } = await load("/src/lib/benchmark/load.ts");
    const { CHECKED_AS_OF } = await load("/scripts/benchmark-set.ts");
    const { SUPPLIERS } = await load("/scripts/sample-data.ts");
    const r = await loadMeasurement({ part: "final", round: ROUNDS[part].round, model: aiModel(), fingerprint: now, measuredOn: lock.measured_on, checkedAsOf: CHECKED_AS_OF, suppliers: SUPPLIERS.slice(0, 6), items: items.map((item) => ({ item, answer: usable(item) })) });
    console.log(`Loaded: ${r.documents} documents`);
  }
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
} finally { await vite.close(); }
