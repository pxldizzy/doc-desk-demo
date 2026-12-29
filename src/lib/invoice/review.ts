import { parseCurrency, parseDate } from "./dates";
import { amountReadings, cents } from "./numbers";
import { FIELDS, type Extraction, type FieldName } from "./schema";
import type { CheckRow, Invoice } from "./checks";

/** Corrections made by a person: reading what was typed, and mixing it with what the AI had read. */
export type Line = Invoice["lines"][number];
export type RawLine = { description: string; quantity: string; unit_price: string; amount: string };
export type Change = { kind: "field"; field: FieldName; value: string } | { kind: "lines"; lines: RawLine[] } | { kind: "invoice" };
export type Edit = { field: FieldName | "line" | "is_invoice"; line: number | null; old: string | null; new: string | null };
export type AiValues = Partial<Record<FieldName, string | number | null>> & { lines: Line[]; quote_check?: "pass" | "fail" | "skipped" | null };

export const FIELD_LABEL: Record<FieldName, string> = {
  supplier: "Supplier", tax_id: "Tax ID", invoice_number: "Invoice number", issue_date: "Issue date", due_date: "Due date",
  currency: "Currency", subtotal: "Subtotal", tax: "Tax", total: "Total", bank_account: "Bank account",
};
export const REQUIRED = ["supplier", "invoice_number", "issue_date", "currency", "total"] as const satisfies FieldName[];
export const COLUMN = {
  supplier: "supplier_name", tax_id: "supplier_tax_id", invoice_number: "invoice_number", issue_date: "issue_date", due_date: "due_date",
  currency: "currency", subtotal: "subtotal", tax: "tax", total: "total", bank_account: "bank_account",
} as const satisfies Record<FieldName, keyof Invoice>;
export const EMPTY_INVOICE: Invoice = {
  supplier_name: null, supplier_tax_id: null, invoice_number: null, issue_date: null, due_date: null, currency: null,
  subtotal: null, tax: null, total: null, bank_account: null, lines: [], quotes: {},
};
export const missingFields = (i: Invoice | null) => REQUIRED.filter((f) => !i || i[COLUMN[f]] === null);

type Typed<T> = { value: T } | { problem: string };
const MAX = 1_000_000_000;

/** An amount typed by a person. "1,234" can mean two things, so it is asked again instead of guessed. */
export function typedAmount(raw: string, digits = 2): Typed<number | null> {
  if (!raw.trim()) return { value: null };
  const found = [...new Set(amountReadings(raw))];
  if (found.length === 0) return { problem: "Write a number, for example 1807.27" };
  if (found.length > 1) return { problem: `This can mean ${found[0]} or ${found[1]}. Write it without separators, for example ${found[0]}.00` };
  const n = found[0]!;
  if (Math.abs(n) >= MAX) return { problem: "This number is too large" };
  if (Math.abs(n * 10 ** digits - Math.round(n * 10 ** digits)) > 1e-6) return { problem: `Use at most ${digits} digits after the point` };
  return { value: n };
}
export function typedField(field: FieldName, raw: string): Typed<string | number | null> {
  const text = raw.normalize("NFKC").trim().replace(/\s+/g, " ");
  if (!text) return { value: null };
  if (text.length > 200) return { problem: "This is too long" };
  switch (field) {
    case "subtotal": case "tax": case "total": return typedAmount(text);
    case "currency": { const c = parseCurrency(text); return c ? { value: c } : { problem: "Write three letters, for example EUR" }; }
    case "issue_date": case "due_date": {
      const d = parseDate(text);
      return "iso" in d ? { value: d.iso } : { problem: "Write the date as 2026-12-31" };
    }
    default: return { value: text };
  }
}
export function typedLine(raw: RawLine): Typed<Line> {
  const description = raw.description.trim().replace(/\s+/g, " ").slice(0, 500);
  if (!description) return { problem: "Describe the line" };
  const parts = { quantity: typedAmount(raw.quantity, 3), unit_price: typedAmount(raw.unit_price, 4), amount: typedAmount(raw.amount, 2) };
  for (const [name, p] of Object.entries(parts)) {
    if ("problem" in p) return { problem: `${name === "unit_price" ? "Price" : name === "quantity" ? "Quantity" : "Amount"}: ${p.problem}` };
    if (p.value === null) return { problem: "Fill in quantity, price and amount" };
  }
  const n = (p: Typed<number | null>) => (p as { value: number }).value;
  return { value: { description, quantity: n(parts.quantity), unit_price: n(parts.unit_price), amount: n(parts.amount) } };
}

