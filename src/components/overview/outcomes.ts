import type { Period } from "@/lib/filters";

export const OUTCOMES = [
  { key: "auto_approved", label: "Auto-approved", color: "var(--outcome-auto)" },
  { key: "reviewed", label: "Reviewed", color: "var(--outcome-reviewed)" },
  { key: "rejected", label: "Rejected", color: "var(--outcome-rejected)" },
  { key: "failed", label: "Failed", color: "var(--outcome-failed)" },
] as const;
export type DayRow = { day: string } & Record<(typeof OUTCOMES)[number]["key"], number>;

export const dayTotal = (row: DayRow) => OUTCOMES.reduce((sum, o) => sum + row[o.key], 0);

/** "16 auto-approved, 2 reviewed": outcomes with no documents are left out. */
export const spell = (counts: Omit<DayRow, "day">) =>
  OUTCOMES.filter((o) => counts[o.key] > 0).map((o) => `${counts[o.key]} ${o.label.toLowerCase()}`).join(", ");

export const MAX_BLOCKS = 6;
/** One block per document stays readable only for short periods and quiet days. */
export const fitsBlocks = (days: Period, rows: DayRow[]) => days !== 90 && rows.every((r) => dayTotal(r) <= MAX_BLOCKS);
