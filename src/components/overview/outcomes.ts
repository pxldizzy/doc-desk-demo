export const OUTCOMES = [
  { key: "auto_approved", label: "Auto-approved", color: "var(--outcome-auto)" },
  { key: "reviewed", label: "Reviewed", color: "var(--outcome-reviewed)" },
  { key: "rejected", label: "Rejected", color: "var(--outcome-rejected)" },
  { key: "failed", label: "Failed", color: "var(--outcome-failed)" },
] as const;
export type DayRow = { day: string } & Record<(typeof OUTCOMES)[number]["key"], number>;
