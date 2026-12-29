import type { Reason } from "@/lib/filters";
import { REASONS } from "@/lib/filters";
import { day, last4, money } from "@/lib/format";
import { parseCurrency, parseDate } from "./dates";
import { amountReadings, cents, parseAmount, showsAmount } from "./numbers";
import { hasTextLayer, quoteInText, valueInQuote } from "./quotes";
import { FIELD_LABEL as LABEL, missingFields, type corrected } from "./review";
import { FIELDS, type Extraction, type FieldName } from "./schema";

export type Invoice = {
  supplier_name: string | null; supplier_tax_id: string | null; invoice_number: string | null;
  issue_date: string | null; due_date: string | null; currency: string | null;
  subtotal: number | null; tax: number | null; total: number | null; bank_account: string | null;
  lines: { description: string; quantity: number; unit_price: number; amount: number }[];
  quotes: Partial<Record<FieldName, { quote: string; page: number | null }>>;
};
export type Facts = {
  supplier: { id: string; name: string; accounts: { hash: string; last4: string | null }[] } | null;
  same_file: string | null; same_number: string | null; similar: { id: string; number: string | null } | null;
};
export type Context = {
  pages: string[] | null | "as before"; // text of the PDF page by page, null for a picture; "as before" when every quote was already found
  own?: ReturnType<typeof corrected>; // values typed by a person, which have no quote
  facts: Facts; today: string; limits: Record<string, number>; hash: (account: string) => string;
};
export type CheckRow = { code: Reason; result: "pass" | "fail" | "skipped"; message: string | null; related_id: string | null };

const trimmed = (v: string | null) => v?.trim().replace(/\s+/g, " ") || null;
const list = (words: string[]) => (words.length < 2 ? words.join("") : `${words.slice(0, -1).join(", ")} and ${words.at(-1)}`);

/** Brings printed amounts and dates to one form. The AI never does this. */
export function normalize(x: Extraction): Invoice | null {
  if (!x.is_invoice) return null;
  const date = (raw: string | null) => { const d = raw ? parseDate(raw) : null; return d && "iso" in d ? d.iso : null; };
  return {
    supplier_name: trimmed(x.supplier.value), supplier_tax_id: trimmed(x.tax_id.value), invoice_number: trimmed(x.invoice_number.value),
    issue_date: date(x.issue_date.value), due_date: date(x.due_date.value), currency: parseCurrency(x.currency.value),
    subtotal: parseAmount(x.subtotal.value), tax: parseAmount(x.tax.value), total: parseAmount(x.total.value),
    bank_account: trimmed(x.bank_account.value),
    lines: x.lines.map((l) => {
      const amount = parseAmount(l.amount) ?? 0;
      // "1.500" can be 1500 or 1.5: the reading that gives the printed amount is the right one.
      const pairs = amountReadings(l.quantity).flatMap((quantity) => amountReadings(l.unit_price).map((unit_price) => ({ quantity, unit_price })));
      const best = pairs.find((p) => Math.abs(cents(p.quantity * p.unit_price) - cents(amount)) <= 1) ?? pairs[0] ?? { quantity: 0, unit_price: 0 };
      return { description: trimmed(l.description) ?? "(no description)", ...best, amount };
    }),
    quotes: Object.fromEntries(FIELDS.filter((f) => x[f].quote).map((f) => [f, { quote: x[f].quote!, page: x[f].page }])),
  };
}

/** Null when every value can be found in the document, otherwise what is wrong. */
function quoteProblem(x: Extraction, invoice: Invoice, pages: string[], own: Context["own"]): string | null {
  const text = pages.join("\n");
  const missing: string[] = [];
  const different: string[] = [];
  for (const f of FIELDS) {
    const { value, quote } = x[f];
    if (!trimmed(value) || own?.fields.has(f)) continue;
    if (!trimmed(quote) || !quoteInText(quote!, text)) { missing.push(LABEL[f]); continue; }
    const amount = f === "subtotal" || f === "tax" || f === "total" ? invoice[f] : null;
    if (amount !== null ? !showsAmount(quote!, amount) : !valueInQuote(value!, quote!)) different.push(LABEL[f]);
  }
  x.lines.forEach((l, i) => {
    if (own?.lines[i] === null) return;
    if (!quoteInText(l.quote, text)) { missing.push(`Line ${i + 1}`); return; }
    const n = invoice.lines[i]!;
    const shown = [n.quantity, n.unit_price, n.amount].every((v) => showsAmount(l.quote, v, { loose: true }));
    if (!shown || !valueInQuote(l.description, l.quote)) different.push(`Line ${i + 1}`);
  });
  if (missing.length) return `${list(missing)}: this text is not in the document`;
  if (different.length) return `${list(different)}: the value differs from the text of the document`;
  return null;
}

