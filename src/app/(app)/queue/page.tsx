import type { Metadata } from "next";
import { Suspense } from "react";
import { Export } from "@/components/queue/export";
import { FilterBar } from "@/components/queue/filter-bar";
import { Results } from "@/components/queue/results";
import { RowsLoading } from "@/components/queue/rows";
import { Tabs, TabsLoading } from "@/components/queue/tabs";
import { AfterDecision } from "@/components/review/after-decision";
import { requireRole } from "@/lib/auth";
import { parseQueue, queueHref } from "@/lib/filters";

export const metadata: Metadata = { title: "Queue" };

export default async function QueuePage({ searchParams }: PageProps<"/queue">) {
  await requireRole();
  const params = await searchParams;
  const filters = parseQueue(params);
  return (
    <div className="space-y-4">
      <Suspense><AfterDecision id={params.after} /></Suspense>
      <h1 className="text-[26px] leading-[31px] font-semibold md:text-[34px] md:leading-10">Queue</h1>
      <Suspense fallback={<TabsLoading filters={filters} />}><Tabs filters={filters} /></Suspense>
      <div className="flex flex-col gap-2 sm:flex-row sm:items-start">
        <FilterBar filters={filters} />
        <Suspense key={`export ${queueHref(filters)}`}><Export filters={filters} /></Suspense>
      </div>
      <Suspense key={queueHref(filters)} fallback={<RowsLoading count={8} />}><Results filters={filters} /></Suspense>
    </div>
  );
}
