import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Section } from "@/components/overview/section";
import { LoadError } from "@/components/retry";
import { StatusBadge } from "@/components/status-badge";
import { requireRole } from "@/lib/auth";
import { getDocument, getSettings } from "@/lib/data";
import { REASON_LABEL, STATUS, day, moment, money } from "@/lib/format";

export const metadata: Metadata = { title: "Document" };

const RESULT = { pass: ["No problem", "text-ok"], fail: ["Stopped here", "text-bad font-medium"], skipped: ["Not checked", "text-muted-foreground"] } as const;

export default async function DocumentPage({ params }: PageProps<"/documents/[id]">) {
  await requireRole();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [result, settings] = await Promise.all([getDocument(id), getSettings()]);
  if (!result.ok || !settings.ok) return <LoadError what="this document" />;
  const doc = result.data.document;
  if (!doc) notFound();

  const invoice = doc.invoices;
  const failed = doc.checks.find((c) => c.code === doc.primary_reason);
  const { timezone } = settings.data;
  const when = (t: string) => moment(t, timezone);
  const order = { fail: 0, skipped: 1, pass: 2 };
  const fields: [string, string][] = invoice ? [
    ["Supplier", doc.suppliers?.name ?? "—"], ["Tax ID", doc.suppliers?.tax_id ?? "—"],
    ["Invoice number", invoice.invoice_number ?? "Missing"], ["Issue date", day(invoice.issue_date)], ["Due date", day(invoice.due_date)],
    ["Bank account", invoice.bank_account ?? "—"], ["Subtotal", money(invoice.subtotal, invoice.currency)],
    ["Tax", money(invoice.tax, invoice.currency)], ["Total", money(invoice.total, invoice.currency)],
  ] : [];

  return (
    <div className="space-y-6">
      <div>
        <Link href="/queue" className="inline-flex min-h-9 items-center text-sm text-primary underline-offset-2 hover:underline">← Queue</Link>
        <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1">
          <h1 className="text-xl font-semibold tracking-tight break-words">{doc.suppliers?.name ?? doc.file_name}</h1>
          <StatusBadge status={doc.status} />
        </div>
        <p className="mt-1 text-sm break-words text-muted-foreground">{doc.file_name} · {doc.source === "email" ? "Email" : "Upload"} · received {when(doc.received_at)}</p>
      </div>

      {failed && (
        <div className={`rounded-lg border p-4 ${doc.status === "needs_review" ? "border-[#e8c98a] bg-warn-soft" : "bg-muted"}`}>
          <p className="text-sm font-semibold">{REASON_LABEL[failed.code]}</p>
          <p className="mt-1">{failed.message}</p>
          {failed.related_document_id && <Link href={`/documents/${failed.related_document_id}`} className="mt-1 inline-flex min-h-9 items-center text-sm text-primary underline underline-offset-2">Open the earlier document</Link>}
          {doc.reject_reason && <p className="mt-2 text-sm">Rejected: {doc.reject_reason}</p>}
        </div>
      )}
      {doc.status === "needs_review" && <p className="text-sm text-muted-foreground">Read-only for now. Approve and Reject will arrive with the Review screen.</p>}

      <div className="grid gap-x-10 gap-y-6 lg:grid-cols-2">
        <Section title="Fields">
          {fields.length === 0 ? <p className="text-sm text-muted-foreground">No invoice data was read from this document.</p> : (
            <dl className="divide-y border-y text-sm">
              {fields.map(([k, v]) => <div key={k} className="flex justify-between gap-4 py-2"><dt className="text-muted-foreground">{k}</dt><dd className="min-w-0 text-right break-words tabular-nums">{v}</dd></div>)}
            </dl>
          )}
        </Section>
        <Section title="Checks">
          {doc.checks.length === 0 ? <p className="text-sm text-muted-foreground">Checks have not run for this document.</p> : (
            <ul className="divide-y border-y text-sm">
              {doc.checks.toSorted((a, b) => order[a.result] - order[b.result]).map((c) => (
                <li key={c.code} className="flex justify-between gap-4 py-2"><span>{REASON_LABEL[c.code]}</span><span className={RESULT[c.result][1]}>{RESULT[c.result][0]}</span></li>
              ))}
            </ul>
          )}
        </Section>
      </div>

      {invoice && invoice.line_items.length > 0 && (
        <Section title="Lines">
          <ul className="divide-y border-y text-sm tabular-nums">
            {invoice.line_items.toSorted((a, b) => a.position - b.position).map((l) => (
              <li key={l.position} className="flex justify-between gap-4 py-2">
                <span>{l.description}<span className="block text-muted-foreground">{l.quantity} × {money(l.unit_price, invoice.currency)}</span></span>
                <span className="shrink-0">{money(l.amount, invoice.currency)}</span>
              </li>
            ))}
          </ul>
        </Section>
      )}

      <Section title="History">
        <ol className="divide-y border-y text-sm">
          {doc.events.toSorted((a, b) => a.id - b.id).map((e) => (
            <li key={e.id} className="flex flex-col gap-x-4 gap-y-0.5 py-2 sm:flex-row">
              <time dateTime={e.created_at} className="w-40 shrink-0 text-muted-foreground tabular-nums">{when(e.created_at)}</time>
              <span><span className="font-medium">{e.from_status ? STATUS[e.to_status].label : "Received"}</span> · {e.actor_label}{e.message && <span className="block text-muted-foreground">{e.message}</span>}</span>
            </li>
          ))}
        </ol>
      </Section>
    </div>
  );
}
