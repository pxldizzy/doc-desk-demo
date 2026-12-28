import "server-only";
import { normalize, runChecks, type Facts, type Invoice } from "@/lib/invoice/checks";
import { COLUMN, EMPTY_INVOICE, corrected, difference, mixed, typedField, typedLine, type AiValues, type Change, type Edit } from "@/lib/invoice/review";
import { last4 } from "@/lib/format";
import { BUCKET, getAdmin } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/types";
import { bankHash } from "./bank";
import { pdfPages } from "./file";
import { keyFits } from "./key";
import { earlierAnswer } from "./process";
import { recordedAnswer, sharedFile } from "./shared-file";
import { today, uploadScope } from "./scope";

type Admin = ReturnType<typeof getAdmin>;
export type { Change } from "@/lib/invoice/review";
export type Outcome = "done" | "stale" | "decided" | "missing" | "confirm_bank" | "refused" | "key";
/** `guest` is set when a guest pressed the button: then only their own copies exist. */
export type Press = { id: string; version: number; request: string; actor: string; guest?: boolean };
const guestOf = (p: Press) => (p.guest ? p.actor : null);

async function load(db: Admin, id: string, guest: string | null) {
  const query = db.from("documents").select(`
    id, scope, status, version, file_hash, file_path, shared_file, recorded_on, mime_type,
    invoices ( invoice_number, issue_date, due_date, currency, subtotal, tax, total, bank_account, supplier_name, supplier_tax_id, quotes, ai_values,
      line_items ( position, description, quantity, unit_price, amount ) ),
    checks!checks_document_id_fkey ( code, result )`).eq("id", id);
  const { data, error } = await (guest ? query.eq("scope", "guest").eq("guest_id", guest) : query.eq("scope", uploadScope())).maybeSingle();
  if (error) throw new Error(`documents: ${error.code}`);
  if (!data) return null;
  let invoice: Invoice | null = null;
  if (data.invoices) {
    const { line_items, ai_values, quotes, ...values } = data.invoices;
    void ai_values;
    invoice = { ...values, quotes: quotes as Invoice["quotes"], lines: line_items.toSorted((a, b) => a.position - b.position).map(({ description, quantity, unit_price, amount }) => ({ description, quantity, unit_price, amount })) };
  }
  return { ...data, invoice, ai: (data.invoices?.ai_values ?? null) as AiValues | null };
}
type Loaded = NonNullable<Awaited<ReturnType<typeof load>>>;

const answerFor = (db: Admin, doc: Loaded) => (doc.shared_file ? recordedAnswer(doc.shared_file) : earlierAnswer(db, doc.file_hash));
const parts = (i: Invoice | null) => (i ?? {}) as unknown as Json;

/** Runs the same eleven checks on the current values. Null when there is nothing to check them with. */
async function evaluate(db: Admin, doc: Loaded, invoice: Invoice | null, ai: AiValues | null) {
  const { data: settings, error } = await db.from("app_settings").select("timezone, high_amount_limits, bank_key_check").single();
  if (error) throw new Error(`settings: ${error.code}`);
  if (!keyFits(settings.bank_key_check)) return "key" as const;
  const facts = await db.rpc("facts_for", { p_id: doc.id, i: parts(invoice) });
  if (facts.error) throw new Error(`facts_for: ${facts.error.code}`);
  const answer = await answerFor(db, doc);
  if (!invoice && !answer) return null;

  const own = invoice ? corrected(invoice, ai) : undefined;
  // Every quote was found when the document was read, and correcting a value only takes quotes away: no need to open the file again.
  const before = ai ? ai.quote_check : doc.checks.find((c) => c.code === "quote_not_found")?.result;
  let pages: string[] | null | "as before" = "as before";
  if (before !== "pass") {
    pages = null;
    if (doc.mime_type === "application/pdf" && doc.shared_file) pages = await pdfPages(await sharedFile(doc.shared_file));
    else if (doc.mime_type === "application/pdf" && doc.file_path) {
      const file = await db.storage.from(BUCKET).download(doc.file_path);
      if (file.error) throw new Error("the file could not be opened");
      pages = await pdfPages(new Uint8Array(await file.data.arrayBuffer()));
    }
  }
  const result = runChecks(invoice ? mixed(invoice, answer, own!) : answer!, invoice, {
    pages, own, facts: facts.data as unknown as Facts, today: doc.recorded_on ?? today(settings.timezone),
    limits: settings.high_amount_limits as Record<string, number>, hash: (account) => bankHash(account, process.env.BANK_HASH_KEY ?? ""),
  });
  return { facts: facts.data!, result: result as unknown as Json };
}

