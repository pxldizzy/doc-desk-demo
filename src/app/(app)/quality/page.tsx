import type { Metadata } from "next";
import { Suspense } from "react";
import { Section } from "@/components/overview/section";
import { BlockLoading, ByField, Cards, Earlier, Mistakes, OnPurpose, Time, Traps } from "@/components/quality/blocks";
import { LoadError } from "@/components/retry";
import { Skeleton } from "@/components/ui/skeleton";
import { requireRole } from "@/lib/auth";
import { getQuality } from "@/lib/data";
import { day } from "@/lib/format";

export const metadata: Metadata = { title: "Quality" };

async function Results() {
  const r = await getQuality();
  if (!r.ok) return <LoadError what="the measurement" />;
  const s = r.data.summary;
  if (!s) return <p className="text-lg">Not measured yet. The numbers will appear after the final test on 20 synthetic invoices.</p>;
  return (
    <div className="space-y-8 md:space-y-10">
      <div className="space-y-4">
        <p className="text-pretty text-muted-foreground tabular-nums"><strong className="font-semibold text-foreground">Synthetic invoices</strong> · {s.documents} documents · {s.model} · measured {day(s.measured_on)}</p>
        <Cards />
      </div>
      <div className="grid gap-x-14 gap-y-8 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
        <Section title="Accuracy by field"><Suspense fallback={<BlockLoading rows={11} />}><ByField /></Suspense></Section>
        <div className="space-y-8">
          <Section title="Traps"><Suspense fallback={<BlockLoading rows={5} />}><Traps /></Suspense></Section>
          <Section title="Stopped on purpose"><OnPurpose /></Section>
          <Section title="Time"><Suspense fallback={<BlockLoading rows={2} />}><Time /></Suspense></Section>
        </div>
      </div>
      <Section title="Mistakes"><Suspense fallback={<BlockLoading rows={4} />}><Mistakes /></Suspense></Section>
      <Suspense fallback={null}><Earlier /></Suspense>
      <details className="border-t border-line pt-2">
        <summary className="flex min-h-11 cursor-pointer items-center font-semibold">How it was measured</summary>
        <ul className="max-w-180 list-disc space-y-1.5 pb-2 pl-5 text-pretty">
          <li>The invoices are synthetic: a program wrote the right answers first and drew the documents from them. Real invoices can be harder.</li>
          <li>The request to the AI was tuned on 10 other documents. These {s.documents} were used once, for the final test, and the request has not changed since (version {s.fingerprint.slice(0, 8)}).</li>
          <li>Amounts must match to the cent and dates by value. Spaces and letter case do not count. An invented value is a mistake too.</li>
          <li>A missed error is an invoice the system approved although a value is wrong or a trap was not noticed.</li>
          <li>Scans and new suppliers always go to a person, so they are not counted as extra stops.</li>
          <li>With {s.documents} documents one mistake moves the numbers a lot.</li>
        </ul>
      </details>
    </div>
  );
}

export default async function QualityPage() {
  await requireRole();
  return (
    <div className="space-y-3 md:space-y-4">
      <h1 className="text-[26px] leading-[31px] font-semibold md:text-[34px] md:leading-10">Quality</h1>
      <Suspense fallback={<div className="space-y-6"><Skeleton className="h-5 w-80 max-w-full" /><BlockLoading rows={4} /></div>}><Results /></Suspense>
    </div>
  );
}
