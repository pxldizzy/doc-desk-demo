import Link from "next/link";
import { LoadError } from "@/components/retry";
import { Skeleton } from "@/components/ui/skeleton";
import { getAnyDocument, getPerDay } from "@/lib/data";
import { queueHref, type Period } from "@/lib/filters";
import { day as formatDay } from "@/lib/format";
import { BlockChart } from "./block-chart";
import { OUTCOMES, dayTotal, fitsBlocks, spell } from "./outcomes";
import { PerDayChart } from "./per-day-chart";

export const PerDayLoading = () => <Skeleton className="min-h-48 w-full flex-1" />;

export async function PerDay({ days }: { days: Period }) {
  const r = await getPerDay(days);
  if (!r.ok) return <LoadError what="the chart" />;
  const active = r.data.filter((d) => dayTotal(d) > 0);
  if (active.length === 0) {
    const any = await getAnyDocument();
    const waiting = any.ok && any.data.length > 0;
    return (
      <p className="text-muted-foreground">
        {waiting ? "No decisions in this period yet." : "No documents in this period."} {days !== 90 && <Link href="/overview?days=90" className="inline-flex min-h-11 items-center text-primary underline underline-offset-2">Show 90 days</Link>}
      </p>
    );
  }
  const sum = (key: (typeof OUTCOMES)[number]["key"]) => r.data.reduce((n, d) => n + d[key], 0);
  const totals = { auto_approved: sum("auto_approved"), reviewed: sum("reviewed"), rejected: sum("rejected"), failed: sum("failed") };
  return (
    <>
      <div role="group" aria-label={`Last ${days} days: ${spell(totals)}`} data-testid="per-day-chart" className="flex flex-1 flex-col">
        {fitsBlocks(days, r.data) ? <BlockChart rows={r.data} /> : <PerDayChart rows={r.data} />}
      </div>
      <ul className="mt-2.5 grid grid-cols-2 gap-x-3 gap-y-1 text-sm tabular-nums md:flex md:flex-wrap md:gap-x-4.5">
        {OUTCOMES.map((o) => <li key={o.key} className="flex items-center gap-1.75"><span aria-hidden className="size-2.5 rounded-[3px]" style={{ background: o.color }} />{o.label} {totals[o.key]}</li>)}
      </ul>
      <details className="mt-1 text-sm">
        <summary className="w-fit cursor-pointer py-3 text-muted-foreground hover:text-foreground md:py-2">Show as table</summary>
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-right tabular-nums">
            <thead className="sticky top-0 bg-background text-muted-foreground">
              <tr><th scope="col" className="py-1 text-left font-medium">Day</th>{OUTCOMES.map((o) => <th key={o.key} scope="col" className="pl-2 font-medium">{o.label}</th>)}</tr>
            </thead>
            <tbody>
              {active.toReversed().map((d) => (
                <tr key={d.day} className="border-t">
                  <th scope="row" className="text-left font-normal whitespace-nowrap"><Link className="inline-flex min-h-9 items-center text-primary underline underline-offset-2" href={queueHref({ tab: "all", day: d.day })}>{formatDay(d.day, false)}</Link></th>
                  {OUTCOMES.map((o) => <td key={o.key}>{d[o.key]}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </>
  );
}