function sumProblem(x: Extraction, i: Invoice): string | null {
  const m = (n: number) => money(n, i.currency);
  if (i.total === null) return "The amounts cannot be checked without a total";
  if (i.lines.length === 0) return "The amounts cannot be checked: no invoice lines were found";
  const unread = x.lines.findIndex((l) => amountReadings(l.amount).length === 0 || amountReadings(l.quantity).length === 0 || amountReadings(l.unit_price).length === 0);
  if (unread >= 0) return `The numbers in line ${unread + 1} could not be read`;
  for (const f of ["subtotal", "tax"] as const) if (trimmed(x[f].value) && i[f] === null) return `${LABEL[f]} could not be read`;
  const lines = i.lines.reduce((n, l) => n + cents(l.amount), 0);
  const tax = cents(i.tax ?? 0);
  const subtotal = i.subtotal === null ? cents(i.total) - tax : cents(i.subtotal);
  if (Math.abs(lines - subtotal) > 1) return `Lines add up to ${m(lines / 100)}, but the invoice says ${m(subtotal / 100)}`;
  if (Math.abs(subtotal + tax - cents(i.total)) > 1) return `Subtotal and tax add up to ${m((subtotal + tax) / 100)}, but the total says ${m(i.total)}`;
  return null;
}

function dateProblem(x: Extraction, today: string): string | null {
  for (const f of ["issue_date", "due_date"] as const) {
    const raw = trimmed(x[f].value);
    if (!raw) continue;
    const d = parseDate(raw);
    if ("problem" in d) return d.problem === "ambiguous" ? `${LABEL[f]} ${raw} can be read in two ways: day first or month first` : `${LABEL[f]} “${raw}” could not be read`;
    if (f === "due_date") continue;
    if (d.iso > today) return `Invoice date ${day(d.iso)} is in the future`;
    const yearAgo = `${Number(today.slice(0, 4)) - 1}${today.slice(4)}`;
    if (d.iso < yearAgo) return `Invoice date ${day(d.iso)} is more than a year old`;
  }
  return null;
}

const BANK_NOT_FOUND = "Bank account was not found";

/** All eleven checks. The AI has no say here: it only gave the printed values. */
export function runChecks(x: Extraction, invoice: Invoice | null, c: Context) {
  const rows = new Map<Reason, CheckRow>();
  const set = (code: Reason, problem: string | null | "skip", related: string | null = null) =>
    rows.set(code, { code, result: problem === "skip" ? "skipped" : problem ? "fail" : "pass", message: problem === "skip" ? null : problem, related_id: problem && problem !== "skip" ? related : null });

  const kind = x.document_kind.trim().toLowerCase();
  const { supplier, same_file, same_number, similar } = c.facts;
  const known = c.pages === "as before";
  const text = c.pages === "as before" || hasTextLayer(c.pages);
  const duplicate = same_file ? "The same file was already received" : null;
  if (!invoice) {
    REASONS.forEach((code) => set(code, "skip"));
    set("duplicate", duplicate, same_file);
    set("not_invoice", kind && kind !== "invoice" ? `This looks like ${/^[aeiou]/.test(kind) ? "an" : "a"} ${kind}, not an invoice` : "This does not look like an invoice");
  } else {
    set("not_invoice", null);
    const bank = invoice.bank_account;
    const ending = bank && (last4(bank) ?? bank);
    const used = supplier?.accounts.map((a) => a.last4 ?? "a short number") ?? [];
    set("bank_changed", !supplier || !bank ? "skip" : supplier.accounts.some((a) => a.hash === c.hash(bank)) ? null
      : used.length ? `Bank account ends in ${ending}, but earlier invoices from ${supplier.name} used ${list(used)}`
      : `Bank account ends in ${ending}, and no account of ${supplier.name} was confirmed before`);
    set("duplicate", duplicate ?? (same_number ? `Invoice ${invoice.invoice_number} from this supplier was already received` : null), same_file ?? same_number);
    set("possible_duplicate", similar ? `Same supplier, date and total as ${similar.number ?? "an earlier invoice"}, but a different number` : null, similar?.id);
    set("sum_mismatch", sumProblem(x, invoice));
    // A printed date that cannot be read is a date problem, not a missing one.
    const missing = missingFields(invoice).filter((f) => f !== "issue_date" || !trimmed(x.issue_date.value)).map((f) => LABEL[f]);
    // Without this an account the AI did not notice would skip the comparison above, and a changed one would pass.
    const lost = !bank && supplier?.accounts.length ? `${BANK_NOT_FOUND}, but earlier invoices from ${supplier.name} had one` : null;
    set("missing_field", [missing.length ? `${list(missing)} ${missing.length > 1 ? "are" : "is"} missing` : null, lost].filter(Boolean).join(". ") || null);
    set("quote_not_found", known ? null : text ? quoteProblem(x, invoice, c.pages as string[], c.own) : "skip");
    set("no_text_layer", text ? null : "This is a scan or a photo, so quotes cannot be compared with the text");
    set("bad_date", dateProblem(x, c.today));
    const limit = invoice.currency ? c.limits[invoice.currency] : undefined;
    set("high_amount", invoice.total === null || !invoice.currency ? "skip"
      : limit === undefined ? `No limit is set for ${invoice.currency}, so a person has to look`
      : invoice.total > limit ? `Total ${money(invoice.total, invoice.currency)} is above the limit of ${money(limit, invoice.currency)}` : null);
    set("new_supplier", supplier ? null : invoice.supplier_name ? `First invoice from ${invoice.supplier_name}` : "The supplier is not known");
  }
  const checks = REASONS.map((code) => rows.get(code)!);
  return { checks, primary_reason: checks.find((r) => r.result === "fail")?.code ?? null };
}
