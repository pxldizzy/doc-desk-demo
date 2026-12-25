import Link from "next/link";
import { LoadError } from "@/components/retry";
import { Skeleton } from "@/components/ui/skeleton";
import { getPeriod, getWaiting } from "@/lib/data";
import { queueHref, type Period } from "@/lib/filters";
import { MIN_DECIDED, duration, percent } from "@/lib/format";

const CELL = "block min-h-27 min-w-0 bg-background p-3 sm:p-4";

function Card({ label, value, note, href }: { label: string; value: string; note: string; href: string }) {
  const long = value.length > 9;
  return (
    <Link href={href} className={`${CELL} hover:bg-accent focus-visible:relative`}>
      <span className="block text-sm text-muted-foreground">{label}</span>
      <span className={`mt-1 flex h-8 items-center font-semibold tabular-nums ${long ? "text-base" : "text-2xl"}`}>{value}</span>
      <span className="mt-0.5 block text-xs text-muted-foreground tabular-nums">{note}</span>
    </Link>
  );
}

export const CardLoading = ({ label }: { label: string }) => (
  <div className={CELL}><span className="block text-sm text-muted-foreground">{label}</span><Skeleton className="mt-2 h-6 w-20" /><Skeleton className="mt-2.5 h-3 w-24" /></div>
);
const CardError = ({ label }: { label: string }) => (
  <div className={CELL}><span className="mb-1 block text-sm text-muted-foreground">{label}</span><LoadError what="this number" className="text-xs" /></div>
);

export async function WaitingCard() {
  const r = await getWaiting();
  if (!r.ok) return <CardError label="Waiting now" />;
  return <Card label="Waiting now" value={String(r.data.waiting)} href={queueHref({ tab: "review" })}
    note={r.data.waiting ? `Oldest: ${duration(r.data.oldest_age_seconds)}` : "All caught up"} />;
}

export async function ProcessedCard({ days }: { days: Period }) {
  const r = await getPeriod(days);
  if (!r.ok) return <CardError label="Processed" />;
  const { processed, previous_processed: before, has_previous } = r.data;
  const diff = processed - before;
  const note = !has_previous ? "No earlier data" : diff === 0 ? `Same as previous ${days} days` : `${diff > 0 ? "+" : "−"}${Math.abs(diff)} vs previous ${days} days`;
  return <Card label="Processed" value={String(processed)} note={note} href={queueHref({ tab: "all", days, decided: true })} />;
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
