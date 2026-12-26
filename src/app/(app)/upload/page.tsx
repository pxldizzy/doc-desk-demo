import type { Metadata } from "next";
import { Suspense } from "react";
import { LoadError } from "@/components/retry";
import { Skeleton } from "@/components/ui/skeleton";
import { UploadForm } from "@/components/upload/upload-form";
import { requireRole } from "@/lib/auth";
import { getAiUsage } from "@/lib/data";

export const metadata: Metadata = { title: "Upload" };
export const maxDuration = 300;

async function Usage() {
  const r = await getAiUsage();
  if (!r.ok) return <LoadError what="today's AI usage" />;
  const { used, daily_limit } = r.data;
  return <p className="tabular-nums">AI reads today: {used} of {daily_limit}.{used >= daily_limit && " New files will wait until the limit resets."} <span className="text-muted-foreground">The day starts at midnight Pacific time.</span></p>;
}

export default async function UploadPage() {
  const role = await requireRole();
  return (
    <div className="max-w-180 space-y-5">
      <h1 className="text-[26px] leading-[31px] font-semibold md:text-[34px] md:leading-10">Upload an invoice</h1>
      {role !== "owner" ? <p>Only the owner can upload documents.</p> : (
        <>
          <p className="text-pretty"><strong className="font-semibold">Fictional invoices only.</strong> The AI service runs on a free plan: Google may use these files and people there may read them.</p>
          <UploadForm />
          <Suspense fallback={<Skeleton className="h-5 w-72 max-w-full" />}><Usage /></Suspense>
        </>
      )}
    </div>
  );
}
