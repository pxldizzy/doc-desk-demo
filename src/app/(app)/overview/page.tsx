import type { Metadata } from "next";
import { Suspense } from "react";
import { TrySamples } from "@/components/demo/try-samples";
import { CardLoading, MedianCard, NoTouchCard, ProcessedCard } from "@/components/overview/cards";
import { Latest } from "@/components/overview/latest";
import { PerDay, PerDayLoading } from "@/components/overview/per-day";
import { PeriodSwitch } from "@/components/overview/period-switch";
import { Reasons, ReasonsLoading } from "@/components/overview/reasons";
import { Headline, HeadlineLoading, Review, ReviewLoading } from "@/components/overview/review";
import { Section } from "@/components/overview/section";
import { RowsLoading } from "@/components/queue/rows";
import { requireRole } from "@/lib/auth";
import { parsePeriod } from "@/lib/filters";

export const metadata: Metadata = { title: "Overview" };

export default async function OverviewPage({ searchParams }: PageProps<"/overview">) {
  await requireRole();
  const days = parsePeriod(await searchParams);
  return (
    <div className="space-y-8 md:space-y-9">
      <TrySamples />
      <section aria-label="Waiting for review" className="space-y-3.5 md:space-y-4.5">
        <Suspense fallback={<HeadlineLoading />}><Headline /></Suspense>
        <Suspense fallback={<ReviewLoading />}><Review /></Suspense>
      </section>
      <section aria-label="How it is going" className="space-y-3.5 md:space-y-5">
        <div className="flex flex-col justify-between gap-3 md:flex-row md:items-center">
          <h2 className="text-xl font-semibold md:text-[22px] md:leading-7">How it is going</h2>
          <PeriodSwitch days={days} />
        </div>
        <div className="grid gap-x-14 gap-y-7 lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)_minmax(0,1fr)]">
          <div className="border-b border-line lg:border-b-0">
            <Suspense key={`p${days}`} fallback={<CardLoading label="Processed" />}><ProcessedCard days={days} /></Suspense>
            <Suspense key={`n${days}`} fallback={<CardLoading label="No-touch rate" />}><NoTouchCard days={days} /></Suspense>
            <Suspense key={`m${days}`} fallback={<CardLoading label="Median time" />}><MedianCard days={days} /></Suspense>
          </div>
          <Section sub title="Documents per day" className="flex flex-col lg:border-t lg:border-line lg:pt-3">
            <Suspense key={days} fallback={<PerDayLoading />}><PerDay days={days} /></Suspense>
          </Section>
          <Section sub title="Why documents stop" className="lg:border-t lg:border-line lg:pt-3">
            <Suspense fallback={<ReasonsLoading />}><Reasons /></Suspense>
          </Section>
        </div>
      </section>
      <Section title="Latest documents">
        <Suspense fallback={<RowsLoading count={8} />}><Latest /></Suspense>
      </Section>
    </div>
  );
}
