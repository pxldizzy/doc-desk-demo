"use client";

import { useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { RawLine } from "@/lib/invoice/review";
import type { FieldName } from "@/lib/invoice/schema";
import { cn } from "@/lib/utils";
import type { Failure } from "./press";

export type FieldView = { name: FieldName; label: string; raw: string; shown: string; missing: boolean; look: boolean; own: boolean; ai: string; quote: string | null; page: number | null };
export type LinesView = { rows: { description: string; formula: string; amount: string; raw: RawLine }[]; look: boolean; own: boolean };
type Quote = (page: number, quote: string) => void;

const edit = "h-11 px-3 text-[15px] lg:h-9";
const QuoteLine = ({ field: f, onQuote }: { field: FieldView; onQuote: Quote }) => f.quote && (
  <button type="button" onClick={() => onQuote(f.page ?? 1, f.quote!)} className="flex min-h-11 w-full items-center gap-2 py-1 text-left text-muted-foreground hover:text-primary lg:min-h-8">
    <span className="min-w-0 break-words">“{f.quote}”</span><span className="shrink-0 underline underline-offset-2">page {f.page ?? 1}</span>
  </button>
);

type RowProps = { field: FieldView; editing: boolean; pending: boolean; failure: Failure | null; onEdit: () => void; onCancel: () => void; onSave: (value: string) => void; onQuote: Quote };
export function FieldRow({ field: f, editing, pending, failure, onEdit, onCancel, onSave, onQuote }: RowProps) {
  const [value, setValue] = useState(f.raw);
  const button = useRef<HTMLButtonElement>(null);
  const was = useRef(editing);
  // After Save or Cancel the focus returns to where it was.
  useEffect(() => { if (was.current && !editing) button.current?.focus(); was.current = editing; }, [editing]);
  const id = `field-${f.name}`;
  return (
    <li data-testid={id} className="py-2.5">
      {editing ? (
        <form onSubmit={(e) => { e.preventDefault(); onSave(value); }} onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}>
          <label htmlFor={id} className="font-medium">{f.label}</label>
          <div className="mt-1 flex flex-wrap gap-2">
            <Input id={id} autoFocus autoComplete="off" maxLength={200} value={value} onChange={(e) => setValue(e.target.value)} className="h-11 min-w-40 flex-1"
              type={f.name.endsWith("_date") ? "date" : "text"} inputMode={["subtotal", "tax", "total"].includes(f.name) ? "decimal" : undefined}
              aria-invalid={Boolean(failure)} aria-describedby={failure ? `${id}-problem` : undefined} />
            <Button type="submit" className="h-11 px-4 text-[15px]" disabled={pending}>{pending ? "Checking…" : "Save"}</Button>
            <Button type="button" variant="outline" className="h-11 px-4 text-[15px]" disabled={pending} onClick={onCancel}>Cancel</Button>
          </div>
          {failure && <p id={`${id}-problem`} role="alert" className="mt-1.5 text-bad">{failure.error}</p>}
          {f.own && <p className="mt-1 text-muted-foreground">AI read: {f.ai}</p>}
          <QuoteLine field={f} onQuote={onQuote} />
        </form>
      ) : (
        <>
          <div className="flex items-start justify-between gap-3">
            <div className="grid min-w-0 flex-1 gap-x-4 sm:grid-cols-[9rem_minmax(0,1fr)]">
              <span className="text-muted-foreground">{f.label}</span>
              <span className={cn("min-w-0 font-medium break-words tabular-nums", f.missing && "text-bad")}>{f.shown}{f.own && <span className="ml-2 font-normal whitespace-nowrap text-ok">Corrected by you</span>}</span>
            </div>
            <Button ref={button} variant="outline" className={edit} onClick={() => { setValue(f.raw); onEdit(); }}>Edit<span className="sr-only"> {f.label}</span></Button>
          </div>
          {f.own && <p className="text-muted-foreground">AI read: {f.ai}</p>}
          <QuoteLine field={f} onQuote={onQuote} />
        </>
      )}
    </li>
  );
}

