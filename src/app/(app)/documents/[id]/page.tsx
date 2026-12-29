import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { z } from "zod";
import { Checks } from "@/components/document/checks";
import { History, Passed, details } from "@/components/document/history";
import { Section } from "@/components/overview/section";
import { ReasonBox } from "@/components/reason-box";
import { LoadError } from "@/components/retry";
import { AfterDecision } from "@/components/review/after-decision";
import type { FieldView, LinesView } from "@/components/review/fields";
import { ReturnButton } from "@/components/review/return-button";
import { ReviewScreen } from "@/components/review/screen";
import { StatusBadge } from "@/components/status-badge";
import { ReadingState } from "@/components/upload/reading-state";
import { requireRole } from "@/lib/auth";
import { getDocument, getReviewOrder, getSettings, knownEndings } from "@/lib/data";
import { GROUP, getScope } from "@/lib/scope";
import { REASON_LABEL, day, last4, moment, money, sourceLabel } from "@/lib/format";
import type { Invoice } from "@/lib/invoice/checks";
import { COLUMN, FIELD_LABEL, corrected, fieldsToLookAt, missingFields, type AiValues } from "@/lib/invoice/review";
import { FIELDS } from "@/lib/invoice/schema";

export const maxDuration = 300;
export const metadata: Metadata = { title: "Document" };

