import type { Metadata } from "next";
import { Suspense } from "react";
import { Attention, AttentionLoading } from "@/components/overview/attention";
import { CardLoading, MedianCard, NoTouchCard, ProcessedCard, WaitingCard } from "@/components/overview/cards";
import { Latest } from "@/components/overview/latest";
import { PerDay, PerDayLoading } from "@/components/overview/per-day";
import { PeriodSwitch } from "@/components/overview/period-switch";
import { Reasons, ReasonsLoading } from "@/components/overview/reasons";
import { Section } from "@/components/overview/section";
import { RowsLoading } from "@/components/queue/rows";
import { requireRole } from "@/lib/auth";
import { parsePeriod } from "@/lib/filters";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage({ searchParams }: PageProps<"/overview">) {
  await requireRole();
  const days = parsePeriod(await searchParams);
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold tracking-tight">Overview</h1>
        <PeriodSwitch days={days} />
      </div>
      <Suspense fallback={<AttentionLoading />}><Attention /></Suspense>
      <div className="grid grid-cols-2 gap-px overflow-hidden rounded-lg border bg-border lg:grid-cols-4">
        <Suspense fallback={<CardLoading label="Waiting now" />}><WaitingCard /></Suspense>
        <Suspense key={`p${days}`} fallback={<CardLoading label="Processed" />}><ProcessedCard days={days} /></Suspense>
        <Suspense key={`n${days}`} fallback={<CardLoading label="No-touch rate" />}><NoTouchCard days={days} /></Suspense>
        <Suspense key={`m${days}`} fallback={<CardLoading label="Median time" />}><MedianCard days={days} /></Suspense>
      </div>
      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
        <Section title="Documents per day" note={`last ${days} days, by outcome`}>
          <Suspense key={days} fallback={<PerDayLoading />}><PerDay days={days} /></Suspense>
        </Section>
        <Section title="Why documents stop" note="waiting now, main reason">
          <Suspense fallback={<ReasonsLoading />}><Reasons /></Suspense>
        </Section>
      </div>
      <Section title="Latest documents">
        <Suspense fallback={<RowsLoading count={8} />}><Latest /></Suspense>
      </Section>
    </div>
  );
}
