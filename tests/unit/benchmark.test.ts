import { createHash } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { score } from "@/lib/benchmark/score";
import { runChecks, normalize, type Facts } from "@/lib/invoice/checks";
import { pdfPages } from "@/lib/pipeline/file";
import { readAnswer, request, requestFingerprint } from "@/lib/pipeline/gemini";
import { Extraction } from "@/lib/invoice/schema";
import type { AiResult } from "@/lib/pipeline/gemini";
import { LAST, ROUNDS, changed, fingerprints, type Fingerprints } from "../../scripts/benchmark-lock";
import { askAll } from "../../scripts/benchmark-ask";
import { perfectAnswer } from "../../scripts/benchmark-draw";
import { SECOND_DRAWINGS } from "../../scripts/benchmark-second";
import { CHECKED_AS_OF, DRAWINGS } from "../../scripts/benchmark-set";
import { HIGH_AMOUNT_LIMITS, SUPPLIERS, bankHash } from "../../scripts/sample-data";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const count = (part: string, kind: string) => DRAWINGS.filter((d) => d.part === part && d.kind === kind).length;

describe("the measured invoices", () => {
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
  it("the second set is new, with every earlier trap and the lost bank account", () => {
    expect(["clean", "layout", "scan", "trap"].map((k) => SECOND_DRAWINGS.filter((d) => d.kind === k).length)).toEqual([7, 4, 3, 6]);
    expect(SECOND_DRAWINGS.filter((d) => d.trap).map((d) => d.expected_reason).sort()).toEqual(["bank_changed", "duplicate", "missing_field", "missing_field", "sum_mismatch", "sum_mismatch"]);
    expect(SECOND_DRAWINGS.filter((d) => d.new_supplier).length).toBe(2);
    const layouts = new Set(DRAWINGS.map((d) => d.look.layout));
    expect([...new Set(SECOND_DRAWINGS.map((d) => d.look.layout))].filter((l) => !layouts.has(l)).sort()).toEqual(["band", "french"]);
    // Nothing is taken from the first 30: no number, total or new supplier. Inside the set only the duplicate repeats.
    const values = (list: typeof DRAWINGS, key: "invoice_number" | "total") => list.flatMap((d) => (d.truth.is_invoice && d.truth[key] !== null ? [String(d.truth[key])] : []));
    for (const key of ["invoice_number", "total"] as const) {
      const [old, now] = [values(DRAWINGS, key), values(SECOND_DRAWINGS, key)];
      expect(now.filter((v) => old.includes(v)), key).toEqual([]);
      expect(now.length - new Set(now).size, key).toBe(1);
    }
    const none = SECOND_DRAWINGS.find((d) => d.trap === "no bank account")!;
    expect(none.truth).toMatchObject({ is_invoice: true, bank_account: null });
    expect(none.new_supplier).toBe(false);
  });
  it.each([["final", DRAWINGS], ["second", SECOND_DRAWINGS]] as const)("the %s set and its right answers are the ones that were locked", (round, drawings) => {
    const { folder, truth, lock: file } = ROUNDS[round];
    const saved = JSON.parse(readFileSync(file, "utf8")) as Fingerprints;
    const text = readFileSync(truth, "utf8").replace(/\r\n/g, "\n");
    expect(sha(text)).toBe(saved.truth);
    expect(Object.keys(saved.final).length).toBe(20);
    expect(Object.keys(saved.final).sort()).toEqual(readdirSync(folder).sort());
    for (const [name, hash] of Object.entries(saved.final)) expect(sha(readFileSync(`${folder}/${name}`)), name).toBe(hash);
    expect(JSON.parse(text)).toEqual(JSON.parse(JSON.stringify(drawings.map(({ look, taxRate, ...item }) => { void look; void taxRate; return item; }))));
  });
  it("the request to the AI and the rules of the checks stay as they were when the last measurement began", () => {
    // If this fails, the prompt, the model, the form of the answer or a check was changed: the published numbers no longer describe the site. New 20 documents are needed.
    const lock = JSON.parse(readFileSync(ROUNDS[LAST].lock, "utf8")) as Fingerprints;
    const now = fingerprints(request(), requestFingerprint());
    expect(changed(lock, now)).toEqual([]);
    expect(changed({ ...lock, model: "another", rules: "x" }, now)).toEqual(["model", "rules"]);
    // Both measurements sent the same request; only the rules of the site and the documents differ.
    const first = JSON.parse(readFileSync(ROUNDS.final.lock, "utf8")) as Fingerprints;
    expect(changed(first, now)).toEqual(["rules", "truth", "final"]);
  });
  const facts = (name: string | null | undefined, duplicate: boolean): Facts => {
    const s = SUPPLIERS.slice(0, 6).find((x) => x.name === name);
    return { supplier: s ? { id: s.id, name: s.name, accounts: [{ hash: bankHash(s.bank, "k"), last4: s.bank.slice(-4) }] } : null, same_file: null, same_number: duplicate ? "earlier" : null, similar: null };
  };
  const judge = async (d: (typeof DRAWINGS)[number], answer: Extraction) => {
    const invoice = normalize(answer);
    const pages = d.look.picture ? null : await pdfPages(new Uint8Array(readFileSync(`benchmark/${d.part}/${d.file}`)));
    return runChecks(answer, invoice, { pages, facts: facts(invoice?.supplier_name, d.expected_reason === "duplicate"), today: CHECKED_AS_OF, limits: HIGH_AMOUNT_LIMITS, hash: (a) => bankHash(a, "k") });
  };
  it("a faultless answer gets every point, and every trap can be caught by the checks", async () => {
    for (const d of [...DRAWINGS, ...SECOND_DRAWINGS]) {
      const answer = perfectAnswer(d);
      expect(score(d.truth, answer).filter((r) => !r.correct), d.file).toEqual([]);
      const r = await judge(d, answer);
      expect(r.primary_reason, `${d.file} ${r.checks.find((c) => c.result === "fail")?.message}`).toBe(d.expected_reason);
    }
  });
  it("the answers of the first measurement: the new rule stops f11 and changes nothing else", async () => {
    const saved = JSON.parse(readFileSync("benchmark/first-result.json", "utf8")) as { file: string; status: string; primary_reason: string | null; failed: { code: string; message: string }[] }[];
    const differs: unknown[] = [];
    for (const s of saved) {
      const body = JSON.parse(readFileSync(`benchmark/answers/final/90ddba0351f203b7/${s.file.replace(/\.\w+$/, ".json")}`, "utf8")).response;
      const r = await judge(DRAWINGS.find((d) => d.file === s.file)!, Extraction.parse(JSON.parse(readAnswer(body).text!)));
      const failed = r.checks.filter((c) => c.result === "fail").map((c) => c.code).sort();
      if (JSON.stringify(failed) !== JSON.stringify(s.failed.map((c) => c.code).sort()) || r.primary_reason !== s.primary_reason) differs.push([s.file, s.status, s.primary_reason, failed]);
    }
    expect(saved.length).toBe(20);
    expect(differs).toEqual([["f11.pdf", "auto_approved", null, ["missing_field"]]]);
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

describe("asking the AI for the measurement", () => {
  const ok = { outcome: "ok", data: {} as Extraction, response: {}, inputTokens: 1, outputTokens: 1 } as const;
  const bad = { outcome: "bad_json", response: { status: "completed" }, inputTokens: 1, outputTokens: 1 } as const;
  const busy = { outcome: "error", retry: true, status: 503 } as const;
  async function run(plan: Record<string, AiResult[]>, max = 40) {
    const asked: string[] = [], saved: string[] = [];
    const left = structuredClone(plan);
    const r = await askAll(Object.keys(plan), { max, pause: async () => {}, say: () => {}, read: async (i) => { asked.push(i); return left[i]!.shift()!; }, save: (i, a) => { saved.push(`${i} ${a.outcome}`); } });
    return { ...r, asked: asked.join(""), saved };
  }
  it("goes on after a 503 and tries that document again at the end", async () => {
    expect(await run({ a: [busy, ok], b: [ok], c: [ok] })).toEqual({ sent: 4, waiting: [], asked: "abca", saved: ["b ok", "c ok", "a ok"] });
  });
  it("no answer is not a mistake: nothing is saved and the document keeps waiting", async () => {
    const lost = { outcome: "error", retry: true, status: 0 } as const, cut = { ...bad, response: null };
    for (const none of [busy, lost, cut, { outcome: "timeout" } as const]) expect(await run({ a: [none, none], b: [ok] })).toEqual({ sent: 3, waiting: ["a"], asked: "aba", saved: ["b ok"] });
  });
  it("a bad answer is saved and never asked again", async () => {
    expect(await run({ a: [bad], b: [ok] })).toEqual({ sent: 2, waiting: [], asked: "ab", saved: ["a bad_json", "b ok"] });
  });
  it("stops at once at a limit or a refused request, and at the allowed number of requests", async () => {
    expect(await run({ a: [busy], b: [{ outcome: "rate_limited", until: new Date() }], c: [] })).toEqual({ sent: 2, waiting: ["a", "b", "c"], asked: "ab", saved: [] });
    expect(await run({ a: [{ outcome: "error", retry: false, status: 403 }], b: [] })).toMatchObject({ sent: 1, waiting: ["a", "b"] });
    expect(await run({ a: [busy], b: [busy], c: [ok] }, 3)).toMatchObject({ sent: 3, waiting: ["a", "b"], saved: ["c ok"] });
  });
});
