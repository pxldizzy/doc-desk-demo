"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useState } from "react";
import { decide, saveCorrection } from "@/app/(app)/documents/[id]/actions";
import { Button, buttonVariants } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { Change } from "@/lib/invoice/review";
import type { FieldName } from "@/lib/invoice/schema";
import { cn } from "@/lib/utils";
import { Dialog } from "./dialog";
import { FieldRow, LinesRow, type FieldView, type LinesView } from "./fields";
import { usePress } from "./press";
import { ShortcutsButton, useKeys, useShortcutsOn } from "./shortcuts";
import { Viewer, type Focus } from "./viewer";

type Props = {
  id: string; version: number; title: string; total: string; fileName: string;
  position: number | null; count: number; previous: string | null; next: string | null;
  fields: FieldView[] | null; lines: LinesView; failed: string[]; missing: string[];
  bank: { known: string | null; now: string | null } | null;
  heading: React.ReactNode; reason: React.ReactNode; checks: React.ReactNode; checkCount: number; history: React.ReactNode;
};
const REJECT = ["Duplicate invoice", "Not an invoice", "The amounts are wrong", "The supplier did not confirm the bank account", "We did not order this"];
const OTHER = "Another reason";
const summary = "flex min-h-11 cursor-pointer list-none items-center gap-2 py-1 font-semibold before:text-muted-foreground before:content-['▸'] [[open]>&]:before:content-['▾'] [&::-webkit-details-marker]:hidden";

