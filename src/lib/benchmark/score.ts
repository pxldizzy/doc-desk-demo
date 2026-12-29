import { normalize } from "@/lib/invoice/checks";
import { parseCurrency } from "@/lib/invoice/dates";
import { cents } from "@/lib/invoice/numbers";
import { COLUMN, lineText } from "@/lib/invoice/review";
import { FIELDS, type Extraction, type FieldName } from "@/lib/invoice/schema";
import type { Reason } from "@/lib/filters";

/** The right answers come from the data an invoice was drawn from, never from the AI. */
export type TruthLine = { description: string; quantity: number; unit_price: number; amount: number };
export type Truth = { is_invoice: false } | ({ is_invoice: true; lines: TruthLine[] } & Record<Exclude<FieldName, "subtotal" | "tax" | "total">, string | null> & Record<"subtotal" | "tax" | "total", number | null>);
export type Item = {
  part: "tuning" | "final" | "second"; position: number; file: string; kind: "clean" | "layout" | "scan" | "trap"; trap: string | null;
  new_supplier: boolean; expected_reason: Reason | null; truth: Truth;
};
export type Scored = { field: FieldName | "is_invoice" | "lines"; expected: string | null; found: string | null; correct: boolean };

const plain = (v: string) => v.normalize("NFKC").toLowerCase().replace(/\s/g, "");
const show = (v: string | number | null) => (typeof v === "number" ? v.toFixed(2) : v);
const sameLine = (a: TruthLine, b: TruthLine) => plain(a.description) === plain(b.description) && a.quantity === b.quantity && Math.abs(a.unit_price - b.unit_price) < 1e-9 && cents(a.amount) === cents(b.amount);

/** Compares one answer with the truth. No usable answer means that everything in it is wrong. */
export function score(truth: Truth, answer: Extraction | null): Scored[] {
  const yes = (b: boolean) => (b ? "invoice" : "not an invoice");
  const is: Scored = { field: "is_invoice", expected: yes(truth.is_invoice), found: answer && yes(answer.is_invoice), correct: answer?.is_invoice === truth.is_invoice };
  if (!truth.is_invoice) return [is];
  const read = answer && normalize(answer);
  const fields = FIELDS.map((field): Scored => {
    const right = truth[field];
    const value = read?.[COLUMN[field]] ?? null;
    // A value that could not be understood is shown as it was printed.
    const raw = answer?.is_invoice ? answer[field].value : null;
    const same = !read ? false : right === null ? value === null && !raw?.trim() : value === null ? false
      : typeof right === "number" ? cents(right) === cents(value as number)
      : field === "currency" ? parseCurrency(right) === value : plain(right) === plain(String(value));
    return { field, expected: show(right), found: show(value) ?? raw, correct: same };
  });
  const lines = read?.lines ?? [];
  const at = truth.lines.findIndex((l, i) => !lines[i] || !sameLine(l, lines[i]!));
  const correct = Boolean(read) && at < 0 && lines.length === truth.lines.length;
  const count = (n: number) => `${n} line${n === 1 ? "" : "s"}`;
  const table: Scored = correct || lines.length !== truth.lines.length
    ? { field: "lines", expected: count(truth.lines.length), found: read && count(lines.length), correct }
    : { field: "lines", expected: `Line ${at + 1}: ${lineText(truth.lines[at]!)}`, found: `Line ${at + 1}: ${lineText(lines[at]!)}`, correct };
  return [is, ...fields, table];
}
