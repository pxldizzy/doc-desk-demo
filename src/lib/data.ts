import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { PAGE_SIZE, type Period, type QueueFilters } from "./filters";
import { last4 } from "./format";
import { uploadScope } from "./pipeline/scope";
import { getScope } from "./scope";
import { getSupabase } from "./supabase/server";

type Outcome<T> = { ok: true; data: NonNullable<T> } | { ok: false };

/**
 * Runs one database request. A failure stays inside its own block on the page.
 * DOCDESK_TEST=1 (automated tests only) lets a cookie make chosen blocks slow, broken or empty.
 */
async function ask<T>(name: string, run: () => PromiseLike<{ data: T; error: unknown }>): Promise<Outcome<T>> {
  try {
    if (process.env.DOCDESK_TEST === "1") {
      const [mode, blocks = ""] = ((await cookies()).get("docdesk-test")?.value ?? "").split(":");
      if (blocks === "all" || blocks.split(".").includes(name)) {
        if (mode === "slow") await new Promise((r) => setTimeout(r, 4000));
        if (mode === "error") return { ok: false };
        if (mode === "empty") return { ok: true, data: (name === "waiting" ? { waiting: 0, oldest_age_seconds: null } : []) as NonNullable<T> };
      }
    }
    const { data, error } = await run();
    if (error || data === null || data === undefined) {
      const code = (error as { code?: string } | null)?.code ?? "no data";
      console.error(`[data] ${name} failed: ${code}`);
      return { ok: false };
    }
    return { ok: true, data };
  } catch (error) {
    console.error(`[data] ${name} failed: ${error instanceof Error ? error.name : "unknown"}`);
    return { ok: false };
  }
}

export const getSettings = cache(async () => {
  const db = await getSupabase();
  return ask("settings", () => db.from("app_settings").select("timezone, sample_now").single());
});

export const getWaiting = cache(async () => {
  const db = await getSupabase();
  return ask("waiting", async () => db.rpc("overview_waiting", { p_scope: await getScope() }).single());
});
export const getPeriod = cache(async (days: Period) => {
  const db = await getSupabase();
  return ask("period", async () => db.rpc("overview_period", { p_scope: await getScope(), p_days: days }).single());
});
export async function getPerDay(days: Period) {
  const db = await getSupabase();
  return ask("perday", async () => db.rpc("overview_per_day", { p_scope: await getScope(), p_days: days }));
}
/** Tells an empty group from one whose documents have no decision yet. */
export async function getAnyDocument() {
  const db = await getSupabase();
  const scope = await getScope();
  return ask("any", () => db.from("documents").select("id").eq("scope", scope).limit(1));
}
export async function getReasons() {
  const db = await getSupabase();
  return ask("reasons", async () => db.rpc("overview_reasons", { p_scope: await getScope() }));
}
export const REVIEW_ON_OVERVIEW = 8;
/** What a guest has already opened. The database shows only their own copies. */
export async function getDemoCopies() {
  const db = await getSupabase();
  return ask("demo", () => db.from("documents").select("id, shared_file, status").eq("scope", "guest"));
}
/** The same order as the Review tab: changed bank accounts first, then the oldest. */
export async function getReviewQueue() {
  const db = await getSupabase();
  const scope = await getScope();
  return ask("review", () => db.from("document_rows").select("*").eq("scope", scope).eq("status", "needs_review")
    .order("is_bank_change", { ascending: false }).order("received_at").order("id").limit(REVIEW_ON_OVERVIEW));
}
/** Dates and amounts of one document. Account numbers are cut to four characters before they leave the server. */
export const getReviewDetails = cache(async (id: string) => {
  const db = await getSupabase();
  return ask("details", async () => {
    const { data, error } = await db.from("documents")
      .select("suppliers ( supplier_accounts ( bank_last4, created_at ) ), invoices ( issue_date, currency, subtotal, tax, total, bank_account )").eq("id", id).single();
    if (error) return { data: null, error };
    const { bank_account, ...amounts } = data.invoices ?? { bank_account: null };
    return { data: { amounts: "total" in amounts ? amounts : null, knownBank: knownEndings(data.suppliers?.supplier_accounts), invoiceBank: last4(bank_account) }, error: null };
  });
});
export async function getLatest() {
  const db = await getSupabase();
  const scope = await getScope();
  return ask("latest", () => db.from("document_rows").select("*").eq("scope", scope)
    .order("received_at", { ascending: false }).order("id").limit(8));
}

/** "4821", or "4821 and 1838" once a second account was approved. */
export function knownEndings(accounts: { bank_last4: string | null; created_at: string }[] | undefined): string | null {
  const all = (accounts ?? []).toSorted((a, b) => a.created_at.localeCompare(b.created_at)).flatMap((a) => (a.bank_last4 ? [a.bank_last4] : []));
  return all.length ? all.join(" and ") : null;
}

