import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { toCsv, type ExportRow, type Format } from "@/lib/csv";
import { normalize, runChecks } from "@/lib/invoice/checks";
import { pdfPages } from "@/lib/pipeline/file";
import { perfectAnswer } from "../../scripts/benchmark-draw";
import { SECOND_DRAWINGS } from "../../scripts/benchmark-second";
import { CHECKED_AS_OF, DRAWINGS, type Drawing } from "../../scripts/benchmark-set";
import { HIGH_AMOUNT_LIMITS, SUPPLIERS, bankHash } from "../../scripts/sample-data";
import { mistakes, scoreTimes, seconds, type Right, type Run, type Saved } from "../../scripts/timing-score";
import { ORDER, TIMED } from "../../scripts/timing-set";

const sha = (b: Buffer | string) => createHash("sha256").update(b).digest("hex");
const text = readFileSync("benchmark/timing-truth.json", "utf8").replace(/\r\n/g, "\n");
const RIGHT = JSON.parse(text) as Right[];
const invoice = (r: Right) => { if (!r.truth.is_invoice) throw new Error(); return r.truth; };

describe("the timed invoices", () => {
  it("and their right answers are the ones that were locked", () => {
    const lock = JSON.parse(readFileSync("benchmark/timing-lock.json", "utf8")) as { truth: string; files: Record<string, string> };
    expect(sha(text)).toBe(lock.truth);
    expect(RIGHT).toEqual(JSON.parse(JSON.stringify(TIMED.map(({ position, file, kind, expected_reason, truth }) => ({ position, file, kind, expected_reason, truth })))));
    expect(Object.keys(lock.files).length).toBe(11);
    for (const [name, hash] of Object.entries(lock.files)) expect(sha(readFileSync(`benchmark/timing/${name}`)), name).toBe(hash);
  });
  it("are 7 clean ones, a scan, a new supplier and a new account, none of them used before", () => {
    expect(RIGHT.slice(1).map((r) => r.kind).sort()).toEqual([...Array(7).fill("clean"), "new bank account", "new supplier", "scan"]);
    const before = [...DRAWINGS, ...SECOND_DRAWINGS].flatMap((d) => (d.truth.is_invoice ? [d.truth.invoice_number, d.truth.total] : []));
    for (const r of RIGHT) for (const v of [invoice(r).invoice_number, invoice(r).total]) expect(before).not.toContain(v);
    expect(new Set(RIGHT.map((r) => invoice(r).total)).size).toBe(11);
    // Every field is printed, and no date can be read in two ways.
    for (const d of TIMED) { expect(d.look.dates).not.toBe("slash"); expect(Object.values(d.truth)).not.toContain(null); }
  });
  it("stop only where they should when the AI reads them right", async () => {
    for (const d of TIMED) {
      const answer = perfectAnswer(d as unknown as Drawing);
      const read = normalize(answer);
      const s = SUPPLIERS.slice(0, 6).find((x) => x.name === read?.supplier_name);
      const pages = d.look.picture ? null : await pdfPages(new Uint8Array(readFileSync(`benchmark/timing/${d.file}`)));
      const r = runChecks(answer, read, { pages, today: CHECKED_AS_OF, limits: HIGH_AMOUNT_LIMITS, hash: (a) => bankHash(a, "k"),
        facts: { supplier: s ? { id: s.id, name: s.name, accounts: [{ hash: bankHash(s.bank, "k"), last4: s.bank.slice(-4) }] } : null, same_file: null, same_number: null, similar: null } });
      expect(r.primary_reason, d.file).toBe({ clean: null, scan: "no_text_layer", "new supplier": "new_supplier", "new bank account": "bank_changed" }[d.kind]);
    }
  });
  it("the page has the same order, the same known suppliers and no right answers", () => {
    const page = readFileSync("benchmark/timing/stopwatch.html", "utf8");
    const json = (id: string) => JSON.parse(new RegExp(`<script id="${id}"[^>]*>([^<]*)`).exec(page)![1]!);
    expect(json("order")).toEqual(ORDER);
    expect(json("suppliers")).toEqual(SUPPLIERS.slice(0, 6).map((s) => [s.name, s.taxId, s.bank]));
    for (const r of RIGHT) for (const v of [invoice(r).invoice_number, String(invoice(r).total)]) expect(page).not.toContain(v);
    expect(page).toContain("default-src 'none'");
    for (const m of ["hand", "doc_desk"]) expect(ORDER.filter(([way]) => way === m).map(([, n]) => n).sort((a, b) => a - b)).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
  });
});

