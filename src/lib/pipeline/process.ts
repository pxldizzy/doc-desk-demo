import "server-only";
import { normalize, runChecks, type Facts } from "@/lib/invoice/checks";
import { Extraction } from "@/lib/invoice/schema";
import { BUCKET, getAdmin } from "@/lib/supabase/admin";
import type { Json } from "@/lib/supabase/types";
import { bankHash } from "./bank";
import { pdfPages } from "./file";
import { aiIsSetUp, aiModel, readAnswer, readDocument } from "./gemini";
import { keyFits, savedKeyFits } from "./key";
import { today, uploadScope } from "./scope";

type Admin = ReturnType<typeof getAdmin>;
type Claim = { id: string; claim_id: string; attempt: number; file_path: string; file_name: string; file_hash: string; mime_type: string };
const MINUTE = 60_000;
const later = (ms: number) => new Date(Date.now() + ms).toISOString();
const testLimit = (name: string) => (process.env.DOCDESK_TEST === "1" && process.env[name] ? Number(process.env[name]) : undefined);

/** Takes one document and brings it to a result, or puts it back to wait. False when there is nothing to do. */
export async function processNext(id?: string): Promise<boolean> {
  const db = getAdmin();
  const { data, error } = await db.rpc("claim_document", { p_scope: uploadScope(), p_id: id });
  if (error) throw new Error(`claim_document: ${error.code}`);
  const claim = data?.[0] as Claim | undefined;
  if (!claim) return false;
  try {
    await work(db, claim);
  } catch (error) {
    // Only the kind of error goes to the log: no file names, amounts or keys.
    console.error(`[pipeline] ${claim.id} attempt ${claim.attempt}: ${error instanceof Error ? error.message.slice(0, 80) : "unknown error"}`);
    await release(db, claim, later(5 * MINUTE), "Something went wrong on our side", true);
  }
  return true;
}

async function release(db: Admin, c: Claim, until: string, reason: string, counts: boolean) {
  const { error } = await db.rpc("release_document", { p_id: c.id, p_claim: c.claim_id, p_until: until, p_reason: reason, p_counts: counts });
  if (error) console.error(`[pipeline] release_document: ${error.code}`);
}
async function fail(db: Admin, c: Claim, message: string) {
  const { error } = await db.rpc("fail_document", { p_id: c.id, p_claim: c.claim_id, p_message: message });
  if (error) throw new Error(`fail_document: ${error.code}`);
}

async function work(db: Admin, c: Claim) {
  if (!(await savedKeyFits(db))) {
    return release(db, c, later(30 * MINUTE), "Settings problem: the bank account key does not match", false);
  }
  if (!aiIsSetUp()) {
    console.error("[pipeline] GEMINI_API_KEY is not set");
    return release(db, c, later(30 * MINUTE), "Settings problem: the AI key is not set", false);
  }

  const file = await db.storage.from(BUCKET).download(c.file_path);
  if (file.error) throw new Error("the file could not be opened");
  const bytes = new Uint8Array(await file.data.arrayBuffer());
  const pages = c.mime_type === "application/pdf" ? await pdfPages(bytes) : null;

  const extraction = await earlierAnswer(db, c.file_hash) ?? await askAi(db, c, bytes);
  if (!extraction) return;

  await finish(db, c, extraction, pages);
}

