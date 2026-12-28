import type { Reason, Tab } from "./filters";
import type { Database } from "./supabase/types";

export type Status = Database["public"]["Enums"]["doc_status"];
export const MIN_DECIDED = 10; // fewer decisions than this: no percentages or medians

export const REASON_LABEL: Record<Reason, string> = {
  bank_changed: "Bank account changed", duplicate: "Duplicate", not_invoice: "Not an invoice",
  sum_mismatch: "Totals don't add up", possible_duplicate: "Possible duplicate",
  missing_field: "Missing field", quote_not_found: "Quote not found", bad_date: "Date problem",
  high_amount: "High amount", new_supplier: "New supplier", no_text_layer: "Scan or photo",
};
export const TAB_LABEL: Record<Tab, string> = {
  review: "Review", auto_approved: "Auto-approved", approved: "Approved", rejected: "Rejected", failed: "Failed", all: "All",
};
export const STATUS: Record<Status, { label: string; tone: "ok" | "warn" | "bad" | "plain" }> = {
  received: { label: "Waiting for AI", tone: "plain" },
  extracting: { label: "Reading", tone: "plain" },
  needs_review: { label: "Needs review", tone: "warn" },
  auto_approved: { label: "Auto-approved", tone: "ok" },
  approved: { label: "Approved", tone: "ok" },
  rejected: { label: "Rejected", tone: "bad" },
  failed: { label: "Failed", tone: "plain" },
};

export function money(value: number | null, currency: string | null): string {
  if (value === null) return "—";
  const n = value.toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  return `${n} ${currency ?? "(no currency)"}`;
}

/** Two units at most: 45s, 12m, 3h 20m, 2d 4h. */
export function duration(seconds: number | null): string {
  if (seconds === null) return "—";
  const s = Math.max(0, Math.round(seconds));
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h}h ${m % 60}m` : `${h}h`;
  return h % 24 ? `${Math.floor(h / 24)}d ${h % 24}h` : `${Math.floor(h / 24)}d`;
}

/** Calendar dates (2026-12-25) carry no time zone, so none is applied. */
export function day(value: string | null, withYear = true): string {
  if (!value) return "—";
  return new Date(`${value}T00:00:00Z`).toLocaleDateString("en-GB", {
    day: "numeric", month: "short", ...(withYear && { year: "numeric" }), timeZone: "UTC",
  });
}

export function moment(value: string, timeZone: string): string {
  return new Date(value).toLocaleString("en-GB", {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone,
  });
}

export const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
export const percent = (part: number, whole: number) => `${Math.round((part / whole) * 100)}%`;

export const headline = (waiting: number) =>
  waiting === 0 ? "Nothing needs review" : waiting === 1 ? "1 invoice needs your decision" : `${waiting} invoices need your decision`;

/** Last four characters of an account number, or null when there are not enough of them. */
export function last4(account: string | null | undefined): string | null {
  const plain = (account ?? "").replace(/[^0-9a-z]/gi, "").toUpperCase();
  return plain.length < 4 ? null : plain.slice(-4);
}

/** A guest did not upload anything: the copies come from the five prepared samples. */
export const sourceLabel = (source: string, scope: string) => (scope === "guest" ? "Sample invoice" : source === "email" ? "Email" : "Upload");
/** Uploads without a result yet. The sample clock stands still, so sample documents never change. */
export const stillReading = (rows: { scope: string | null; status: Status | null }[]) =>
  rows.some((r) => r.scope !== "sample" && (r.status === "received" || r.status === "extracting"));