export const lineText = (l: Line) => `${l.description}: ${l.quantity} × ${l.unit_price} = ${l.amount.toFixed(2)}`;
const sameLine = (a: Line, b: Line) => a.description === b.description && a.quantity === b.quantity && a.unit_price === b.unit_price && cents(a.amount) === cents(b.amount);

/** What was changed, field by field and line by line. */
export function difference(before: Invoice, after: Invoice): Edit[] {
  const text = (v: string | number | null) => (v === null ? null : String(v));
  const edits: Edit[] = FIELDS.filter((f) => before[COLUMN[f]] !== after[COLUMN[f]])
    .map((f) => ({ field: f, line: null, old: text(before[COLUMN[f]]), new: text(after[COLUMN[f]]) }));
  // Lines that stayed as they were are set aside first, so removing line 1 is not reported as a change of every line.
  const rest = after.lines.map((l, i) => ({ l, i }));
  const gone = before.lines.map((l, i) => ({ l, i })).filter(({ l }) => {
    const at = rest.findIndex((r) => sameLine(r.l, l));
    if (at >= 0) rest.splice(at, 1);
    return at < 0;
  });
  for (const { l, i } of gone) {
    const at = rest.findIndex((r) => r.i === i);
    const now = at >= 0 && before.lines.length === after.lines.length ? rest.splice(at, 1)[0]!.l : null;
    edits.push({ field: "line", line: i + 1, old: lineText(l), new: now && lineText(now) });
  }
  for (const { l, i } of rest) edits.push({ field: "line", line: i + 1, old: null, new: lineText(l) });
  return edits;
}

/** Which current values are the person's own: they are not compared with quotes any more. */
export function corrected(current: Invoice, ai: AiValues | null) {
  const fields = new Set<FieldName>(ai ? FIELDS.filter((f) => (ai[f] ?? null) !== current[COLUMN[f]]) : []);
  const free = ai ? [...ai.lines] : [];
  /** For each current line, the place of the same line in the AI answer, or null. */
  const lines = current.lines.map((l, i) => {
    if (!ai) return i;
    const at = free.findIndex((a) => a && sameLine(a, l));
    if (at < 0) return null;
    free[at] = undefined as unknown as Line;
    return at;
  });
  return { fields, lines };
}

/** The document as the checks see it: printed values where the AI was right, typed values where a person corrected it. */
export function mixed(current: Invoice, ai: Extraction | null, own: ReturnType<typeof corrected>): Extraction {
  const text = (v: string | number | null) => (v === null ? null : String(v));
  const field = (f: FieldName) => (ai && !own.fields.has(f) ? ai[f] : { value: text(current[COLUMN[f]]), quote: null, page: null });
  return {
    is_invoice: true, document_kind: "invoice",
    ...(Object.fromEntries(FIELDS.map((f) => [f, field(f)])) as Record<FieldName, Extraction["total"]>),
    lines: current.lines.map((l, i) => {
      const from = own.lines[i];
      return (from !== null && from !== undefined && ai?.lines[from]) || {
        description: l.description, quantity: String(l.quantity), unit_price: String(l.unit_price), amount: l.amount.toFixed(2), quote: "", page: 1,
      };
    }),
  };
}

/** Which fields a failed check is about: they are shown first. */
export function fieldsToLookAt(checks: Pick<CheckRow, "code" | "result" | "message">[], invoice: Invoice): Set<FieldName | "lines"> {
  const out = new Set<FieldName | "lines">();
  const add = (...f: (FieldName | "lines")[]) => f.forEach((x) => out.add(x));
  for (const c of checks.filter((x) => x.result === "fail")) {
    switch (c.code) {
      case "sum_mismatch": add("subtotal", "tax", "total", "lines"); break;
      case "missing_field": add(...missingFields(invoice)); if (c.message?.includes("Bank account was not found")) add("bank_account"); break;
      case "bank_changed": add("bank_account"); break;
      case "duplicate": case "possible_duplicate": add("invoice_number"); break;
      case "new_supplier": add("supplier", "tax_id"); break;
      case "high_amount": add("total", "currency"); break;
      case "bad_date": add((c.message ?? "").startsWith(FIELD_LABEL.due_date) ? "due_date" : "issue_date"); break;
      case "quote_not_found": {
        const names = (c.message ?? "").split(":")[0]!.split(/, | and /);
        add(...FIELDS.filter((f) => names.includes(FIELD_LABEL[f])));
        if (names.some((n) => /^Line \d+$/.test(n))) add("lines");
        break;
      }
      // Nothing on a picture can be compared by code, so a person looks at every value.
      case "no_text_layer": add(...FIELDS, "lines"); break;
      case "not_invoice": break;
    }
  }
  return out;
}