export default async function DocumentPage({ params, searchParams }: PageProps<"/documents/[id]">) {
  const role = await requireRole();
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) notFound();
  const [result, settings] = await Promise.all([getDocument(id), getSettings()]);
  if (!result.ok || !settings.ok) return <LoadError what="this document" />;
  const doc = result.data.document;
  if (!doc) notFound();
  // Measured documents are opened from Quality and belong to neither group of the switch.
  if (doc.scope !== "benchmark" && doc.scope !== (await getScope())) {
    const group = GROUP[doc.scope];
    return (
      <div className="space-y-3">
        <h1 className="text-[26px] leading-[31px] font-semibold">This document is in {group}</h1>
        <p>You are looking at the other group. Choose {group} above, then open the link again.</p>
      </div>
    );
  }

  const row = doc.invoices;
  const supplier = doc.suppliers?.name ?? row?.supplier_name;
  const title = supplier ?? doc.file_name;
  const sample = doc.scope === "sample";
  const unfinished = !sample && ["received", "extracting", "failed"].includes(doc.status);
  const failed = doc.checks.find((c) => c.code === doc.primary_reason);
  const { timezone } = settings.data;
  const when = (t: string) => moment(t, timezone);
  const decides = role === (doc.scope === "guest" ? "guest" : "owner") && !sample && doc.scope !== "benchmark";
  const hasFile = Boolean(doc.file_path ?? doc.shared_file);
  const after = <AfterDecision id={(await searchParams).after} />;

  const lines = row?.line_items.toSorted((a, b) => a.position - b.position) ?? [];
  const invoice: Invoice | null = row && { ...row, supplier_name: row.supplier_name ?? doc.suppliers?.name ?? null, supplier_tax_id: row.supplier_tax_id ?? (sample ? doc.suppliers?.tax_id ?? null : null), quotes: row.quotes as Invoice["quotes"], lines };
  const ai = (row?.ai_values ?? null) as AiValues | null;
  const own = invoice && corrected(invoice, ai);
  const look = invoice ? fieldsToLookAt(doc.checks, invoice) : new Set();
  const missing = missingFields(invoice);
  const show = (name: (typeof FIELDS)[number], v: string | number | null, none = "—") => (v === null ? none
    : name === "issue_date" || name === "due_date" ? day(String(v)) : typeof v === "number" ? money(v, invoice!.currency) : v);
  const fields: FieldView[] | null = invoice && FIELDS.map((name) => {
    const v = invoice[COLUMN[name]];
    const quote = invoice.quotes[name];
    const mine = own!.fields.has(name);
    const empty = missing.some((m) => m === name);
    return { name, label: FIELD_LABEL[name], raw: v === null ? "" : typeof v === "number" ? v.toFixed(2) : v, shown: show(name, v, empty ? "Missing" : "—"), missing: empty,
      own: mine, look: mine || empty || look.has(name), ai: show(name, ai?.[name] ?? null, "nothing"), quote: quote?.quote ?? null, page: quote?.page ?? null };
  });
  const linesOwn = Boolean(ai && own && (own.lines.includes(null) || own.lines.length !== ai.lines.length));
  const linesView: LinesView = { own: linesOwn, look: linesOwn || look.has("lines"), rows: lines.map((l) => ({ description: l.description, formula: `${l.quantity} × ${money(l.unit_price, row!.currency)}`, amount: money(l.amount, row!.currency),
    raw: { description: l.description, quantity: String(l.quantity), unit_price: String(l.unit_price), amount: l.amount.toFixed(2) } })) };

  const head = (
    <div>
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <h1 className="text-[26px] leading-[31px] font-semibold break-words md:text-[30px] md:leading-9">{title}</h1>
        <StatusBadge status={doc.status} />
      </div>
      <p className="mt-1 break-words text-muted-foreground">{doc.file_name} · {doc.scope === "benchmark" ? "Synthetic invoice" : <>{sourceLabel(doc.source, doc.scope)} · <span className="whitespace-nowrap">received {when(doc.received_at)}</span></>}</p>
      {doc.recorded_on && <p className="mt-1 text-pretty text-muted-foreground"><span className="font-semibold text-foreground">Recorded AI response</span>{doc.scope === "guest" ? <> of {day(doc.recorded_on)}. The checks run live, and dates are compared with that day.</> : <>. Dates are compared with {day(doc.recorded_on)}.</>}</p>}
    </div>
  );
  // The supplier's known accounts may change after a decision, so only open documents compare them.
  const knownBank = doc.status === "needs_review" ? knownEndings(doc.suppliers?.supplier_accounts) : null;
  const reasonBox = failed && (
    <div className="rounded-xl bg-accent p-3 md:w-fit md:max-w-full md:min-w-110 md:p-4">
      <ReasonBox reason={failed.code} message={failed.message} knownBank={knownBank} invoiceBank={last4(row?.bank_account)}>
        {failed.related_document_id && <Link href={`/documents/${failed.related_document_id}`} className="mt-1 inline-flex min-h-11 items-center text-primary underline underline-offset-2">Open the earlier document</Link>}
        {doc.reject_reason && <p className="mt-2">Rejected: {doc.reject_reason}</p>}
      </ReasonBox>
    </div>
  );
  const history = <History events={doc.events} edits={doc.field_edits} when={when} />;

  if (doc.status === "needs_review" && decides) {
    const order = await getReviewOrder();
    const ids = order.ok ? order.data : [];
    const at = ids.indexOf(doc.id);
    const other = (step: number) => (at < 0 || ids.length < 2 ? null : ids[(at + step + ids.length) % ids.length]!);
    const lastEvent = doc.events.toSorted((a, b) => b.id - a.id)[0];
    const passed = lastEvent ? details(lastEvent.details).passed : [];
    const failedNow = doc.checks.filter((c) => c.result === "fail");
    return (
      <div className="space-y-3">
        {after}
        <ReviewScreen key={doc.id} id={doc.id} version={doc.version} title={title} total={row ? money(row.total, row.currency) : "no amount"} fileName={doc.file_name}
          position={at < 0 ? null : at + 1} count={ids.length} previous={other(-1)} next={other(1)}
          fields={fields} lines={linesView} failed={failedNow.map((c) => REASON_LABEL[c.code])} missing={missing.map((m) => FIELD_LABEL[m])}
          bank={failedNow.some((c) => c.code === "bank_changed") ? { known: knownBank, now: last4(row?.bank_account) } : null}
          heading={<>{head}{row && <p className="mt-1 text-lg font-semibold tabular-nums">{row.invoice_number ?? "No number"} · {money(row.total, row.currency)}</p>}</>} checkCount={doc.checks.length} checks={<Checks checks={doc.checks} explain />} history={history}
          reason={<div className="space-y-3">{reasonBox ?? <p className="rounded-xl bg-ok-soft px-4 py-3">All checks pass now. The decision is yours.</p>}<Passed ids={passed} /></div>} />
      </div>
    );
  }

  return (
    <div className="space-y-7">
      {after}
      <div>
        <Link href={doc.scope === "benchmark" ? "/quality" : "/queue"} className="inline-flex min-h-11 items-center text-primary underline-offset-2 hover:underline">← {doc.scope === "benchmark" ? "Quality" : "Queue"}</Link>
        {head}
        {hasFile && <a href={`/api/documents/${doc.id}/file`} target="_blank" rel="noreferrer" className="inline-flex min-h-11 items-center text-primary underline underline-offset-2">Open the original file<span className="sr-only"> in a new tab</span></a>}
      </div>
      {decides && ["approved", "rejected", "auto_approved"].includes(doc.status) && <ReturnButton id={doc.id} version={doc.version} />}

      {unfinished && <ReadingState id={doc.id} status={doc.status} waitReason={doc.wait_reason} nextTry={doc.next_attempt_at && when(doc.next_attempt_at)}
        failure={doc.events.filter((e) => e.to_status === "failed").toSorted((a, b) => b.id - a.id)[0]?.message ?? null} canRetry={role === "owner" && doc.file_path !== null} />}

      {reasonBox ?? (doc.reject_reason && <p>Rejected: {doc.reject_reason}</p>)}
      {sample && (role === "guest"
        ? <p>Sample data is read-only. <Link href="/overview" className="inline-flex min-h-11 items-center text-primary underline underline-offset-2">Try a sample invoice to make a decision</Link></p>
        : <p className="text-muted-foreground">Sample documents have no original file. Sample data is read-only: decisions are made in My uploads.</p>)}

      {!(unfinished && !row) && <div className="grid gap-x-14 gap-y-7 lg:grid-cols-2">
        <Section title="Fields">
          {!fields ? <p className="text-muted-foreground">No invoice data was read from this document.</p> : (
            <dl className="divide-y border-y">
              {fields.map((f) => <div key={f.name} className="flex justify-between gap-4 py-2.5"><dt className="text-muted-foreground">{f.label}</dt><dd className="min-w-0 text-right break-words tabular-nums">{f.shown}{f.own && <span className="block text-muted-foreground">Corrected. AI read: {f.ai}</span>}</dd></div>)}
            </dl>
          )}
        </Section>
        <Section title="Checks"><Checks checks={doc.checks} /></Section>
      </div>}

      {lines.length > 0 && (
        <Section title="Lines">
          <ul className="divide-y border-y tabular-nums">
            {linesView.rows.map((l, i) => <li key={i} className="flex justify-between gap-4 py-2.5"><span>{l.description}<span className="block text-muted-foreground">{l.formula}</span></span><span className="shrink-0">{l.amount}</span></li>)}
          </ul>
        </Section>
      )}
      <Section title="History">{history}</Section>
    </div>
  );
}
