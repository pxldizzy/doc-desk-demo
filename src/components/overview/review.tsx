import Link from "next/link";
import { Suspense } from "react";
import { ReasonBox } from "@/components/reason-box";
import { LoadError } from "@/components/retry";
import { buttonVariants } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { REVIEW_ON_OVERVIEW, getReviewDetails, getReviewQueue, getWaiting, type Row } from "@/lib/data";
import { queueHref } from "@/lib/filters";
import { REASON_LABEL, day, duration, headline, money } from "@/lib/format";
import { getScope } from "@/lib/scope";
import { cn } from "@/lib/utils";

const ON_PHONE = 5; // the first one as a card, then four rows
const H1 = "text-[26px] leading-[31px] font-semibold text-balance md:text-[34px] md:leading-10";
const FRAME = "md:overflow-hidden md:rounded-xl md:border md:border-line";

export const HeadlineLoading = () => (
  <div className="flex min-h-14 items-center md:min-h-10"><h1 className="sr-only">Overview</h1><Skeleton className="h-8 w-72 max-w-full md:h-9 md:w-125" /></div>
);

export async function Headline() {
  const r = await getWaiting();
  if (!r.ok) return <div className="space-y-2"><h1 className={H1}>Overview</h1><LoadError what="the number of waiting invoices" /></div>;
  return (
    <div className="flex flex-wrap items-baseline justify-between gap-x-6 gap-y-1">
      <h1 className={H1}>{headline(r.data.waiting)}</h1>
      {r.data.waiting > 0 && <p className="text-muted-foreground tabular-nums">Oldest has waited {duration(r.data.oldest_age_seconds)}</p>}
    </div>
  );
}