const PARTS = [["quantity", "Quantity"], ["unit_price", "Price"], ["amount", "Amount"]] as const;
type LinesProps = { lines: LinesView; editing: boolean; pending: boolean; failure: Failure | null; onEdit: () => void; onCancel: () => void; onSave: (lines: RawLine[]) => void };
export function LinesRow({ lines, editing, pending, failure, onEdit, onCancel, onSave }: LinesProps) {
  const [rows, setRows] = useState<(RawLine & { key: number })[]>([]);
  const count = useRef(0);
  const keyed = (l: RawLine) => ({ ...l, key: ++count.current });
  const button = useRef<HTMLButtonElement>(null);
  const was = useRef(editing);
  useEffect(() => { if (was.current && !editing) button.current?.focus(); was.current = editing; }, [editing]);
  const set = (key: number, part: Partial<RawLine>) => setRows(rows.map((r) => (r.key === key ? { ...r, ...part } : r)));
  if (!editing) {
    return (
      <li data-testid="field-lines" className="py-2.5">
        <div className="flex items-start justify-between gap-3">
          <span className="text-muted-foreground">Lines{lines.own && <span className="ml-2 text-ok">Corrected by you</span>}</span>
          <Button ref={button} variant="outline" className={edit} onClick={() => { setRows(lines.rows.map((l) => keyed(l.raw))); onEdit(); }}>Edit<span className="sr-only"> lines</span></Button>
        </div>
        {lines.rows.length === 0 ? <p>No lines were read.</p> : (
          <ul className="mt-1 space-y-1.5 tabular-nums">
            {lines.rows.map((l, i) => <li key={i} className="flex justify-between gap-4"><span className="min-w-0 break-words">{l.description}<span className="block text-muted-foreground">{l.formula}</span></span><span className="shrink-0 font-medium">{l.amount}</span></li>)}
          </ul>
        )}
      </li>
    );
  }
  return (
    <li data-testid="field-lines" className="py-2.5">
      <form onSubmit={(e) => { e.preventDefault(); onSave(rows.map(({ description, quantity, unit_price, amount }) => ({ description, quantity, unit_price, amount }))); }} onKeyDown={(e) => { if (e.key === "Escape") onCancel(); }}>
        <p className="font-medium">Lines</p>
        <ol className="mt-1 space-y-4">
          {rows.map((r, i) => (
            <li key={r.key} className="grid grid-cols-3 gap-2">
              <Input aria-label={`Line ${i + 1}, description`} autoFocus={i === 0} maxLength={500} value={r.description} onChange={(e) => set(r.key, { description: e.target.value })} className="col-span-3 h-11" />
              {PARTS.map(([part, label]) => (
                <label key={part} className="min-w-0 text-sm text-muted-foreground">{label}
                  <Input aria-label={`Line ${i + 1}, ${label.toLowerCase()}`} inputMode="decimal" maxLength={40} value={r[part]} onChange={(e) => set(r.key, { [part]: e.target.value })} aria-invalid={failure?.line === i} className="h-11 text-foreground tabular-nums" />
                </label>
              ))}
              <Button type="button" variant="outline" className="col-span-3 h-11 justify-self-start px-3 text-[15px]" onClick={() => setRows(rows.filter((x) => x.key !== r.key))}>Remove line {i + 1}</Button>
            </li>
          ))}
        </ol>
        {failure && <p role="alert" className="mt-2 text-bad">{failure.error}</p>}
        <div className="mt-3 flex flex-wrap gap-2">
          <Button type="submit" className="h-11 px-4 text-[15px]" disabled={pending}>{pending ? "Checking…" : "Save lines"}</Button>
          <Button type="button" variant="outline" className="h-11 px-4 text-[15px]" onClick={() => setRows([...rows, keyed({ description: "", quantity: "1", unit_price: "", amount: "" })])}>Add a line</Button>
          <Button type="button" variant="outline" className="h-11 px-4 text-[15px]" disabled={pending} onClick={onCancel}>Cancel</Button>
        </div>
      </form>
    </li>
  );
}
