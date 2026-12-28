import { buttonVariants } from "@/components/ui/button";
import { requireRole } from "@/lib/auth";
import { getQueueCounts } from "@/lib/data";
import { exportStatuses, queueHref, type QueueFilters } from "@/lib/filters";
import { plural } from "@/lib/format";
import { cn } from "@/lib/utils";

const CHOICES = [["ru", "For Excel in Russian", "1807,27 with ;"], ["en", "For Excel in English", "1807.27 with ,"]] as const;

/** Approved invoices as a file. The number of rows is counted by the same filters as the tabs. */
export async function Export({ filters }: { filters: QueueFilters }) {
  const statuses = exportStatuses(filters.tab);
  if (!statuses.length || (await requireRole()) !== "owner") return null;
  const r = await getQueueCounts(filters);
  const rows = r.ok ? statuses.reduce((n, s) => n + r.data[s], 0) : null;
  if (rows === 0) return null;
  const query = queueHref({ ...filters, page: 1 }).split("?")[1];
  return (
    <details className="relative sm:ml-auto">
      <summary className={cn(buttonVariants({ variant: "outline" }), "h-11 w-full cursor-pointer list-none transition-none duration-0 px-4 text-[15px] font-semibold [&::-webkit-details-marker]:hidden")}>
        Export {rows === null ? "approved invoices" : plural(rows, "approved invoice")}
      </summary>
      <ul className="z-10 mt-1 rounded-lg border border-line bg-background p-1 sm:absolute sm:right-0 sm:w-72">
        {CHOICES.map(([format, label, example]) => (
          <li key={format}><a href={`/api/export?${query}&format=${format}`} download className="block rounded-md px-3 py-2 hover:bg-accent"><span className="font-medium text-primary underline underline-offset-2">{label}</span><span className="block text-muted-foreground">{example}</span></a></li>
        ))}
      </ul>
    </details>
  );
}