export const queueArgs = async (f: QueueFilters) => ({
  p_scope: await getScope(), p_search: f.q || undefined, p_reason: f.reason ?? undefined,
  p_days: f.days ?? undefined, p_day: f.day ?? undefined, p_decided_only: f.decided,
});
export const getQueueCounts = cache(async (f: QueueFilters) => {
  const db = await getSupabase();
  const args = await queueArgs(f);
  return ask("counts", () => db.rpc("queue_counts", args).single());
});
export async function getQueueRows(f: QueueFilters) {
  const db = await getSupabase();
  const args = await queueArgs(f);
  return ask("rows", async () => {
    let query = db.rpc("queue_documents", args, { count: "exact" });
    if (f.tab === "review") {
      query = query.eq("status", "needs_review").order("is_bank_change", { ascending: false }).order("received_at");
    } else {
      if (f.tab !== "all") query = query.eq("status", f.tab);
      if (f.sort === "time") query = query.order("decision_seconds", { ascending: false, nullsFirst: false });
      query = query.order("received_at", { ascending: false });
    }
    const from = (f.page - 1) * PAGE_SIZE;
    const { data, error, count } = await query.order("id").range(from, from + PAGE_SIZE - 1);
    // A page past the end is an empty page, not a failure.
    if (error?.code === "PGRST103") return { data: { rows: [], total: 0 }, error: null };
    return { data: data && { rows: data, total: count ?? 0 }, error };
  });
}

export async function getDocument(id: string) {
  const db = await getSupabase();
  return ask("document", async () => {
    const { data, error } = await db.from("documents").select(`
      id, scope, status, version, source, file_name, file_path, shared_file, recorded_on, mime_type, primary_reason, reject_reason, received_at, decided_at, next_attempt_at, wait_reason,
      suppliers ( name, tax_id, supplier_accounts ( bank_last4, created_at ) ),
      invoices ( invoice_number, issue_date, due_date, currency, subtotal, tax, total, bank_account, supplier_name, supplier_tax_id, quotes, ai_values,
        line_items ( position, description, quantity, unit_price, amount ) ),
      checks!checks_document_id_fkey ( code, result, message, related_document_id ),
      events ( id, from_status, to_status, actor_label, message, details, created_at ),
      field_edits ( id, field, line, old_value, new_value, actor_label, created_at )`)
      .eq("id", id).maybeSingle();
    return { data: error ? null : { document: data }, error };
  });
}
/** Every waiting document in the order of the Review tab: for "2 of 8", Skip and the next document after a decision. */
export const getReviewOrder = cache(async () => {
  const db = await getSupabase();
  const scope = await getScope();
  return ask("order", async () => {
    const { data, error } = await db.from("document_rows").select("id").eq("scope", scope).eq("status", "needs_review")
      .order("is_bank_change", { ascending: false }).order("received_at").order("id").limit(1000);
    return { data: data && data.map((r) => r.id!), error };
  });
});
/** A few documents by name, for links in notes and in the history. */
export async function getNames(ids: string[]) {
  const db = await getSupabase();
  return ask("names", () => db.from("document_rows").select("id, supplier_name, invoice_number, file_name, status").in("id", ids.slice(0, 100)));
}
export async function getAiUsage() {
  const db = await getSupabase();
  return ask("usage", () => db.rpc("ai_usage", { p_scope: uploadScope() }).single());
}
/** Automated tests look at made-up answers; everyone else only at the real measurement. */
const measuredPart = () => (process.env.DOCDESK_TEST === "1" ? "placeholder" : "final");
export const getQuality = cache(async () => {
  const db = await getSupabase();
  return ask("quality", async () => {
    const { data, error } = await db.rpc("quality_summary", { p_part: measuredPart() }).maybeSingle();
    return { data: error ? null : { summary: data }, error };
  });
});
export async function getQualityFields() {
  const db = await getSupabase();
  return ask("qfields", () => db.rpc("quality_fields", { p_part: measuredPart() }));
}
export async function getQualityMistakes() {
  const db = await getSupabase();
  return ask("mistakes", () => db.rpc("quality_mistakes", { p_part: measuredPart() }));
}
export async function getQualityTraps() {
  const db = await getSupabase();
  return ask("traps", () => db.from("benchmark_documents").select("document_id, trap, file_name, reason_found, passed").eq("part", measuredPart()).eq("latest", true).eq("kind", "trap").order("position"));
}
/** Invoices that had nothing wrong with them and were stopped all the same, or passed with something wrong. */
export async function getQualityOutcomes() {
  const db = await getSupabase();
  return ask("outcomes", () => db.from("benchmark_documents").select("document_id, file_name, answered, missed, should_pass, passed, primary_reason").eq("part", measuredPart()).eq("latest", true).order("position"));
}
/** Measurements before the latest one. */
export async function getQualityHistory() {
  const db = await getSupabase();
  return ask("history", () => db.rpc("quality_history", { p_part: measuredPart() }));
}
export async function getQualityTimes() {
  const db = await getSupabase();
  return ask("times", async () => {
    const [medians, pairs] = await Promise.all([db.rpc("quality_times", { p_part: measuredPart() }), db.rpc("quality_time_pairs", { p_part: measuredPart() })]);
    const error = medians.error ?? pairs.error;
    // The cloud database does not have these functions yet: the same as no measurement.
    if (error?.code === "PGRST202") return { data: { medians: [], pairs: [] }, error: null };
    return { data: error ? null : { medians: medians.data ?? [], pairs: pairs.data ?? [] }, error };
  });
}
export type Row = Extract<Awaited<ReturnType<typeof getLatest>>, { ok: true }>["data"][number];
