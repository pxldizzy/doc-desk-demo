import Link from "next/link";
import { LoadError } from "@/components/retry";
import { Skeleton } from "@/components/ui/skeleton";
import { getPeriod } from "@/lib/data";
import { queueHref, type Period } from "@/lib/filters";
import { MIN_DECIDED, duration, percent } from "@/lib/format";
import { cn } from "@/lib/utils";

const CELL = "flex min-h-16 items-center justify-between gap-3 border-t border-line py-2.5 md:py-3";

function Card({ label, value, note, href }: { label: string; value: string; note: string; href: string }) {
  return (
    <Link href={href} className={cn(CELL, "tabular-nums hover:text-primary")}>
      <span>{label}<span className="block text-sm text-muted-foreground">{note}</span></span>
      <span data-testid="value" className={cn("shrink-0 font-semibold", value.length > 9 ? "text-base" : "text-[28px] leading-[34px] md:text-3xl")}>{value}</span>
    </Link>
  );
}

export const CardLoading = ({ label }: { label: string }) => (
  <div className={CELL}><span>{label}<Skeleton className="mt-1 h-4 w-32" /></span><Skeleton className="h-8 w-16" /></div>
);
const CardError = ({ label }: { label: string }) => (
  <div className={CELL}><span>{label}</span><LoadError what="it" className="justify-end text-sm" /></div>
);

export async function ProcessedCard({ days }: { days: Period }) {
  const r = await getPeriod(days);
  if (!r.ok) return <CardError label="Processed" />;
  const { processed, previous_processed, has_previous } = r.data;
  return <Card label="Processed" value={String(processed)} note={has_previous ? `${previous_processed} in the previous ${days} days` : "No earlier data"}
    href={queueHref({ tab: "all", days, decided: true })} />;
}

export async function NoTouchCard({ days }: { days: Period }) {
  const r = await getPeriod(days);
  if (!r.ok) return <CardError label="No-touch rate" />;
  const { processed, no_touch } = r.data;
  return <Card label="No-touch rate" value={processed < MIN_DECIDED ? "Not enough data" : percent(no_touch, processed)}
    note={`${no_touch} of ${processed} documents`} href={queueHref({ tab: "auto_approved", days })} />;
}

export async function MedianCard({ days }: { days: Period }) {
  const r = await getPeriod(days);
  if (!r.ok) return <CardError label="Median time" />;
  const { processed, median_seconds } = r.data;
  return <Card label="Median time" value={processed < MIN_DECIDED ? "Not enough data" : duration(median_seconds)}
    note="Received to decided" href={queueHref({ tab: "all", days, decided: true, sort: "time" })} />;
}
