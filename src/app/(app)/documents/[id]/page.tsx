import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Section } from "@/components/overview/section";
import { ReasonBox } from "@/components/reason-box";
import { LoadError } from "@/components/retry";
import { StatusBadge } from "@/components/status-badge";
import { ReadingState } from "@/components/upload/reading-state";
import { requireRole } from "@/lib/auth";
import { getDocument, getSettings } from "@/lib/data";
import { getScope } from "@/lib/scope";
import { REASON_LABEL, STATUS, day, last4, moment, money } from "@/lib/format";

export const maxDuration = 300;
export const metadata: Metadata = { title: "Document" };

const RESULT = { pass: ["No problem", "text-ok"], fail: ["Stopped here", "text-bad font-medium"], skipped: ["Not checked", "text-muted-foreground"] } as const;

export default async function DocumentPage({ params }: PageProps<"/documents/[id]">) {
  const role = await requireRole();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [result, settings] = await Promise.all([getDocument(id), getSettings()]);
  if (!result.ok || !settings.ok) return <LoadError what="this document" />;
  const doc = result.data.document;
  if (!doc) notFound();
  if (doc.scope !== (await getScope())) {
    const group = doc.scope === "sample" ? "Sample data" : "My uploads";
    return (
      <div className="space-y-3">
        <h1 className="text-[26px] leading-[31px] font-semibold">This document is in {group}</h1>
        <p>You are looking at the other group. Choose {group} above, then open the link again.</p>
      </div>
    );
  }

  const invoice = doc.invoices;
  const supplier = doc.suppliers?.name ?? invoice?.supplier_name;
  const unfinished = doc.scope !== "sample" && ["received", "extracting", "failed"].includes(doc.status);
  const failed = doc.checks.find((c) => c.code === doc.primary_reason);
  const { timezone } = settings.data;
  const when = (t: string) => moment(t, timezone);
  const order = { fail: 0, skipped: 1, pass: 2 };
  const fields: [string, string][] = invoice ? [
    ["Supplier", supplier ?? "—"], ["Tax ID", doc.suppliers?.tax_id ?? invoice.supplier_tax_id ?? "—"],
    ["Invoice number", invoice.invoice_number ?? "Missing"], ["Issue date", day(invoice.issue_date)], ["Due date", day(invoice.due_date)],
    ["Bank account", invoice.bank_account ?? "—"], ["Subtotal", money(invoice.subtotal, invoice.currency)],
    ["Tax", money(invoice.tax, invoice.currency)], ["Total", money(invoice.total, invoice.currency)],
  ] : [];

  return (
    <div className="space-y-7">
      <div>
        <Link href="/queue" className="inline-flex min-h-11 items-center text-primary underline-offset-2 hover:underline">← Queue</Link>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-[26px] leading-[31px] font-semibold md:text-[34px] md:leading-10 break-words">{supplier ?? doc.file_name}</h1>
          <StatusBadge status={doc.status} />
        </div>
        <p className="mt-1 break-words text-muted-foreground">{doc.file_name} · {doc.source === "email" ? "Email" : "Upload"} · <span className="whitespace-nowrap">received {when(doc.received_at)}</span></p>
        {doc.file_path && role === "owner" && <a href={`/api/documents/${doc.id}/file`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-primary underline underline-offset-2">Open the original file<span className="sr-only"> in a new tab</span></a>}
      </div>

      {unfinished && <ReadingState id={doc.id} status={doc.status} waitReason={doc.wait_reason} nextTry={doc.next_attempt_at && when(doc.next_attempt_at)}
        failure={doc.events.filter((e) => e.to_status === "failed").toSorted((a, b) => b.id - a.id)[0]?.message ?? null} canRetry={role === "owner" && doc.file_path !== null} />}

      {failed && (
        <div className="rounded-xl bg-accent p-3 md:w-fit md:max-w-full md:min-w-110 md:p-4">
          {/* The supplier's known account may change after a decision, so only open documents compare it. */}
          <ReasonBox reason={failed.code} message={failed.message}
            knownBank={doc.status === "needs_review" ? last4(doc.suppliers?.bank_last4) : null} invoiceBank={last4(invoice?.bank_account)}>
          {failed.related_document_id && <Link href={`/documents/${failed.related_document_id}`} className="mt-1 inline-flex min-h-11 items-center text-primary underline underline-offset-2">Open the earlier document</Link>}
          {doc.reject_reason && <p className="mt-2">Rejected: {doc.reject_reason}</p>}
          </ReasonBox>
        </div>
      )}
      {doc.status === "needs_review" && <p className="text-muted-foreground">Read-only for now. Approve and Reject will arrive with the Review screen.</p>}

      {!(unfinished && !invoice) && <div className="grid gap-x-14 gap-y-7 lg:grid-cols-2">
        <Section title="Fields">
          {fields.length === 0 ? <p className="text-muted-foreground">No invoice data was read from this document.</p> : (
            <dl className="divide-y border-y">
              {fields.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2.5"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 text-right break-words tabular-nums">{v}</dd></div>)}
            </dl>
          )}
        </Section>
        <Section title="Checks">
          {doc.checks.length === 0 ? <p className="text-muted-foreground">Checks have not run for this document.</p> : (
            <ul className="divide-y border-y">
              {doc.checks.toSorted((a, b) => order[a.result] - order[b.result]).map((c) => (
                <li key={c.code} className="flex justify-between gap-4 py-2.5"><span>{REASON_LABEL[c.code]}</span><span className={RESULT[c.result][1]}>{RESULT[c.result][0]}</span></li>
              ))}
            </ul>
          )}
        </Section>
      </div>}

      {invoice && invoice.line_items.length > 0 && (
        <Section title="Lines">
          <ul className="divide-y border-y tabular-nums">
            {invoice.line_items.toSorted((a, b) => a.position - b.position).map((l) => (
              <li key={l.position} className="flex justify-between gap-4 py-2.5">
                <span>{l.description}<span className="block text-muted-foreground">{l.quantity} × {money(l.unit_price, invoice.currency)}</span></span>
                <span className="shrink-0">{money(l.amount, invoice.currency)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="History">
        <ol className="divide-y border-y">
          {doc.events.toSorted((a, b) => a.id - b.id).map((e) => (
            <li key={e.id} className="flex flex-col gap-x-4 gap-y-0.5 py-2 sm:flex-row">
              <time dateTime={e.created_at} className="w-44 shrink-0 text-muted-foreground tabular-nums">{when(e.created_at)}</time>
              <span><span className="font-medium">{e.from_status ? STATUS[e.to_status].label : "Received"}</span> · {e.actor_label}{e.message && <span className="block text-muted-foreground">{e.message}</span>}</span>
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
