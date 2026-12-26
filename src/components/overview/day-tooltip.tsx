import { day as formatDay } from "@/lib/format";
import { OUTCOMES, type DayRow } from "./outcomes";

export function DayTooltip({ row }: { row: DayRow }) {
  return (
    <div className="w-44 rounded-lg border border-line bg-background px-3 py-2 text-sm shadow-md">
      <p className="mb-1 font-semibold">{formatDay(row.day)}</p>
      {OUTCOMES.map((o) => (
        <p key={o.key} className="flex items-center gap-2">
          <span className="size-2.5 rounded-[3px]" style={{ background: o.color }} />{o.label}<span className="ml-auto pl-3 tabular-nums">{row[o.key]}</span>
        </p>
      ))}
    </div>
  );
}
