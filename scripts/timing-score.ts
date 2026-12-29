// Compares what was typed by hand and what came out of Doc Desk with the right answers, by the same rules.
import { parseCurrency, parseDate } from "../src/lib/invoice/dates.ts";
import { amountReadings, cents } from "../src/lib/invoice/numbers.ts";
import type { Truth } from "../src/lib/benchmark/score.ts";
import type { TimeKind } from "./timing-set.ts";

export const FIELDS = ["supplier", "tax_id", "invoice_number", "issue_date", "due_date", "currency", "subtotal", "tax", "total", "bank_account"] as const;
type Field = (typeof FIELDS)[number];
export type Right = { position: number; file: string; kind: TimeKind; truth: Truth };
export type Run = { method: "hand" | "doc_desk"; invoice: number; file: string; events: { to: "work" | "wait" | "done"; at: number }[]; values: Record<string, string>; interrupted: boolean; reopened?: number };
export type Saved = { version: 1; runs: Record<string, Run> };
export type Wrong = { field: Field; right: string; got: string };
export type TimeRow = { invoice: number; kind: TimeKind; method: Run["method"]; seconds: number; hands_on_seconds: number | null; mistakes: number; interrupted: boolean; wrong: Wrong[]; notes: string[] };

const plain = (v: string) => v.normalize("NFKC").toLowerCase().replace(/\s/g, "");
/** Doc Desk exports only the last four characters of an account, so both ways are compared by them. */
function same(field: Field, right: string | number, got: string): boolean {
  if (!got.trim()) return false;
  if (typeof right === "number") return amountReadings(got).some((n) => cents(n) === cents(right));
  if (field === "issue_date" || field === "due_date") { const d = parseDate(got); return "iso" in d && d.iso === right; }
  if (field === "currency") return parseCurrency(got) === right;
  if (field === "bank_account") return plain(got).slice(-4) === plain(right).slice(-4);
  return plain(got) === plain(right);
}
export function mistakes(truth: Truth, got: Record<string, string | undefined>): Wrong[] {
  if (!truth.is_invoice) throw new Error("Only invoices are timed");
  return FIELDS.flatMap((field) => {
    const right = truth[field];
    const value = got[field] ?? "";
    if (right === null ? !value.trim() : same(field, right, value)) return [];
    return [{ field, right: String(right ?? "(nothing)"), got: value.trim() || "(nothing)" }];
  });
}

/** Reads the file of the Export button in both of its forms: a semicolon or a comma between the columns. */
export function readCsv(text: string): Record<string, string>[] {
  const source = text.replace(/^\uFEFF/, "");
  const separator = /^"[^"]*"([;,])/.exec(source)?.[1];
  if (!separator) throw new Error("This is not a file from the Export button");
  const rows: string[][] = [[]];
  let cell = "", quoted = false;
  for (let i = 0; i < source.length; i++) {
    const c = source[i]!;
    if (quoted) { if (c !== '"') cell += c; else if (source[i + 1] === '"') { cell += c; i++; } else quoted = false; }
    else if (c === '"') quoted = true;
    else if (c === separator || c === "\n") { rows.at(-1)!.push(cell); cell = ""; if (c === "\n") rows.push([]); }
    else if (c !== "\r") cell += c;
  }
  if (cell || rows.at(-1)!.length) rows.at(-1)!.push(cell); else rows.pop();
  const [header, ...body] = rows;
  return body.map((r) => Object.fromEntries(header!.map((h, i) => [h, (r[i] ?? "").trim()])));
}
const COLUMN: Record<Field, string> = { supplier: "Supplier", tax_id: "Tax ID", invoice_number: "Invoice number", issue_date: "Issue date", due_date: "Due date", currency: "Currency", subtotal: "Subtotal", tax: "Tax", total: "Total", bank_account: "Bank account (last 4)" };

/** The whole time, and the part of it in which the person was busy. */
export function seconds(events: Run["events"]) {
  const right = events[0]?.to === "work" && events.at(-1)?.to === "done" && events.every((e, i) => i === 0 || (e.at >= events[i - 1]!.at && events[i - 1]!.to !== "done"));
  if (!right) throw new Error("The clock of an invoice was not stopped, or the clock of the computer was changed");
  const busy = events.reduce((sum, e, i) => sum + (e.to === "work" ? events[i + 1]!.at - e.at : 0), 0);
  const whole = Math.max(1, Math.round((events.at(-1)!.at - events[0]!.at) / 1000));
  return { whole, busy: Math.min(whole, Math.max(1, Math.round(busy / 1000))) };
}

/** Twenty rows, or an error that says what is missing. Nothing is left out quietly. */
export function scoreTimes(right: Right[], saved: Saved, csv: string): TimeRow[] {
  const table = readCsv(csv).filter((r) => r["Data group"] === "My uploads");
  const missing: string[] = [];
  const rows = right.filter((r) => r.position > 0).flatMap((r) => (["hand", "doc_desk"] as const).flatMap((method): TimeRow[] => {
    const run = saved.runs[`${method}-${r.position}`];
    if (!run || run.file !== r.file || run.events.at(-1)?.to !== "done") { missing.push(`${r.file} ${method}: no finished time`); return []; }
    const exported = table.filter((x) => x["File name"] === r.file);
    if (method === "doc_desk" && exported.length !== 1) { missing.push(`${r.file}: ${exported.length} approved documents in the CSV instead of 1`); return []; }
    const got = method === "hand" ? run.values : Object.fromEntries(FIELDS.map((f) => [f, exported[0]![COLUMN[f]]]));
    const wrong = mistakes(r.truth, got);
    const { whole, busy } = seconds(run.events);
    const notes: string[] = [];
    if (run.reopened) notes.push(`the page was closed ${run.reopened} time(s) while the clock ran`);
    if (method === "hand") {
      const account = { "new supplier": "new_supplier", "new bank account": "new_account", clean: "known", scan: "known" }[r.kind];
      if (run.values.lines_add_up !== "yes") notes.push("wrong answer about the sum of the lines");
      if (run.values.account !== account) notes.push(`wrong answer about the bank account: ${run.values.account || "none"}`);
    } else notes.push(`${exported[0]!.Status}${exported[0]!["Failed checks"] ? `, stopped by: ${exported[0]!["Failed checks"]}` : ""}`);
    return [{ invoice: r.position, kind: r.kind, method, seconds: whole, hands_on_seconds: method === "hand" ? null : busy, mistakes: wrong.length, interrupted: Boolean(run.interrupted || run.reopened), wrong, notes }];
  }));
  if (missing.length) throw new Error(`The measurement is not complete:\n${missing.join("\n")}`);
  return rows;
}
