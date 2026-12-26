import type { Metadata } from "next";
import { Suspense } from "react";
import { FilterBar } from "@/components/queue/filter-bar";
import { Results } from "@/components/queue/results";
import { RowsLoading } from "@/components/queue/rows";
import { Tabs, TabsLoading } from "@/components/queue/tabs";
import { requireRole } from "@/lib/auth";
import { parseQueue, queueHref } from "@/lib/filters";

export const metadata: Metadata = { title: "Queue" };

export default async function QueuePage({ searchParams }: PageProps<"/queue">) {
  await requireRole();
  const filters = parseQueue(await searchParams);
  return (
    <div className="space-y-4">
      <h1 className="text-[26px] leading-[31px] font-semibold md:text-[34px] md:leading-10">Queue</h1>
      <Suspense fallback={<TabsLoading filters={filters} />}><Tabs filters={filters} /></Suspense>
      <FilterBar filters={filters} />
      <Suspense key={queueHref(filters)} fallback={<RowsLoading count={8} />}><Results filters={filters} /></Suspense>
    </div>
  );
}
