import Link from "next/link";
import { getNames } from "@/lib/data";
import { REASONS, type Reason } from "@/lib/filters";
import { REASON_LABEL, STATUS, day, plural, type Status } from "@/lib/format";
import { FIELD_LABEL } from "@/lib/invoice/review";
import type { FieldName } from "@/lib/invoice/schema";
import type { Json } from "@/lib/supabase/types";

type Event = { id: number; from_status: Status | null; to_status: Status; actor_label: string; message: string | null; details: Json; created_at: string };
type FieldEdit = { id: number; field: string; line: number | null; old_value: string | null; new_value: string | null; actor_label: string; created_at: string };
type Details = { failed: Reason[]; bank_confirmed: boolean; forgotten: string[]; passed: string[] };

export function details(raw: Json): Details {
  const d = (typeof raw === "object" && raw !== null && !Array.isArray(raw) ? raw : {}) as Record<string, unknown>;
  const texts = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  return { failed: texts(d.failed).filter((c): c is Reason => (REASONS as readonly string[]).includes(c)), bank_confirmed: d.bank_confirmed === true, forgotten: texts(d.forgotten), passed: texts(d.passed) };
}
const returned = (e: Event) => e.to_status === "needs_review" && ["approved", "rejected", "auto_approved"].includes(e.from_status ?? "");

/** Invoices that went through on their own because of an approval that was taken back later. */
export async function Passed({ ids }: { ids: string[] }) {
  if (ids.length === 0) return null;
  const names = await getNames(ids);
  const of = (id: string) => (names.ok ? names.data.find((n) => n.id === id) : undefined);
  return (
    <div>
      <p>{plural(ids.length, "invoice")} passed on {ids.length === 1 ? "its" : "their"} own because of that approval. Look at {ids.length === 1 ? "it" : "them"} once more:</p>
      <ul>{ids.map((id) => <li key={id}><Link href={`/documents/${id}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-2">{of(id) ? `${of(id)!.supplier_name ?? of(id)!.file_name}, ${of(id)!.invoice_number ?? "no number"}` : "Open the document"}</Link></li>)}</ul>
    </div>
  );
}

function editText(e: FieldEdit): string {
  if (e.field === "is_invoice") return "Marked as an invoice";
  const show = (v: string | null) => (v === null ? "empty" : e.field.endsWith("_date") ? day(v) : ["subtotal", "tax", "total"].includes(e.field) ? Number(v).toLocaleString("en-US", { minimumFractionDigits: 2 }) : v);
  if (e.field === "line") return e.old_value === null ? `Line ${e.line} added: ${e.new_value}` : e.new_value === null ? `Line ${e.line} removed: ${e.old_value}` : `Line ${e.line}: ${e.old_value} → ${e.new_value}`;
  return `${FIELD_LABEL[e.field as FieldName] ?? e.field}: ${show(e.old_value)} → ${show(e.new_value)}`;
}

/** Decisions and corrections in one list, in the order they happened. */
export function History({ events, edits, when }: { events: Event[]; edits: FieldEdit[]; when: (t: string) => string }) {
  const rows = [
    ...events.map((e) => {
      const d = details(e.details);
      return { key: `e${e.id}`, id: e.id, at: e.created_at, title: returned(e) ? "Returned to review" : e.from_status ? STATUS[e.to_status].label : "Received", actor: e.actor_label, notes: [
        e.message, d.failed.length ? `Approved with failed checks: ${d.failed.map((c) => REASON_LABEL[c]).join(", ")}` : null,
        d.bank_confirmed ? "The new bank account was confirmed with the supplier" : null,
        d.forgotten.includes("supplier") ? "The supplier is not known any more" : d.forgotten.includes("account") ? "The new bank account is not known any more" : null,
        d.passed.length ? `${plural(d.passed.length, "invoice")} had passed because of the approval` : null,
      ] };
    }),
    ...edits.map((e) => ({ key: `f${e.id}`, id: e.id, at: e.created_at, title: "Corrected", actor: e.actor_label, notes: [editText(e)] })),
  ].toSorted((a, b) => Date.parse(a.at) - Date.parse(b.at) || a.id - b.id);
  return (
    <ol className="divide-y border-y">
      {rows.map((r) => (
        <li key={r.key} className="flex flex-col gap-x-4 gap-y-0.5 py-2 sm:flex-row">
          <time dateTime={r.at} className="w-44 shrink-0 text-muted-foreground tabular-nums">{when(r.at)}</time>
          <span className="min-w-0 break-words"><span className="font-medium">{r.title}</span> · {r.actor}
            {r.notes.filter(Boolean).map((n) => <span key={n} className="block text-muted-foreground">{n}</span>)}</span>
        </li>
      ))}
    </ol>
  );
}
