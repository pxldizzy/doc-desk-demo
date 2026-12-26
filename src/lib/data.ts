import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { PAGE_SIZE, type Period, type QueueFilters } from "./filters";
import { last4 } from "./format";
import { getSupabase } from "./supabase/server";

type Outcome<T> = { ok: true; data: NonNullable<T> } | { ok: false };

// Stage 1 shows sample documents only. Scopes are never added together.
export const SCOPE = "sample" as const;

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
  return ask("waiting", () => db.rpc("overview_waiting", { p_scope: SCOPE }).single());
});
export const getPeriod = cache(async (days: Period) => {
  const db = await getSupabase();
  return ask("period", () => db.rpc("overview_period", { p_scope: SCOPE, p_days: days }).single());
});
export async function getPerDay(days: Period) {
  const db = await getSupabase();
  return ask("perday", () => db.rpc("overview_per_day", { p_scope: SCOPE, p_days: days }));
}
export async function getReasons() {
  const db = await getSupabase();
  return ask("reasons", () => db.rpc("overview_reasons", { p_scope: SCOPE }));
}
export const REVIEW_ON_OVERVIEW = 8;
/** The same order as the Review tab: changed bank accounts first, then the oldest. */
export async function getReviewQueue() {
  const db = await getSupabase();
  return ask("review", () => db.from("document_rows").select("*").eq("scope", SCOPE).eq("status", "needs_review")
    .order("is_bank_change", { ascending: false }).order("received_at").order("id").limit(REVIEW_ON_OVERVIEW));
}
/** Dates and amounts of one document. Account numbers are cut to four characters before they leave the server. */
export const getReviewDetails = cache(async (id: string) => {
  const db = await getSupabase();
  return ask("details", async () => {
    const { data, error } = await db.from("documents")
      .select("suppliers ( bank_last4 ), invoices ( issue_date, currency, subtotal, tax, total, bank_account )").eq("id", id).single();
    if (error) return { data: null, error };
    const { bank_account, ...amounts } = data.invoices ?? { bank_account: null };
    return { data: { amounts: "total" in amounts ? amounts : null, knownBank: last4(data.suppliers?.bank_last4), invoiceBank: last4(bank_account) }, error: null };
  });
});
export async function getLatest() {
  const db = await getSupabase();
  return ask("latest", () => db.from("document_rows").select("*").eq("scope", SCOPE)
    .order("received_at", { ascending: false }).order("id").limit(8));
}

const queueArgs = (f: QueueFilters) => ({
  p_scope: SCOPE, p_search: f.q || undefined, p_reason: f.reason ?? undefined,
  p_days: f.days ?? undefined, p_day: f.day ?? undefined, p_decided_only: f.decided,
});
export async function getQueueCounts(f: QueueFilters) {
  const db = await getSupabase();
  return ask("counts", () => db.rpc("queue_counts", queueArgs(f)).single());
}
export async function getQueueRows(f: QueueFilters) {
  const db = await getSupabase();
  return ask("rows", async () => {
    let query = db.rpc("queue_documents", queueArgs(f), { count: "exact" });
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
      id, status, source, file_name, primary_reason, reject_reason, received_at, decided_at,
      suppliers ( name, tax_id, bank_last4 ),
      invoices ( invoice_number, issue_date, due_date, currency, subtotal, tax, total, bank_account,
        line_items ( position, description, quantity, unit_price, amount ) ),
      checks!checks_document_id_fkey ( code, result, message, related_document_id ),
      events ( id, from_status, to_status, actor_label, message, created_at )`)
      .eq("id", id).maybeSingle();
    return { data: error ? null : { document: data }, error };
  });
}
export type Row = Extract<Awaited<ReturnType<typeof getLatest>>, { ok: true }>["data"][number];
