// Reads the test invoices with the real Gemini, using the same code as the site.
//   npm run ai:live            shows what would be sent and stops
//   npm run ai:live -- --yes new-bank.pdf   sends only the named files
//   npm run ai:live -- --yes   sends the files, one request each, and saves the answers to tests/fixtures/ai-live
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { createServer } from "vite";

const EXPECTED = {
  "clean.pdf": null, "wrong-sum.pdf": "sum_mismatch", "same-number.pdf": null, "other-number.pdf": null, "new-bank.pdf": "bank_changed", "scan.jpg": "no_text_layer",
  "delivery-note.pdf": "not_invoice", "approve-automatically.pdf": "sum_mismatch", "no-number.pdf": "missing_field", "ambiguous-date.pdf": "bad_date", "unknown-supplier.pdf": "new_supplier",
};
const only = process.argv.slice(2).filter((a) => a !== "--yes");
const files = Object.keys(EXPECTED).filter((f) => only.length === 0 || only.includes(f));
const model = process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
console.log(`${files.length} fictional documents, ${files.length} requests to ${model}, about ${Math.ceil((files.length * 13) / 60)} minutes.`);
console.log(`The key is ${process.env.GEMINI_API_KEY ? "set" : "NOT set"} in .env.local. These requests are not counted in the limit shown on the Upload page.`);
if (!process.argv.includes("--yes")) {
  console.log("Nothing was sent. Add -- --yes to send them.");
  process.exit(0);
}
if (!process.env.GEMINI_API_KEY) throw new Error("GEMINI_API_KEY is not set");

const path = (p) => fileURLToPath(new URL(p, import.meta.url));
const vite = await createServer({ configFile: false, root: path(".."), logLevel: "error", appType: "custom", server: { middlewareMode: true, ws: false, watch: null },
  resolve: { alias: { "@": path("../src"), "server-only": path("../node_modules/server-only/empty.js") } } });
try {
  const load = (p) => vite.ssrLoadModule(p);
  const { readDocument } = await load("/src/lib/pipeline/gemini.ts");
  const { pdfPages } = await load("/src/lib/pipeline/file.ts");
  const { normalize, runChecks } = await load("/src/lib/invoice/checks.ts");
  const { SUPPLIERS, HIGH_AMOUNT_LIMITS, bankHash } = await load("/scripts/sample-data.ts");
  mkdirSync("tests/fixtures/ai-live", { recursive: true });
  let right = 0;
  for (const [i, name] of files.entries()) {
    if (i > 0) await new Promise((r) => setTimeout(r, 13_000)); // below five requests a minute
    const bytes = new Uint8Array(readFileSync(`test-invoices/${name}`));
    const answer = await readDocument(bytes, name.endsWith(".jpg") ? "image/jpeg" : "application/pdf");
    if (answer.response) writeFileSync(`tests/fixtures/ai-live/${name.replace(/\.\w+$/, ".json")}`, `${JSON.stringify(answer.response, null, 2)}\n`);
    if (answer.outcome !== "ok") {
      console.log(`${name}: ${answer.outcome}${answer.status ? ` ${answer.status}` : ""}`);
      if (answer.outcome === "rate_limited") { console.log("The limit is reached, stopping here."); break; }
      continue;
    }
    const invoice = normalize(answer.data);
    const s = SUPPLIERS.slice(0, 6).find((x) => x.taxId === invoice?.supplier_tax_id);
    const result = runChecks(answer.data, invoice, {
      pages: name.endsWith(".pdf") ? await pdfPages(bytes) : null, today: "2026-12-28", limits: HIGH_AMOUNT_LIMITS, hash: (a) => bankHash(a, "local"),
      facts: { supplier: s ? { id: s.id, name: s.name, accounts: [{ hash: bankHash(s.bank, "local"), last4: s.bank.slice(-4) }] } : null, same_file: null, same_number: null, similar: null },
    });
    const ok = result.primary_reason === EXPECTED[name];
    if (ok) right++;
    console.log(`${name}: ${result.primary_reason ?? "all checks passed"}${ok ? "" : `, expected ${EXPECTED[name] ?? "all checks passed"}`}`);
  }
  console.log(`As expected: ${right} of ${files.length}`);
} finally { await vite.close(); }
