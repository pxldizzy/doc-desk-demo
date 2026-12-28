import Link from "next/link";
import { AutoRefresh } from "@/components/auto-refresh";
import { LoadError } from "@/components/retry";
import { buttonVariants } from "@/components/ui/button";
import { getQueueRows } from "@/lib/data";
import { PAGE_SIZE, queueHref, type QueueFilters, type Tab } from "@/lib/filters";
import { TAB_LABEL, stillReading } from "@/lib/format";
import { cn } from "@/lib/utils";
import { Rows, type Column } from "./rows";

const COLUMNS: Record<Tab, Column[]> = {
  review: ["date", "reason", "source", "age"],
  auto_approved: ["date", "source", "age", "time"],
  approved: ["date", "reason", "source", "age", "time"],
  rejected: ["date", "reason", "source", "age", "time"],
  failed: ["date", "source", "age"],
  all: ["date", "status", "reason", "source", "age", "time"],
};
const EMPTY: Record<Tab, string> = {
  review: "Nothing needs review. Documents that fail a check will appear here.",
  auto_approved: "No auto-approved documents yet. They appear here when every check passes.",
  approved: "Nothing approved by a person yet.",
  rejected: "No rejected documents.",
  failed: "No failed documents.",
  all: "No documents yet.",
};

export async function Results({ filters: f }: { filters: QueueFilters }) {
  const r = await getQueueRows(f);
  if (!r.ok) return <LoadError what="the documents" className="py-8" />;
  const { rows, total } = r.data;
  if (rows.length === 0) {
    const filtered = Boolean(f.q || f.reason || f.days || f.day || f.decided || f.page > 1);
    return (
      <div className="py-10 text-center">
        <p>{filtered ? "No matches for these filters." : EMPTY[f.tab]}</p>
        {filtered && <Link href={queueHref({ tab: f.tab })} className={cn(buttonVariants({ variant: "outline" }), "mt-3 h-11 px-4 text-[15px] font-semibold")}>Clear filters</Link>}
      </div>
    );
  }
  const first = (f.page - 1) * PAGE_SIZE + 1;
  const last = first + rows.length - 1;
  const link = cn(buttonVariants({ variant: "outline" }), "h-11 px-4 text-[15px] font-semibold");
  return (
    <>
      {stillReading(rows) && <AutoRefresh seconds={5} />}
      <Rows rows={rows} show={COLUMNS[f.tab]} label={`${TAB_LABEL[f.tab]} documents`} />
      <div className="mt-3 flex min-h-10 items-center justify-between gap-3 text-muted-foreground tabular-nums">
        <span data-testid="range">{first}–{last} of {total}</span>
        <span className="flex gap-2">
          {f.page > 1 && <Link className={link} href={queueHref({ ...f, page: f.page - 1 })}>Previous</Link>}
          {last < total && <Link className={link} href={queueHref({ ...f, page: f.page + 1 })}>Next</Link>}
        </span>
      </div>
    </>
  );
}