export function ReviewScreen(p: Props) {
  const router = useRouter();
  const { pending, start, failure, setFailure, press } = usePress();
  const [tab, setTab] = useState<"fields" | "document">("fields");
  const [focus, setFocus] = useState<Focus | null>(null);
  const [editing, setEditing] = useState<FieldName | "lines" | null>(null);
  const [dialog, setDialog] = useState<"approve" | "bank" | "reject" | null>(null);
  const [confirmed, setConfirmed] = useState(false);
  const [reason, setReason] = useState("");
  const [other, setOther] = useState("");
  const [settled, setSettled] = useState(false);
  const [said, setSaid] = useState("");
  const onSettled = useCallback(() => setSettled(true), []);
  const keysOn = useShortcutsOn();

  const showQuote = (page: number, quote: string) => { setFocus((f) => ({ page, quote, press: (f?.press ?? 0) + 1 })); setTab("document"); };
  const save = (change: Change) => press(`edit ${p.version} ${JSON.stringify(change)}`, (request) => saveCorrection({ id: p.id, version: p.version, request, change }), () => { setEditing(null); setSaid("Saved. The checks ran again."); });
  const approve = (bankConfirmed: boolean) => press(`approve ${p.version} ${bankConfirmed}`, (request) => decide({ id: p.id, version: p.version, request, decision: { kind: "approve", bankConfirmed } }));
  const reject = () => press(`reject ${p.version} ${reason} ${other}`, (request) => decide({ id: p.id, version: p.version, request, decision: { kind: "reject", reason: reason === OTHER ? other : reason } }));

  /** What has to be done before Approve; null when nothing is in the way. */
  const obstacle = () => (editing ? "Save or cancel the correction first."
    : !p.fields ? "This document has no invoice data. Press “It is an invoice” to fill it in, or reject it."
    : p.missing.length ? `Fill in first: ${p.missing.join(", ")}.` : null);
  const ask = (byKey: boolean) => {
    const stop = obstacle();
    setFailure(stop ? { error: stop } : null);
    if (stop) return;
    setConfirmed(false);
    if (p.bank) setDialog("bank"); else if (byKey) setDialog("approve"); else approve(false);
  };
  const askReject = () => {
    setFailure(editing ? { error: "Save or cancel the correction first." } : null);
    if (!editing) { setReason(""); setOther(""); setDialog("reject"); }
  };
  const go = (id: string | null) => { if (id) start(() => router.push(`/documents/${id}`)); };
  // Nothing is decided by a key until the document itself is on the screen.
  useKeys({ KeyA: () => ask(true), KeyR: askReject, KeyJ: () => go(p.next), KeyK: () => go(p.previous) }, settled && !pending && !dialog && !editing);

  const close = () => { if (!pending) { setDialog(null); setFailure(null); } };
  const rows = (list: FieldView[]) => list.map((f) => (
    <FieldRow key={f.name} field={f} editing={editing === f.name} pending={pending} failure={editing === f.name ? failure : null} onQuote={showQuote}
      onEdit={() => { setFailure(null); setSaid(""); setEditing(f.name); }} onCancel={() => { setFailure(null); setEditing(null); }} onSave={(value) => save({ kind: "field", field: f.name, value })} />
  ));
  const lines = (
    <LinesRow lines={p.lines} editing={editing === "lines"} pending={pending} failure={editing === "lines" ? failure : null}
      onEdit={() => { setFailure(null); setSaid(""); setEditing("lines"); }} onCancel={() => { setFailure(null); setEditing(null); }} onSave={(l) => save({ kind: "lines", lines: l })} />
  );
  const look = p.fields?.filter((f) => f.look) ?? [];
  const fine = p.fields?.filter((f) => !f.look) ?? [];
  // Once every check passes, what is left on top is only what a person has corrected.
  const lookTitle = p.failed.length === 0 && p.missing.length === 0 ? "Corrected fields" : "Needs attention";
  const nothing = look.length === 0 && !p.lines.look;
  const step = cn(buttonVariants({ variant: "outline" }), "h-11 px-3 text-[15px]");
  const alert = failure && !dialog && !editing && (
    <div role="alert" className="mb-2 flex flex-wrap items-center gap-x-3 gap-y-2 text-bad"><span className="text-pretty">{failure.error}</span>
      {failure.decided && <Button variant="outline" className="h-11 px-3" onClick={() => { setFailure(null); router.refresh(); }}>Show the result</Button>}</div>
  );
  const hint = (key: string) => keysOn && <kbd aria-hidden className="ml-1.5 hidden rounded border border-current/40 px-1.5 font-sans text-sm font-normal lg:inline">{key}</kbd>;
  const problem = failure && <p role="alert" className="mt-3 text-pretty text-bad">{failure.error}</p>;

  return (
    <div className="[&_:is(a,button,input,select,summary)]:scroll-mb-32">
      <nav aria-label="Waiting documents" className="mb-3 flex flex-wrap items-center gap-2">
        <Link href="/queue" className="mr-2 inline-flex min-h-11 items-center text-primary underline-offset-2 hover:underline">← Queue</Link>
        {p.position && <span className="mr-auto tabular-nums lg:mr-2">{p.position} of {p.count}</span>}
        {p.previous && <Link href={`/documents/${p.previous}`} aria-keyshortcuts={keysOn ? "K" : undefined} className={step}>Previous{hint("K")}</Link>}
        {p.next && <Link href={`/documents/${p.next}`} aria-keyshortcuts={keysOn ? "J" : undefined} className={cn(step, "max-lg:hidden")}>Skip{hint("J")}</Link>}
        <span className="lg:ml-auto"><ShortcutsButton /></span>
      </nav>
      <p role="status" className="sr-only">{said}</p>
      <div className="lg:grid lg:grid-cols-2 lg:gap-10">
        <div className="lg:hidden">
          {p.heading}
          <div className="mt-3">{p.reason}</div>
          <div role="group" aria-label="What to show" className="my-4 grid grid-cols-2 rounded-lg border border-[#aab0c6]">
            {(["fields", "document"] as const).map((t) => (
              <button key={t} type="button" aria-pressed={tab === t} onClick={() => setTab(t)}
                className={cn("min-h-11 first:rounded-l-[7px] last:rounded-r-[7px]", tab === t ? "bg-primary font-semibold text-primary-foreground" : "text-primary")}>{t === "fields" ? "Fields" : "Document"}</button>
            ))}
          </div>
        </div>
        <div className={cn("lg:sticky lg:top-4 lg:h-[calc(100vh-2rem)]", tab !== "document" && "max-lg:hidden")}>
          <Viewer id={p.id} fileName={p.fileName} focus={focus} onSettled={onSettled} />
        </div>
        <div className="flex min-w-0 flex-col">
          <div className={cn("space-y-5", tab !== "fields" && "max-lg:hidden")}>
            <div className="max-lg:hidden">{p.heading}<div className="mt-4">{p.reason}</div></div>
            {!p.fields ? (
              <div className="space-y-3"><p>No invoice data was taken from this document, because it does not look like an invoice.</p>
                <Button variant="outline" className="h-11 px-4 text-[15px]" disabled={pending} onClick={() => save({ kind: "invoice" })}>{pending ? "Checking…" : "It is an invoice"}</Button></div>
            ) : nothing ? (
              <section aria-label="Fields"><h2 className="mb-1 text-lg font-semibold">Fields</h2><ul className="divide-y border-y">{rows(fine)}{lines}</ul></section>
            ) : (
              <>
                <section aria-label={lookTitle}><h2 className="mb-1 text-lg font-semibold">{lookTitle}</h2><ul className="divide-y border-y">{rows(look)}{p.lines.look && lines}</ul></section>
                {(fine.length > 0 || !p.lines.look) && <details><summary className={summary}>Looks fine ({fine.length + (p.lines.look ? 0 : 1)})</summary><ul className="divide-y border-y">{rows(fine)}{!p.lines.look && lines}</ul></details>}
              </>
            )}
            <details><summary className={summary}>Checks ({p.checkCount})</summary>{p.checks}</details>
            <details><summary className={summary}>History</summary>{p.history}</details>
          </div>
          <div data-testid="decision" className="sticky bottom-0 z-[1] mt-auto border-t border-line bg-background py-3 max-lg:-mx-4 max-lg:mt-4 max-lg:px-4">
            {alert}
            <div className="flex gap-2">
              <Button className="h-12 flex-1 px-4 text-base font-semibold lg:flex-none lg:px-7" aria-keyshortcuts={keysOn ? "A" : undefined} disabled={pending} onClick={() => ask(false)}>{pending ? "Working…" : "Approve"}{hint("A")}</Button>
              <Button variant="outline" className="h-12 flex-1 px-4 text-base font-semibold lg:flex-none lg:px-7" aria-keyshortcuts={keysOn ? "R" : undefined} disabled={pending} onClick={askReject}>Reject{hint("R")}</Button>
              {p.next && <Link href={`/documents/${p.next}`} className={cn(buttonVariants({ variant: "outline" }), "h-12 px-4 text-base lg:hidden")}>Skip</Link>}
            </div>
          </div>
        </div>
      </div>

      {dialog === "approve" && (
        <Dialog title="Approve this invoice?" onClose={close}>
          <p className="mt-2 text-lg break-words">{p.title}<span className="block font-semibold tabular-nums">{p.total}</span></p>
          {p.failed.length > 0 && <p className="mt-2">Checks that failed: {p.failed.join(", ")}. This will be written in the history.</p>}
          {problem}
          <div className="mt-5 flex gap-2">
            <Button autoFocus className="h-11 px-5 text-base font-semibold" disabled={pending} onClick={() => approve(false)}>{pending ? "Approving…" : "Approve"}</Button>
            <Button variant="outline" className="h-11 px-5 text-base" disabled={pending} onClick={close}>Cancel</Button>
          </div>
        </Dialog>
      )}
      {dialog === "bank" && (
        <Dialog title="The bank account is new" onClose={close}>
          <p className="mt-2 break-words">{p.title}, <span className="tabular-nums">{p.total}</span></p>
          <dl className="mt-3 grid grid-cols-2 gap-3 text-[17px] tabular-nums">
            <div><dt className="text-sm text-muted-foreground">Known accounts</dt><dd className="font-medium">{p.bank?.known ? `ends in ${p.bank.known}` : "none"}</dd></div>
            <div><dt className="text-sm text-muted-foreground">This invoice</dt><dd className="font-semibold text-bad">{p.bank?.now ? `ends in ${p.bank.now}` : "see the document"}</dd></div>
          </dl>
          <p className="mt-3 text-pretty">Call the supplier on a number you already had, not on the one in this invoice.</p>
          {p.failed.length > 1 && <p className="mt-3">Checks that failed: {p.failed.join(", ")}. This will be written in the history.</p>}
          <label className="mt-2 flex min-h-11 items-center gap-3"><input type="checkbox" autoFocus className="size-5 shrink-0 accent-primary" checked={confirmed} onChange={(e) => setConfirmed(e.target.checked)} />I confirmed this account with the supplier</label>
          {problem}
          <div className="mt-4 flex gap-2">
            <Button className="h-11 px-5 text-base font-semibold" disabled={pending || !confirmed} onClick={() => approve(true)}>{pending ? "Approving…" : "Approve"}</Button>
            <Button variant="outline" className="h-11 px-5 text-base" disabled={pending} onClick={close}>Cancel</Button>
          </div>
        </Dialog>
      )}
      {dialog === "reject" && (
        <Dialog title="Reject this invoice?" onClose={close}>
          <form onSubmit={(e) => { e.preventDefault(); reject(); }}>
            <p className="mt-2 break-words">{p.title}, <span className="tabular-nums">{p.total}</span></p>
            <label htmlFor="reject-reason" className="mt-3 block font-medium">Reason</label>
            <select id="reject-reason" autoFocus required value={reason} onChange={(e) => setReason(e.target.value)} className="mt-1 h-11 w-full rounded-lg border border-input bg-background px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50">
              <option value="">Choose a reason</option>
              {[...REJECT, OTHER].map((r) => <option key={r}>{r}</option>)}
            </select>
            {reason === OTHER && <><label htmlFor="reject-other" className="mt-3 block font-medium">Your reason</label><Input id="reject-other" required maxLength={300} value={other} onChange={(e) => setOther(e.target.value)} className="mt-1 h-11" /></>}
            {problem}
            <div className="mt-5 flex gap-2">
              <Button type="submit" className="h-11 px-5 text-base font-semibold" disabled={pending}>{pending ? "Rejecting…" : "Reject"}</Button>
              <Button type="button" variant="outline" className="h-11 px-5 text-base" disabled={pending} onClick={close}>Cancel</Button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  );
}