/** The checks and the result. The same for an upload, a guest's copy and a measured document. `day` is the "today" of recorded answers. */
export async function finish(db: Admin, c: Pick<Claim, "id" | "claim_id">, extraction: Extraction, pages: string[] | null, day?: string) {
  const { data: settings, error } = await db.from("app_settings").select("timezone, high_amount_limits, bank_key_check").single();
  if (error) throw new Error(`settings: ${error.code}`);
  if (!keyFits(settings.bank_key_check)) throw new Error("the bank account key does not match");
  const key = process.env.BANK_HASH_KEY!;
  const invoice = normalize(extraction);
  for (let round = 0; round < 5; round++) {
    const args = {
      p_id: c.id, p_supplier: invoice?.supplier_name ?? null, p_tax_id: invoice?.supplier_tax_id ?? null, p_number: invoice?.invoice_number ?? null,
      p_issue_date: invoice?.issue_date ?? null, p_total: invoice?.total ?? null, p_currency: invoice?.currency ?? null,
    };
    // The generated types do not know that these arguments may be null.
    const facts = await db.rpc("invoice_facts", args as { [K in keyof typeof args]: NonNullable<(typeof args)[K]> });
    if (facts.error) throw new Error(`invoice_facts: ${facts.error.code}`);
    const result = runChecks(extraction, invoice, {
      pages, facts: facts.data as unknown as Facts, today: day ?? today(settings.timezone),
      limits: settings.high_amount_limits as Record<string, number>, hash: (account) => bankHash(account, key),
    });
    const saved = await db.rpc("finish_document", { p_id: c.id, p_claim: c.claim_id, p_result: { invoice, ...result } as unknown as Json, p_facts: facts.data! });
    if (saved.error) throw new Error(`finish_document: ${saved.error.code}`);
    if (saved.data !== "changed") return;
  }
  throw new Error("the facts kept changing");
}

/** The same file was read before: its answer is used again, without a new request to the AI. */
export async function earlierAnswer(db: Admin, fileHash: string): Promise<Extraction | null> {
  const { data } = await db.from("extractions").select("response, documents!inner ( file_hash, scope )")
    .eq("outcome", "ok").eq("documents.file_hash", fileHash).eq("documents.scope", uploadScope())
    .order("created_at", { ascending: false }).limit(1);
  const text = data?.[0] && readAnswer(data[0].response).text;
  if (!text) return null;
  try { return Extraction.parse(JSON.parse(text)); } catch { return null; }
}

/** Null means the document was already put back to wait or failed. */
async function askAi(db: Admin, c: Claim, bytes: Uint8Array): Promise<Extraction | null> {
  for (let tries = 1; tries <= 2; tries++) {
    const reserved = await db.rpc("reserve_ai_call", {
      p_id: c.id, p_claim: c.claim_id, p_model: aiModel(),
      p_minute_limit: testLimit("DOCDESK_TEST_MINUTE_LIMIT"), p_daily_limit: testLimit("DOCDESK_TEST_DAILY_LIMIT"),
    });
    if (reserved.error) throw new Error(`reserve_ai_call: ${reserved.error.code}`);
    const slot = reserved.data[0]!;
    if (!slot.request_id) { await release(db, c, slot.wait_until, slot.wait_reason, false); return null; }

    const started = Date.now();
    const answer = await readDocument(bytes, c.mime_type);
    const has = "response" in answer ? answer : null;
    const { error } = await db.from("extractions").update({
      outcome: answer.outcome, response: has?.response ?? null, input_tokens: has?.inputTokens ?? null, output_tokens: has?.outputTokens ?? null, duration_ms: Date.now() - started,
    }).eq("id", slot.request_id);
    if (error) throw new Error(`extractions: ${error.code}`);

    switch (answer.outcome) {
      case "ok": return answer.data;
      case "bad_json": continue;
      case "rate_limited": await release(db, c, answer.until.toISOString(), "The AI service asked us to wait", false); return null;
      case "timeout": await release(db, c, later(c.attempt * 5 * MINUTE), "The AI did not answer in time", true); return null;
      case "error":
        console.error(`[pipeline] the AI service answered with status ${answer.status}`);
        if (answer.retry) await release(db, c, later(c.attempt * 5 * MINUTE), "The AI service is not available", true);
        else await fail(db, c, `The AI service refused the request (${answer.status})`);
        return null;
    }
  }
  await fail(db, c, "The AI answer did not match the expected format twice");
  return null;
}