export const ReviewLoading = () => (
  <div role="status" aria-label="Loading waiting invoices" className={cn(FRAME, "lg:flex")}>
    <div className="hidden flex-1 md:block">
      {Array.from({ length: REVIEW_ON_OVERVIEW }, (_, i) => <div key={i} className="flex h-13 items-center gap-6 border-b px-5 last:border-b-0"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-4 w-1/4" /><Skeleton className="ml-auto h-4 w-1/6" /></div>)}
    </div>
    <div className="space-y-4 rounded-xl bg-accent p-4 md:rounded-none md:p-7 lg:w-110">
      <Skeleton className="h-6 w-1/2 bg-background" /><Skeleton className="h-24 bg-background" /><Skeleton className="h-12 bg-background" />
    </div>
  </div>
);

const name = (row: Row) => row.supplier_name ?? row.file_name;
/** Sample data cannot be decided on, so its button promises only a look. */
const ReviewLink = async ({ id }: { id: string }) => (
  <Link href={`/documents/${id}`} className={cn(buttonVariants(), "mt-auto h-12 text-base font-semibold")}>{(await getScope()) === "sample" ? "View this invoice" : "Review this invoice"}</Link>
);

async function Reason({ row }: { row: Row }) {
  const r = await getReviewDetails(row.id);
  // The check message comes with the row, so it still explains the stop when the details fail to load.
  if (!row.primary_reason) return <p className="rounded-[10px] bg-background px-3.5 py-3">All checks pass now. The decision is yours.</p>;
  return <ReasonBox reason={row.primary_reason} message={row.reason_message} knownBank={r.ok ? r.data.knownBank : null} invoiceBank={r.ok ? r.data.invoiceBank : null} />;
}
async function IssueDate({ id }: { id: string }) {
  const r = await getReviewDetails(id);
  return r.ok && r.data.amounts?.issue_date ? `, issued ${day(r.data.amounts.issue_date)}` : null;
}
async function Amounts({ id }: { id: string }) {
  const r = await getReviewDetails(id);
  if (!r.ok) return <LoadError what="the amounts" />;
  const a = r.data.amounts;
  if (!a) return <p className="text-soft-foreground">No invoice data was read from this document.</p>;
  return (
    <dl className="space-y-2 tabular-nums">
      <div className="flex justify-between gap-4"><dt className="text-soft-foreground">Subtotal</dt><dd>{money(a.subtotal, a.currency)}</dd></div>
      <div className="flex justify-between gap-4"><dt className="text-soft-foreground">Tax</dt><dd>{money(a.tax, a.currency)}</dd></div>
      <div className="flex justify-between gap-4 border-t border-[#c3c9e6] pt-2 text-lg font-semibold"><dt>Total</dt><dd>{money(a.total, a.currency)}</dd></div>
    </dl>
  );
}
const reasonLoading = <Skeleton className="h-24 bg-background" />;

/** Phones: the first waiting document as a card above the list. */
const FirstCard = ({ row }: { row: Row }) => (
  <div data-testid="first-card" className="flex flex-col gap-3.5 rounded-xl bg-accent px-4 pt-4.5 pb-4 tabular-nums md:hidden">
    <div className="grid grid-cols-[minmax(0,1fr)_auto] gap-x-3 gap-y-0.5">
      <h2 className="text-lg leading-6 font-semibold break-words">{name(row)}</h2><span className="text-[17px] leading-6 font-semibold">{money(row.total, row.currency)}</span>
      <span className="min-w-0 break-words text-soft-foreground">{row.invoice_number ?? "No number"}</span><span className="text-right text-soft-foreground">{duration(row.age_seconds)}</span>
    </div>
    <Suspense fallback={reasonLoading}><Reason row={row} /></Suspense>
    <ReviewLink id={row.id} />
  </div>
);

/** Wide screens: the same document in a panel beside the list. */
const FirstPanel = ({ row }: { row: Row }) => (
  <div data-testid="first-panel" className="hidden flex-col gap-4.5 bg-accent px-7 py-6.5 md:flex lg:w-[36%] lg:min-w-100 lg:shrink-0">
    <div>
      <h2 className="text-[22px] leading-7 font-semibold break-words">{name(row)}</h2>
      <p className="mt-1 text-soft-foreground">{row.invoice_number ?? "No number"}<Suspense><IssueDate id={row.id} /></Suspense></p>
    </div>
    <Suspense fallback={reasonLoading}><Reason row={row} /></Suspense>
    <Suspense fallback={<Skeleton className="h-21 bg-background" />}><Amounts id={row.id} /></Suspense>
    <ReviewLink id={row.id} />
  </div>
);

export async function Review() {
  const [r, counted] = await Promise.all([getReviewQueue(), getWaiting()]);
  if (!r.ok) return <div className={cn(FRAME, "md:p-5")}><LoadError what="the waiting invoices" /></div>;
  const [first] = r.data;
  if (!first) return <p className="text-muted-foreground">New documents that fail a check will appear here.</p>;
  const total = counted.ok ? counted.data.waiting : r.data.length;
  return (
    <div className="space-y-3.5">
      <FirstCard row={first} />
      <div className={cn(FRAME, "lg:flex")}>
        <ul aria-label="Waiting invoices" className="min-w-0 flex-1 tabular-nums">
          {r.data.map((row, i) => (
            <li key={row.id} data-testid="waiting" className={cn("border-b md:last:border-b-0", (i === 0 || i >= ON_PHONE) && "max-md:hidden")}>
              <Link href={`/documents/${row.id}`}
                className={cn("grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-0.5 py-3 hover:text-primary focus-visible:-outline-offset-2 md:min-h-13 md:grid-cols-[minmax(0,1.2fr)_minmax(0,1.1fr)_minmax(0,0.9fr)_4.5rem] md:gap-3.5 md:px-5 md:py-1.5", i === 0 && "bg-accent")}>
                <span className="font-semibold break-words">{name(row)}</span>
                <span data-testid="reason" className={cn("max-md:col-start-1 max-md:row-start-2", row.is_bank_change && "font-semibold text-bad")}>{row.primary_reason ? REASON_LABEL[row.primary_reason] : "Checks pass"}</span>
                <span className="text-right whitespace-nowrap max-md:col-start-2 max-md:row-start-1">{money(row.total, row.currency)}</span>
                <span className="text-right whitespace-nowrap text-muted-foreground">{duration(row.age_seconds)}</span>
              </Link>
            </li>
          ))}
        </ul>
        <FirstPanel row={first} />
      </div>
      {total > ON_PHONE && (
        <Link href={queueHref({ tab: "review" })} className={cn(buttonVariants({ variant: "outline" }), "h-11.5 w-full text-[15px] font-semibold md:w-auto md:px-5", total <= REVIEW_ON_OVERVIEW && "md:hidden")}>Show all {total}</Link>
      )}
    </div>
  );
}
