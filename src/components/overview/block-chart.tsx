"use client";

import Link from "next/link";
import { useState } from "react";
import { queueHref } from "@/lib/filters";
import { day as formatDay } from "@/lib/format";
import { DayTooltip } from "./day-tooltip";
import { OUTCOMES, dayTotal, spell, type DayRow } from "./outcomes";

/** One block is one document. The whole column of a day opens that day in the queue. */
export function BlockChart({ rows }: { rows: DayRow[] }) {
  const [open, setOpen] = useState<number | null>(null);
  const row = open === null ? undefined : rows[open];
  const place = open === null ? 0 : (open / Math.max(1, rows.length - 1)) * 100;
  return (
    <div className="flex flex-1 flex-col gap-2.5">
      <div className="relative flex flex-1 flex-col" onPointerLeave={() => setOpen(null)} onKeyDown={(e) => e.key === "Escape" && setOpen(null)}>
        {row && (
          <div aria-hidden data-testid="day-tooltip" className="pointer-events-none absolute bottom-full z-10 mb-1" style={{ left: `${place}%`, transform: `translateX(-${place}%)` }}>
            <DayTooltip row={row} />
          </div>
        )}
        <div className="grid min-h-23 flex-1 gap-0.5 border-b border-[#aab0c6] md:gap-0.75" style={{ gridTemplateColumns: `repeat(${rows.length}, minmax(0, 1fr))` }}>
          {rows.map((r, i) => {
            const column = "flex flex-col-reverse gap-0.5 pt-1 pb-1 md:gap-0.75";
            if (dayTotal(r) === 0) return <span key={r.day} className={column} onPointerEnter={() => setOpen(i)} />;
            return (
              <Link key={r.day} href={queueHref({ tab: "all", day: r.day })} prefetch={false} aria-label={`${formatDay(r.day)}: ${spell(r)}`}
                className={`${column} hover:bg-accent`} onPointerEnter={() => setOpen(i)} onFocus={() => setOpen(i)} onBlur={() => setOpen(null)}>
                {OUTCOMES.flatMap((o) => Array.from({ length: r[o.key] }, (_, n) => (
                  <span key={o.key + n} data-testid="block" data-outcome={o.key} className="h-7 rounded-[3px] md:h-9" style={{ background: o.color }} />
                )))}
              </Link>
            );
          })}
        </div>
      </div>
      <div aria-hidden className="flex justify-between text-sm text-muted-foreground">
        {[0, Math.floor((rows.length - 1) / 2), rows.length - 1].map((i) => <span key={i}>{formatDay(rows[i]!.day, false)}</span>)}
      </div>
    </div>
  );
}
