import { createHash } from "node:crypto";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { score } from "@/lib/benchmark/score";
import { runChecks, normalize, type Facts } from "@/lib/invoice/checks";
import { pdfPages } from "@/lib/pipeline/file";
import { requestFingerprint } from "@/lib/pipeline/gemini";
import { perfectAnswer } from "../../scripts/benchmark-draw";
import { CHECKED_AS_OF, DRAWINGS } from "../../scripts/benchmark-set";
import { HIGH_AMOUNT_LIMITS, SUPPLIERS, bankHash } from "../../scripts/sample-data";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const lock = JSON.parse(readFileSync("benchmark/lock.json", "utf8")) as { truth: string; final: Record<string, string>; request: string | null };
const truthText = readFileSync("benchmark/truth.json", "utf8").replace(/\r\n/g, "\n");
const count = (part: string, kind: string) => DRAWINGS.filter((d) => d.part === part && d.kind === kind).length;

describe("the 30 measured invoices", () => {
  it("are split 10 and 20, with the main traps in the 20", () => {
    expect(["clean", "layout", "scan", "trap"].map((k) => [count("tuning", k), count("final", k)])).toEqual([[4, 8], [2, 4], [2, 3], [2, 5]]);
    const final = DRAWINGS.filter((d) => d.part === "final");
    expect(final.filter((d) => d.trap).map((d) => d.expected_reason)).toEqual(["sum_mismatch", "duplicate", "bank_changed", "missing_field", "sum_mismatch"]);
    expect(final.filter((d) => d.new_supplier).length).toBe(2);
    // Two layouts were never seen while tuning.
    const layouts = (part: string) => new Set(DRAWINGS.filter((d) => d.part === part).map((d) => d.look.layout));
    expect([...layouts("final")].filter((l) => !layouts("tuning").has(l)).sort()).toEqual(["german", "summary-first"]);
    // The duplicate comes after its original.
    const twice = final.find((d) => d.trap === "same invoice twice")!;
    expect(final.some((d) => d.position < twice.position && d.truth.is_invoice && twice.truth.is_invoice && d.truth.invoice_number === twice.truth.invoice_number)).toBe(true);
  });
  it("the final set and the right answers are the ones that were locked", () => {
    expect(sha(truthText)).toBe(lock.truth);
    expect(Object.keys(lock.final).sort()).toEqual(readdirSync("benchmark/final").sort());
    for (const [file, hash] of Object.entries(lock.final)) expect(sha(readFileSync(`benchmark/final/${file}`)), file).toBe(hash);
    expect(JSON.parse(truthText)).toEqual(JSON.parse(JSON.stringify(DRAWINGS.map(({ look, taxRate, ...item }) => { void look; void taxRate; return item; }))));
  });
  it("after the measurement the request to the AI stays the same", () => {
    // If this fails, the prompt, the model or the form of the answer was changed: the published numbers no longer describe the site. New 20 documents are needed.
    if (lock.request) expect(requestFingerprint()).toBe(lock.request);
    else expect(existsSync("benchmark/answers/final")).toBe(false);
  });
  it("a faultless answer gets every point, and every trap can be caught by the checks", async () => {
    for (const d of DRAWINGS) {
      const answer = perfectAnswer(d);
      expect(score(d.truth, answer).filter((r) => !r.correct), d.file).toEqual([]);
      const invoice = normalize(answer);
      const s = d.new_supplier ? null : SUPPLIERS.find((x) => x.name === invoice?.supplier_name);
      const facts: Facts = { supplier: s ? { id: s.id, name: s.name, accounts: [{ hash: bankHash(s.bank, "k"), last4: s.bank.slice(-4) }] } : null, same_file: null, same_number: d.expected_reason === "duplicate" ? "earlier" : null, similar: null };
      const pages = d.look.picture ? null : await pdfPages(new Uint8Array(readFileSync(`benchmark/${d.part}/${d.file}`)));
      const r = runChecks(answer, invoice, { pages, facts, today: CHECKED_AS_OF, limits: HIGH_AMOUNT_LIMITS, hash: (a) => bankHash(a, "k") });
      expect(r.primary_reason, `${d.file} ${r.checks.find((c) => c.result === "fail")?.message}`).toBe(d.expected_reason);
    }
  });
});

describe("comparing with the truth", () => {
  const d = DRAWINGS.find((x) => x.file === "t01.pdf")!;
  const wrong = (change: (a: ReturnType<typeof perfectAnswer>) => void) => { const a = perfectAnswer(d); change(a); return score(d.truth, a).filter((r) => !r.correct); };
  it("spaces and letter case do not matter, a cent and a digit do", () => {
    expect(wrong((a) => { a.supplier.value = " harbor &  PINE supplies"; })).toEqual([]);
    expect(wrong((a) => { a.total.value = "615,61 EUR"; })).toMatchObject([{ field: "total", expected: "615.60", found: "615.61" }]);
    expect(wrong((a) => { a.bank_account.value = "TEST-0000-4827"; })).toMatchObject([{ field: "bank_account" }]);
    expect(wrong((a) => { a.issue_date.value = "2026-12-19"; })).toEqual([]);
    expect(wrong((a) => { a.issue_date.value = "20.12.2026"; })).toMatchObject([{ field: "issue_date", expected: "2026-12-19", found: "2026-12-20" }]);
  });
  it("an invented value and a lost one are both mistakes", () => {
    const none = { value: null, quote: null, page: null };
    expect(wrong((a) => { a.due_date = none; })).toMatchObject([{ field: "due_date", found: null }]);
    const without = DRAWINGS.find((x) => x.file === "t03.pdf")!;
    const a = perfectAnswer(without);
    a.due_date = { value: "soon", quote: "soon", page: 1 };
    expect(score(without.truth, a).filter((r) => !r.correct)).toEqual([{ field: "due_date", expected: null, found: "soon", correct: false }]);
  });
  it("lines count as one table: a changed, lost or extra row is a mistake", () => {
    expect(wrong((a) => { a.lines[1]!.quantity = "16"; })[0]!.expected).toMatch(/^Line 2: Kraft paper roll/);
    expect(wrong((a) => { a.lines.pop(); })).toMatchObject([{ field: "lines", expected: "3 lines", found: "2 lines" }]);
    expect(wrong((a) => { a.lines.push(a.lines[0]!); })).toMatchObject([{ found: "4 lines" }]);
  });
  it("no usable answer, or an invoice taken for something else, is wrong everywhere", () => {
    expect(score(d.truth, null).every((r) => !r.correct)).toBe(true);
    expect(wrong((a) => { a.is_invoice = false; }).length).toBe(12);
    const quote = DRAWINGS.find((x) => x.file === "t10.pdf")!;
    expect(score(quote.truth, perfectAnswer(quote))).toEqual([{ field: "is_invoice", expected: "not an invoice", found: "not an invoice", correct: true }]);
  });
});
