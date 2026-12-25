import Link from "next/link";
import { LoadError } from "@/components/retry";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { getMostUrgent } from "@/lib/data";
import { REASON_LABEL, duration, money } from "@/lib/format";
import { cn } from "@/lib/utils";

const FRAME = "min-h-33 rounded-lg border p-4 sm:min-h-24";

export const AttentionLoading = () => (
  <div className={cn(FRAME, "space-y-2.5")}><Skeleton className="h-4 w-32" /><Skeleton className="h-5 w-3/4" /><Skeleton className="h-4 w-1/2" /></div>
);

export async function Attention() {
  const result = await getMostUrgent();
  if (!result.ok) return <div className={FRAME}><LoadError what="the most urgent document" /></div>;
  const doc = result.data[0];
  if (!doc) {
    return (
      <section aria-label="Needs attention" className={FRAME}>
        <h2 className="text-sm font-semibold">Needs attention</h2>
        <p className="mt-1 text-sm text-muted-foreground">Nothing needs review. New documents that fail a check will appear here.</p>
      </section>
    );
  }
  return (
    <section aria-label="Needs attention" className={cn(FRAME, "flex flex-col gap-4 border-[#e8c98a] bg-warn-soft sm:flex-row sm:items-center sm:justify-between")}>
      <div className="min-w-0">
        <h2 className="text-sm font-semibold text-warn">Needs attention: {doc.primary_reason && REASON_LABEL[doc.primary_reason].toLowerCase()}</h2>
        <p className="mt-1 text-base font-medium text-pretty">{doc.reason_message}</p>
        <p className="mt-1 text-sm tabular-nums">
          {doc.supplier_name ?? doc.file_name} · {money(doc.total, doc.currency)} · <span className="whitespace-nowrap">waiting {duration(doc.age_seconds)}</span>
        </p>
      </div>
      <Link href={`/documents/${doc.id}`} className={cn(buttonVariants(), "h-11 shrink-0 px-5 sm:h-10")}>Review next</Link>
    </section>
  );
}
