import Link from "next/link";
import { LoadError } from "@/components/retry";
import { Skeleton } from "@/components/ui/skeleton";
import { getPerDay } from "@/lib/data";
import { queueHref, type Period } from "@/lib/filters";
import { day as formatDay } from "@/lib/format";
import { OUTCOMES } from "./outcomes";
import { PerDayChart } from "./per-day-chart";

export const PerDayLoading = () => <Skeleton className="h-62 w-full" />;

export async function PerDay({ days }: { days: Period }) {
  const r = await getPerDay(days);
  if (!r.ok) return <LoadError what="the chart" />;
  const active = r.data.filter((d) => OUTCOMES.some((o) => d[o.key] > 0));
  if (active.length === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        No documents in this period. {days !== 90 && <Link href="/overview?days=90" className="text-primary underline underline-offset-2">Show 90 days</Link>}
      </p>
    );
  }
  return (
    <>
      <PerDayChart rows={r.data} />
      <details className="mt-2 text-sm">
        <summary className="w-fit cursor-pointer py-1.5 text-muted-foreground">Show as table</summary>
        <div className="max-h-72 overflow-auto">
          <table className="w-full text-right tabular-nums">
            <thead className="sticky top-0 bg-background text-xs text-muted-foreground">
              <tr><th scope="col" className="py-1 text-left font-medium">Day</th>{OUTCOMES.map((o) => <th key={o.key} scope="col" className="pl-2 font-medium">{o.label}</th>)}</tr>
            </thead>
            <tbody>
              {active.toReversed().map((d) => (
                <tr key={d.day} className="border-t">
                  <th scope="row" className="py-1.5 text-left font-normal whitespace-nowrap"><Link className="text-primary underline underline-offset-2" href={queueHref({ tab: "all", day: d.day })}>{formatDay(d.day, false)}</Link></th>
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