/** Repeats the work while other documents keep changing what is known. */
async function settle<T extends string>(run: () => Promise<T | "changed">): Promise<T> {
  for (let round = 0; round < 5; round++) {
    const r = await run();
    if (r !== "changed") return r as T;
  }
  throw new Error("the facts kept changing");
}

/** Checks a waiting document again on fresh facts. "done" means that something is different now. */
export async function refresh(id: string, guest: string | null = null): Promise<"done" | "same" | "stale" | "key"> {
  const db = getAdmin();
  return settle(async () => {
    const doc = await load(db, id, guest);
    if (!doc || doc.status !== "needs_review") return "stale";
    const checked = await evaluate(db, doc, doc.invoice, doc.ai);
    if (checked === "key") return "key";
    if (!checked) return "same";
    const { data, error } = await db.rpc("refresh_checks", { p_id: id, p_version: doc.version, p_invoice: parts(doc.invoice), p_result: checked.result, p_facts: checked.facts });
    if (error) throw new Error(`refresh_checks: ${error.code}`);
    return data as "done" | "same" | "stale" | "changed";
  });
}
/** Other waiting invoices of this supplier: what is known about it has just changed. They stay in the queue. */
export async function refreshRelatives(id: string, guest: string | null = null) {
  const { data, error } = await getAdmin().rpc("waiting_relatives", { p_id: id });
  if (error) return console.error(`[review] waiting_relatives: ${error.code}`);
  for (const other of data) {
    try { await refresh(other, guest); } catch (e) { console.error(`[review] ${other}: ${e instanceof Error ? e.message.slice(0, 80) : "unknown error"}`); }
  }
}

async function answered(db: Admin, p: Press): Promise<boolean> {
  const { data } = await db.from("review_actions").select("request_id").eq("request_id", p.request).eq("document_id", p.id).maybeSingle();
  return Boolean(data);
}
const args = (p: Press) => ({ p_id: p.id, p_version: p.version, p_request: p.request, p_actor: p.actor });