/** What a person types when nothing goes wrong. */
const typed = (r: Right) => {
  const t = invoice(r);
  return { ...Object.fromEntries(Object.entries(t).filter(([k]) => k !== "lines" && k !== "is_invoice").map(([k, v]) => [k, String(v)])), lines_add_up: "yes",
    account: { clean: "known", scan: "known", "new supplier": "new_supplier", "new bank account": "new_account" }[r.kind] } as Record<string, string>;
};
const events = (...e: [Run["events"][number]["to"], number][]) => e.map(([to, s]) => ({ to, at: s * 1000 }));
const saved = (): Saved => ({ version: 1, runs: Object.fromEntries(RIGHT.flatMap((r) => [
  [`hand-${r.position}`, { method: "hand", invoice: r.position, file: r.file, events: events(["work", 0], ["done", 90 + r.position]), values: typed(r), interrupted: false }],
  [`doc_desk-${r.position}`, { method: "doc_desk", invoice: r.position, file: r.file, events: events(["work", 0], ["wait", 6], ["work", 20], ["done", 31]), values: {}, interrupted: false }],
] as [string, Run][])) });
const row = (r: Right, change: Partial<ExportRow> = {}): ExportRow => {
  const { lines, is_invoice, bank_account, ...t } = invoice(r);
  void lines; void is_invoice;
  return { ...t, id: `id-${r.position}`, bank_last4: bank_account!.slice(-4), status: r.kind === "clean" ? "auto_approved" : "approved", failed_checks: [], corrected: [], received_at: "2026-12-29T07:00:00Z", decided_at: "2026-12-29T07:01:00Z", file_name: r.file, ...change };
};
const csv = (format: Format = "ru", rows = RIGHT.map((r) => row(r))) => toCsv(rows, format, "My uploads", "UTC");

describe("comparing times", () => {
  it.each(["ru", "en"] as const)("the real %s file of the Export button and faultless typing give no mistakes", (format) => {
    const rows = scoreTimes(RIGHT, saved(), csv(format));
    expect(rows.length).toBe(20);
    expect(rows.filter((r) => r.mistakes)).toEqual([]);
    expect(rows.filter((r) => r.method === "doc_desk").every((r) => r.seconds === 31 && r.hands_on_seconds === 17)).toBe(true);
    expect(rows.find((r) => r.method === "hand" && r.invoice === 4)).toMatchObject({ seconds: 94, hands_on_seconds: null });
  });
  it("values copied as they are printed count as right", () => {
    for (const d of TIMED) {
      const a = perfectAnswer(d as unknown as Drawing);
      const printed = Object.fromEntries((["supplier", "tax_id", "invoice_number", "issue_date", "due_date", "currency", "subtotal", "tax", "total", "bank_account"] as const).map((f) => [f, a[f].value!]));
      expect(mistakes(d.truth, printed), d.file).toEqual([]);
    }
  });
  it("a wrong digit, a lost value and a wrong answer are named, on both sides", () => {
    const s = saved();
    s.runs["hand-1"]!.values = { ...s.runs["hand-1"]!.values, total: "1", tax_id: "", account: "new_supplier" };
    const rows = scoreTimes(RIGHT, s, csv("ru", RIGHT.map((r) => row(r, r.position === 2 ? { bank_last4: "0000", due_date: null } : {}))));
    const hand = rows.find((r) => r.method === "hand" && r.invoice === 1)!;
    expect(hand.wrong.map((w) => [w.field, w.got])).toEqual([["tax_id", "(nothing)"], ["total", "1"]]);
    expect(hand.notes).toEqual(["wrong answer about the bank account: new_supplier"]);
    expect(rows.find((r) => r.method === "doc_desk" && r.invoice === 2)!.wrong.map((w) => w.field)).toEqual(["due_date", "bank_account"]);
  });
  it("nothing is left out quietly: a missing time, a rejected or a doubled document stops the count", () => {
    const s = saved();
    s.runs["hand-3"]!.events.pop();
    expect(() => scoreTimes(RIGHT, s, csv("ru", RIGHT.slice(0, -1).map((r) => row(r))))).toThrow(/time-03\.jpg hand: no finished time\ntime-10\.pdf: 0 approved documents/);
    expect(() => scoreTimes(RIGHT, saved(), csv("ru", [...RIGHT, RIGHT[5]!].map((r) => row(r))))).toThrow("2 approved documents");
    expect(() => scoreTimes(RIGHT, saved(), "a;b")).toThrow("Export button");
  });
  it("a closed page or a clock that went back is seen", () => {
    const s = saved();
    s.runs["hand-1"]!.reopened = 1;
    expect(scoreTimes(RIGHT, s, csv()).filter((r) => r.interrupted).map((r) => [r.invoice, r.method])).toEqual([[1, "hand"]]);
    expect(() => seconds(events(["work", 50], ["done", 20]))).toThrow("clock");
    expect(seconds(events(["work", 0], ["wait", 5], ["done", 300]))).toEqual({ whole: 300, busy: 5 });
  });
});
