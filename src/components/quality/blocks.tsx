import Link from "next/link";
import { Section } from "@/components/overview/section";
import { LoadError } from "@/components/retry";
import { Skeleton } from "@/components/ui/skeleton";
import { getQuality, getQualityFields, getQualityHistory, getQualityMistakes, getQualityOutcomes, getQualityTimes, getQualityTraps } from "@/lib/data";
import { REASON_LABEL, day } from "@/lib/format";
import { FIELD_LABEL } from "@/lib/invoice/review";
import { FIELDS, type FieldName } from "@/lib/invoice/schema";
import { cn } from "@/lib/utils";

/** One decimal below 100, and 100 only when everything is right. */
const share = (n: number, all: number) => (n === all ? "100%" : `${(Math.floor((n / all) * 1000) / 10).toFixed(1)}%`);
const precise = (seconds: number) => { const s = Math.round(seconds); return s < 60 ? `${s}s` : `${Math.floor(s / 60)}m ${s % 60}s`; };
const label = (field: string) => (field === "lines" ? "Lines" : field === "is_invoice" ? "Document type" : FIELD_LABEL[field as FieldName]);
export const BlockLoading = ({ rows }: { rows: number }) => (
  <div role="status" aria-label="Loading quality numbers" className="divide-y border-y border-line">{Array.from({ length: rows }, (_, i) => <div key={i} className="flex h-11 items-center justify-between"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-4 w-16" /></div>)}</div>
);
const document = "text-primary underline underline-offset-2";

export async function Cards() {
  const r = await getQuality();
  if (!r.ok) return <LoadError what="the results" />;
  const s = r.data.summary;
  if (!s) return null;
  const cards = [
    { label: "Missed errors", value: String(s.missed), note: "Approved by the system with something wrong. The goal is 0.", bad: s.missed > 0 },
    { label: "Field accuracy", value: share(s.fields_right, s.fields_all), note: `${s.fields_right} of ${s.fields_all} values, lines not included` },
    { label: "Fully correct", value: `${s.fully_right} of ${s.documents}`, note: "Every field and every line" },
    { label: "Extra stops", value: `${s.extra_stops} of ${s.should_pass}`, note: "Good invoices sent to a person" },
  ];
  return (
    <dl className="grid border-line max-md:border-b md:grid-cols-4 md:gap-x-10">
      {cards.map((c) => (
        <div key={c.label} data-testid="quality-card" className="flex items-center justify-between gap-4 border-t border-line py-3 tabular-nums md:block md:py-4">
          <dt>{c.label}<span className="block text-sm text-pretty text-muted-foreground md:hidden">{c.note}</span></dt>
          <dd className={cn("shrink-0 text-[28px] leading-[34px] font-semibold whitespace-nowrap md:mt-1 md:text-3xl", c.bad && "text-bad")}>{c.value}</dd>
          <dd className="hidden text-sm text-pretty text-muted-foreground md:mt-1 md:block">{c.note}</dd>
        </div>
      ))}
    </dl>
  );
}

export async function ByField() {
  const r = await getQualityFields();
  if (!r.ok) return <LoadError what="the accuracy by field" />;
  const rows = [...FIELDS, "lines"].flatMap((f) => r.data.find((x) => x.field === f) ?? []);
  return (
    <ul className="divide-y border-y border-line tabular-nums">
      {rows.map((f) => (
        <li key={f.field} className="grid grid-cols-[8.5rem_1fr_auto] items-center gap-3 py-2.5">
          <span>{label(f.field)}</span>
          <span aria-hidden className="h-2 rounded-sm bg-accent"><span className="block h-2 rounded-sm bg-primary" style={{ width: `${(f.correct / f.total) * 100}%` }} /></span>
          <span className={cn("text-right", f.correct < f.total && "font-semibold")}>{f.correct} of {f.total}</span>
        </li>
      ))}
    </ul>
  );
}

export async function OnPurpose() {
  const r = await getQuality();
  if (!r.ok) return <LoadError what="these numbers" />;
  const s = r.data.summary;
  if (!s) return null;
  return (
    <dl className="divide-y border-y border-line tabular-nums">
      {[["Scans and photos", s.scans_stopped, s.scans], ["New suppliers", s.new_suppliers_stopped, s.new_suppliers]].map(([name, n, all]) => (
        <div key={name} className="flex justify-between gap-4 py-2.5"><dt>{name}</dt><dd className="shrink-0">{n} of {all} stopped</dd></div>
      ))}
    </dl>
  );
}

const TRAP: Record<string, string> = { "wrong total": "Wrong total", "same invoice twice": "Same invoice twice", "new bank account": "New bank account", "no invoice number": "No invoice number", "no bank account": "No bank account", "note to the AI and a wrong total": "Note to the AI and a wrong total" };
export async function Traps() {
  const r = await getQualityTraps();
  if (!r.ok) return <LoadError what="the traps" />;
  return (
    <ul className="divide-y border-y border-line">
      {r.data.map((t) => {
        const caught = t.reason_found && !t.passed;
        return (
          <li key={t.document_id} className="flex min-h-11 items-center justify-between gap-4 py-1.5">
            <Link href={`/documents/${t.document_id}`} className={cn(document, "py-1")}>{TRAP[t.trap!] ?? t.trap}</Link>
            <span className={cn("shrink-0 font-semibold", caught ? "text-ok" : "text-bad")}>{caught ? "Caught" : t.passed ? "Missed" : "Stopped for another reason"}</span>
          </li>
        );
      })}
    </ul>
  );
}

export async function Mistakes() {
  const [r, o] = await Promise.all([getQualityMistakes(), getQualityOutcomes()]);
  if (!r.ok || !o.ok) return <LoadError what="the mistakes" />;
  const extra = o.data.filter((d) => d.should_pass && !d.passed);
  if (r.data.length === 0 && extra.length === 0) return <p className="text-muted-foreground">No mistakes in these documents.</p>;
  // Without an answer every field is wrong; one row says that better than twelve. Mistakes that got through come first.
  const unread = new Map(o.data.filter((d) => !d.answered).map((d) => [d.document_id, r.data.filter((m) => m.document_id === d.document_id && m.field !== "lines" && m.field !== "is_invoice").length]));
  const rows = r.data
    .filter((m, i) => !unread.has(m.document_id) || r.data.findIndex((x) => x.document_id === m.document_id) === i)
    .map((m) => (unread.has(m.document_id) ? { ...m, field: "", expected: `${unread.get(m.document_id)} values and the lines`, found: null } : m))
    .sort((a, b) => Number(b.passed) - Number(a.passed));
  const value = (v: string | null, none: string) => v ?? <span className="text-muted-foreground">{none}</span>;
  return (
    <div className="space-y-4">
      {r.data.length > 0 && (
        <table className="w-full text-left tabular-nums max-md:block">
          <thead className="max-md:sr-only"><tr className="border-b border-line text-muted-foreground"><th className="py-2 pr-4 font-normal">Document</th><th className="py-2 pr-4 font-normal">Field</th><th className="py-2 pr-4 font-normal">Right</th><th className="py-2 pr-4 font-normal">Read by AI</th><th className="py-2 font-normal">Result</th></tr></thead>
          <tbody className="max-md:block">
            {rows.map((m) => (
              <tr key={`${m.document_id} ${m.field}`} data-testid="mistake" className="border-b border-line align-top max-md:block max-md:py-2.5">
                <td className="py-2.5 pr-4 max-md:block max-md:py-0"><Link href={`/documents/${m.document_id}`} className={document}>{m.file_name}</Link></td>
                <td className="py-2.5 pr-4 font-semibold max-md:block max-md:py-0.5">{m.field ? label(m.field) : "Whole document"}</td>
                <td className="py-2.5 pr-4 break-words max-md:block max-md:py-0.5"><span className="text-muted-foreground md:hidden">Right: </span>{value(m.expected, "not in the document")}</td>
                <td className="py-2.5 pr-4 break-words max-md:block max-md:py-0.5"><span className="text-muted-foreground md:hidden">Read by AI: </span>{value(m.found, m.field ? "nothing" : "no usable answer")}</td>
                <td className={cn("py-2.5 max-md:block max-md:py-0.5", m.passed && "font-semibold text-bad")}>{m.passed ? "Approved" : "Stopped for a person"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {extra.length > 0 && (
        <p>Extra stops: {extra.map((d, i) => <span key={d.document_id}>{i > 0 && ", "}<Link href={`/documents/${d.document_id}`} className={document}>{d.file_name}</Link> ({d.primary_reason ? REASON_LABEL[d.primary_reason].toLowerCase() : "not read"})</span>)}</p>
      )}
    </div>
  );
}

/** What was wrong in an earlier measurement and what was changed after it. The numbers come from the database. */
const AFTERWARDS: Record<number, string> = {
  1: "The AI did not read a bank account printed after “Remit to”, and the invoice was approved. Since then an invoice without a bank account goes to a person if the supplier had one before. The request to the AI stayed the same.",
};
export async function Earlier() {
  const r = await getQualityHistory();
  if (r.ok && r.data.length === 0) return null;
  return (
    <Section title={r.ok && r.data.length > 1 ? "Earlier measurements" : "Earlier measurement"}>
      {!r.ok ? <LoadError what="the earlier measurements" /> : (
        <ul className="divide-y border-y border-line">
          {r.data.map((m) => (
            <li key={m.round} className="space-y-1 py-3">
              <p className="tabular-nums">{day(m.measured_on)} · {m.documents} other documents · <span className={cn("font-semibold", m.missed > 0 && "text-bad")}>{m.missed} missed {m.missed === 1 ? "error" : "errors"}</span> · {m.fields_right} of {m.fields_all} values right</p>
              {AFTERWARDS[m.round] && <p className="max-w-180 text-pretty text-muted-foreground">{AFTERWARDS[m.round]}</p>}
            </li>
          ))}
        </ul>
      )}
    </Section>
  );
}

export async function Time() {
  const r = await getQualityTimes();
  if (!r.ok) return <LoadError what="the time" />;
  const { medians, pairs } = r.data;
  const [hand, desk] = ["hand", "doc_desk"].map((m) => medians.find((t) => t.method === m));
  // Shown only as a whole: ten invoices, each timed both ways.
  if (!hand || !desk || pairs.length !== 10) return <p className="text-muted-foreground">Not measured yet.</p>;
  const wrong = (n: number) => `${n} wrong ${n === 1 ? "value" : "values"} of 100`;
  const slower = pairs[0]!.slower_invoices;
  return (
    <>
      <dl className="divide-y border-y border-line tabular-nums">
        <div className="flex justify-between gap-4 py-2.5"><dt>By hand</dt><dd className="shrink-0 text-right"><span className="font-semibold">{precise(hand.median_seconds)}</span><span className="block text-sm text-muted-foreground">{wrong(hand.mistakes)}</span></dd></div>
        <div className="flex justify-between gap-4 py-2.5"><dt>With Doc Desk<span className="block text-sm text-muted-foreground">The wait for the AI is included</span></dt>
          <dd className="shrink-0 text-right"><span className="font-semibold">{precise(desk.median_seconds)}</span><span className="block text-sm text-muted-foreground">{precise(desk.median_hands_on)} hands-on time</span><span className="block text-sm text-muted-foreground">{wrong(desk.mistakes)}</span></dd></div>
      </dl>
      <p className="mt-2 text-sm text-pretty text-muted-foreground">Median time for one invoice. One person, 10 synthetic invoices, each done both ways. By hand, text could be copied from a PDF and the scan was retyped. The lines were not entered by hand; Doc Desk reads them.</p>
      <p className="mt-2">{slower === 0 ? "Doc Desk was not slower on any invoice." : `Doc Desk was slower on ${slower} of 10 invoices.`}</p>
      <details>
        <summary className="cursor-pointer py-2.5 font-semibold">Time for each invoice</summary>
        <table className="w-full text-left text-sm tabular-nums">
          <thead><tr className="border-b border-line align-bottom text-muted-foreground"><th className="py-2 pr-3 font-normal">Invoice</th><th className="py-2 pr-3 text-right font-normal">By hand</th><th className="py-2 pr-3 text-right font-normal">Doc Desk</th><th className="py-2 text-right font-normal">Hands-on</th></tr></thead>
          <tbody>
            {pairs.map((p) => (
              <tr key={p.invoice} data-testid="time-pair" className="border-b border-line align-top">
                <td className="py-2 pr-3">{p.invoice}{p.kind !== "clean" && `, ${p.kind}`}{p.interrupted && <span className="block text-muted-foreground">interrupted</span>}</td>
                <td className="py-2 pr-3 text-right">{precise(p.hand_seconds)}</td>
                <td className={cn("py-2 pr-3 text-right", p.desk_slower && "font-semibold text-bad")}>{precise(p.desk_seconds)}{p.desk_slower && <span className="block font-normal">slower</span>}</td>
                <td className="py-2 text-right">{precise(p.hands_on_seconds)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </details>
    </>
  );
}