export async function correct(p: Press, change: Change): Promise<{ outcome: Outcome } | { problem: string; line?: number }> {
  const db = getAdmin();
  let problem: { problem: string; line?: number } | null = null;
  const outcome = await settle<Outcome>(async () => {
    const doc = await load(db, p.id, guestOf(p));
    if (!doc) return "refused";
    if (await answered(db, p)) return "done";
    if (doc.status !== "needs_review") return "decided";
    if (doc.version !== p.version) return "stale";

    let [before, after, ai] = [doc.invoice ?? EMPTY_INVOICE, doc.invoice ?? EMPTY_INVOICE, doc.ai];
    let edits: Edit[];
    let aiValues: Json | undefined;
    if (change.kind === "invoice") {
      if (doc.invoice) return "stale";
      const answer = await answerFor(db, doc);
      before = after = (answer && normalize({ ...answer, is_invoice: true })) ?? EMPTY_INVOICE;
      ai = { ...Object.fromEntries(Object.entries(COLUMN).map(([f, c]) => [f, after[c]])), lines: after.lines };
      aiValues = ai as unknown as Json;
      edits = [{ field: "is_invoice", line: null, old: "no", new: "yes" }];
    } else {
      if (!doc.invoice) return "refused";
      if (change.kind === "field") {
        const typed = typedField(change.field, change.value);
        if ("problem" in typed) { problem = typed; return "done"; }
        after = { ...before, [COLUMN[change.field]]: typed.value };
      } else {
        const lines = [];
        for (const [i, raw] of change.lines.entries()) {
          const typed = typedLine(raw);
          if ("problem" in typed) { problem = { problem: `Line ${i + 1}. ${typed.problem}`, line: i }; return "done"; }
          lines.push(typed.value);
        }
        after = { ...before, lines };
      }
      edits = difference(before, after);
      if (edits.length === 0) return "done"; // the same value was typed
      ai ??= { ...Object.fromEntries(Object.entries(COLUMN).map(([f, c]) => [f, before[c]])), lines: before.lines,
        quote_check: doc.checks.find((c) => c.code === "quote_not_found")?.result };
    }
    const checked = await evaluate(db, doc, after, ai);
    if (checked === "key") return "key";
    if (!checked) return "refused";
    const saved = await db.rpc("save_correction", { ...args(p), p_edits: edits as unknown as Json, p_result: checked.result, p_facts: checked.facts,
      p_invoice: { ...after, ...(aiValues !== undefined && { ai_values: aiValues }) } as unknown as Json });
    if (saved.error) throw new Error(`save_correction: ${saved.error.code}`);
    return saved.data as Outcome | "changed";
  });
  return problem ?? { outcome };
}

export async function approve(p: Press, bankConfirmed: boolean): Promise<Outcome> {
  const db = getAdmin();
  const outcome = await settle<Outcome>(async () => {
    const doc = await load(db, p.id, guestOf(p));
    if (!doc) return "refused";
    // Asked after loading: a twin of this press may have been answered a moment ago.
    if (await answered(db, p)) return "done";
    if (doc.status !== "needs_review") return "decided";
    if (doc.version !== p.version) return "stale";
    if (!doc.invoice) return "missing";
    // The person must decide on what is true now, so the checks run once more. Anything new is shown first.
    const fresh = await refresh(p.id, guestOf(p));
    if (fresh === "key") return "key";
    if (fresh === "stale") return "changed"; // someone was faster: look again at what they did
    if (fresh !== "same") return "stale";
    const facts = await db.rpc("facts_for", { p_id: p.id, i: parts(doc.invoice) });
    if (facts.error) throw new Error(`facts_for: ${facts.error.code}`);
    const bank = doc.invoice.bank_account;
    const call = { ...args(p), p_invoice: parts(doc.invoice), p_facts: facts.data!, p_bank_confirmed: bankConfirmed,
      p_bank_hash: bank ? bankHash(bank, process.env.BANK_HASH_KEY!) : null, p_bank_last4: last4(bank) };
    // The generated types do not know that these arguments may be null.
    const { data, error } = await db.rpc("approve_document", call as { [K in keyof typeof call]: NonNullable<(typeof call)[K]> });
    if (error) throw new Error(`approve_document: ${error.code}`);
    return data as Outcome | "changed";
  });
  if (outcome === "done") await refreshRelatives(p.id, guestOf(p));
  return outcome;
}

export async function reject(p: Press, reason: string): Promise<Outcome> {
  const { data, error } = await getAdmin().rpc("reject_document", { ...args(p), p_reason: reason });
  if (error) throw new Error(`reject_document: ${error.code}`);
  if (data === "done") await refreshRelatives(p.id, guestOf(p));
  return data as Outcome;
}

export async function reopen(p: Press): Promise<Outcome> {
  const { data, error } = await getAdmin().rpc("reopen_document", args(p));
  if (error) throw new Error(`reopen_document: ${error.code}`);
  if (data === "done") {
    // The decision is already taken back; checks that fail to run now run again before the next approval.
    await refresh(p.id, guestOf(p)).catch((e) => console.error(`[review] ${p.id}: ${e instanceof Error ? e.message.slice(0, 80) : "unknown error"}`));
    await refreshRelatives(p.id, guestOf(p));
  }
  return data as Outcome;
}
