import type { Reason } from "./filters";
import { REASON_LABEL, STATUS, type Status } from "./format";
import { FIELD_LABEL } from "./invoice/review";
import type { FieldName } from "./invoice/schema";

/** Excel splits columns and reads decimals by the regional settings of Windows, so there is a file for each. */
export const FORMATS = { ru: { separator: ";", point: "," }, en: { separator: ",", point: "." } } as const;
export type Format = keyof typeof FORMATS;
export type ExportRow = {
  id: string; supplier: string | null; tax_id: string | null; invoice_number: string | null; issue_date: string | null; due_date: string | null; currency: string | null;
  subtotal: number | null; tax: number | null; total: number | null; bank_last4: string | null; status: Status; failed_checks: Reason[]; corrected: string[];
  received_at: string; decided_at: string | null; file_name: string;
};
export const HEADER = ["Supplier", "Tax ID", "Invoice number", "Issue date", "Due date", "Currency", "Subtotal", "Tax", "Total", "Bank account (last 4)", "Status",
  "Failed checks", "Corrected fields", "Received", "Decided", "File name", "Data group", "Document ID"];

const quoted = (s: string) => `"${s.replaceAll('"', '""')}"`;
/**
 * Text from an invoice must stay text. A tab inside the quotes stops Excel from running it as a formula
 * (OWASP, CSV Injection) and from turning 00123 into 123 or 1-2 into a date.
 */
export function textCell(value: string | null): string {
  const text = (value ?? "").replace(/[\t\r\n\v\f\u0085\u2028\u2029]+/g, " ").trim();
  const formula = /^[\p{Cf}\p{Zs}'"]*[=+\-@＝＋－＠−]/u.test(text);
  const looksLikeNumber = /^[\d.,:/\s-]+(e[\d+-]+)?$/i.test(text) && text !== "";
  const looksLikeDate = /^(?:\d{1,2}[ -])?(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec|янв|фев|мар|апр|май|мая|июн|июл|авг|сен|окт|ноя|дек)\p{L}*[ .-]*\d*/iu.test(text) && /\d/.test(text);
  return quoted(formula || looksLikeNumber || looksLikeDate ? `\t${text}` : text);
}

export function toCsv(rows: ExportRow[], format: Format, group: string, timeZone: string): string {
  const { separator, point } = FORMATS[format];
  const amount = (n: number | null) => (n === null ? "" : n.toFixed(2).replace(".", point));
  const time = (t: string | null) => (t ? new Date(t).toLocaleString("sv-SE", { timeZone, dateStyle: "short", timeStyle: "short" }) : "");
  const field = (f: string) => (f === "line" ? "Lines" : f === "is_invoice" ? "Marked as an invoice" : FIELD_LABEL[f as FieldName] ?? f);
  const lines = rows.map((r) => [
    textCell(r.supplier), textCell(r.tax_id), textCell(r.invoice_number), r.issue_date ?? "", r.due_date ?? "", textCell(r.currency),
    amount(r.subtotal), amount(r.tax), amount(r.total), textCell(r.bank_last4), quoted(STATUS[r.status].label),
    textCell(r.failed_checks.map((c) => REASON_LABEL[c]).join(", ")), textCell(r.corrected.map(field).join(", ")),
    time(r.received_at), time(r.decided_at), textCell(r.file_name), quoted(group), quoted(r.id),
  ].join(separator));
  // The first character tells Excel that the file is UTF-8.
  return `\uFEFF${[HEADER.map(quoted).join(separator), ...lines].join("\r\n")}\r\n`;
}
