import { z } from "zod";

export const PERIODS = [7, 30, 90] as const;
export type Period = (typeof PERIODS)[number];
export const TABS = ["review", "auto_approved", "approved", "rejected", "failed", "all"] as const;
export type Tab = (typeof TABS)[number];
export const REASONS = [
  "bank_changed", "duplicate", "not_invoice", "sum_mismatch", "possible_duplicate", "missing_field",
  "quote_not_found", "bad_date", "high_amount", "new_supplier", "no_text_layer",
] as const;
export type Reason = (typeof REASONS)[number];
export const PAGE_SIZE = 25;

export type Params = Record<string, string | string[] | undefined>;
const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v);
const pick = <T,>(schema: z.ZodType<T>, value: unknown, fallback: T): T => {
  const r = schema.safeParse(value);
  return r.success ? r.data : fallback;
};
const period = z.coerce.number().pipe(z.literal([...PERIODS]));

export const parsePeriod = (params: Params): Period => pick(period, one(params.days), 30);

export type QueueFilters = {
  tab: Tab; q: string; reason: Reason | null; days: Period | null; day: string | null;
  decided: boolean; sort: "time" | null; page: number;
};

/** Reads filters from the address. Anything unknown is ignored, never an error. */
export function parseQueue(params: Params): QueueFilters {
  const tab = pick(z.enum(TABS), one(params.tab), "review");
  const dated = tab !== "review"; // documents still waiting have no outcome date
  return {
    tab,
    q: (one(params.q) ?? "").trim().slice(0, 100),
    reason: pick(z.enum(REASONS).nullable(), one(params.reason), null),
    days: dated ? pick<Period | null>(period, one(params.days), null) : null,
    day: dated ? pick(z.iso.date().nullable(), one(params.day), null) : null,
    decided: dated && one(params.decided) === "1",
    sort: dated && one(params.sort) === "time" ? "time" : null,
    page: pick(z.coerce.number().int().min(1).max(10000), one(params.page), 1),
  };
}

/** Which documents a CSV file from this tab holds: approved ones only, whoever approved them. */
export const exportStatuses = (tab: Tab) =>
  tab === "all" ? ["approved", "auto_approved"] as const : tab === "approved" ? ["approved"] as const : tab === "auto_approved" ? ["auto_approved"] as const : [] as const;

export function queueHref(f: Partial<QueueFilters>): string {
  const p = new URLSearchParams({ tab: f.tab ?? "review" });
  if (f.q) p.set("q", f.q);
  if (f.reason) p.set("reason", f.reason);
  if (p.get("tab") !== "review") {
    if (f.days) p.set("days", String(f.days));
    if (f.day) p.set("day", f.day);
    if (f.decided) p.set("decided", "1");
    if (f.sort) p.set("sort", f.sort);
  }
  if (f.page && f.page > 1) p.set("page", String(f.page));
  return `/queue?${p}`;
}
