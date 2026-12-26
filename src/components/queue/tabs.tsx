import Link from "next/link";
import { getQueueCounts } from "@/lib/data";
import { TABS, queueHref, type QueueFilters } from "@/lib/filters";
import { TAB_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";
import { TabStrip } from "./tab-strip";

function TabList({ filters, counts }: { filters: QueueFilters; counts: Record<string, string> }) {
  return (
    <TabStrip active={filters.tab}>
      {TABS.map((tab) => (
        <Link key={tab} href={queueHref({ ...filters, tab, page: 1, sort: null })} aria-current={tab === filters.tab ? "page" : undefined}
          className={cn("flex min-h-11 shrink-0 items-center gap-1.5 border-b-2 px-3 whitespace-nowrap",
            tab === filters.tab ? "border-primary font-semibold text-primary" : "border-transparent text-muted-foreground hover:text-foreground")}>
          {TAB_LABEL[tab]} <span data-testid={`count-${tab}`} className="min-w-4 text-sm tabular-nums">{counts[tab] ?? ""}</span>
        </Link>
      ))}
    </TabStrip>
  );
}

export const TabsLoading = ({ filters }: { filters: QueueFilters }) => <TabList filters={filters} counts={{}} />;

export async function Tabs({ filters }: { filters: QueueFilters }) {
  const r = await getQueueCounts(filters);
  // If counting fails the tabs still work; "?" says the number is unknown.
  const counts = r.ok
    ? Object.fromEntries(TABS.map((t) => [t, String(r.data[t === "all" ? "all_documents" : t])]))
    : Object.fromEntries(TABS.map((t) => [t, "?"]));
  return <TabList filters={filters} counts={counts} />;
}
