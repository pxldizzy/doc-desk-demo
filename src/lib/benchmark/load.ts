import "server-only";
import { createHash } from "node:crypto";
import { bankHash } from "@/lib/pipeline/bank";
import { pdfPages } from "@/lib/pipeline/file";
import { KEY_PROBLEM, savedKeyFits } from "@/lib/pipeline/key";
import { finish } from "@/lib/pipeline/process";
import { sharedFile } from "@/lib/pipeline/shared-file";
import type { Extraction } from "@/lib/invoice/schema";
import { getAdmin } from "@/lib/supabase/admin";
import { score, type Item } from "./score";

export type Measured = {
  part: "final" | "placeholder"; round: number; model: string; fingerprint: string; measuredOn: string; checkedAsOf: string;
  suppliers: { name: string; taxId: string; bank: string }[]; items: { item: Item; answer: Extraction | null }[];
};
const uuid = (s: string) => { const h = createHash("sha256").update(s).digest("hex"); return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-a${h.slice(17, 20)}-${h.slice(20, 32)}`; };
function check<T>(step: string, r: { data: T; error: { code?: string } | null }): NonNullable<T> {
  if (r.error) throw new Error(`${step}: ${r.error.code}`);
  return r.data as NonNullable<T>;
}

/**
 * Puts saved answers through the same checks as an upload and writes down how they compare with the truth.
 * Makes no request to the AI. Can be started again after a break: finished documents are kept.
 * Made-up answers of automated tests go to the scope "test", never next to the real measurement.
 */
export async function loadMeasurement(m: Measured): Promise<{ documents: number }> {
  if (m.items.length !== 20) throw new Error(`${m.items.length} of 20 documents have an answer. Nothing was loaded.`);
  const db = getAdmin();
  const scope = m.part === "final" ? "benchmark" : "test";
  if (!(await savedKeyFits(db))) throw new Error(KEY_PROBLEM);
  const { data: earlier } = await db.from("benchmark_runs").select("id").eq("part", m.part).eq("round", m.round).maybeSingle();
  if (earlier) throw new Error("This measurement is already loaded. Nothing was changed.");

  const known = check("suppliers", await db.from("suppliers").select("tax_id").eq("scope", scope));
  const missing = m.suppliers.filter((s) => !known.some((k) => k.tax_id === s.taxId));
  if (missing.length) check("suppliers", { data: [], error: (await db.from("suppliers").insert(missing.map((s) => ({ scope, name: s.name, tax_id: s.taxId, bank_last4: s.bank.slice(-4), bank_hash: bankHash(s.bank, process.env.BANK_HASH_KEY!) })))).error });

  const items = m.items.toSorted((a, b) => a.item.position - b.item.position);
  const day = Date.parse(`${m.measuredOn}T00:00:00+14:00`);
  const id = (i: Item) => uuid(`doc-desk-benchmark:${m.part}:${m.fingerprint}:${i.file}`);
  for (const { item, answer } of items) {
    const path = `benchmark/${item.part}/${item.file}`;
    const bytes = await sharedFile(path);
    const type = item.file.endsWith(".pdf") ? "application/pdf" : "image/jpeg";
    const { data: before } = await db.from("documents").select("status").eq("id", id(item)).maybeSingle();
    if (before && !["received", "extracting"].includes(before.status)) continue;
    if (!before) check("documents", { data: [], error: (await db.from("documents").insert({
      id: id(item), scope, source: "upload", file_name: item.file, shared_file: path, file_hash: createHash("sha256").update(bytes).digest("hex"), mime_type: type, size_bytes: bytes.length,
      recorded_on: m.checkedAsOf, received_at: new Date(day + item.position * 60_000).toISOString(),
    })).error });
    const claim = crypto.randomUUID();
    if (before?.status !== "extracting") check("status", { data: [], error: (await db.from("documents").update({ status: "extracting" }).eq("id", id(item))).error });
    check("claim", { data: [], error: (await db.from("documents").update({ claim_id: claim, claimed_at: new Date().toISOString() }).eq("id", id(item))).error });
    if (answer) await finish(db, { id: id(item), claim_id: claim }, answer, type === "application/pdf" ? await pdfPages(bytes) : null, m.checkedAsOf);
    else check("fail_document", await db.rpc("fail_document", { p_id: id(item), p_claim: claim, p_message: "The AI gave no usable answer" }));
  }

  // The run appears only when every document is ready, so the screen never shows a part of it.
  const checks = check("checks", await db.from("checks").select("document_id, code").eq("result", "fail").in("document_id", items.map((i) => id(i.item))));
  const run = check("benchmark_runs", await db.from("benchmark_runs").insert({ part: m.part, round: m.round, model: m.model, fingerprint: m.fingerprint, measured_on: m.measuredOn, checked_as_of: m.checkedAsOf }).select("id").single()).id;
  try {
    check("benchmark_results", { data: [], error: (await db.from("benchmark_results").insert(items.map(({ item, answer }) => ({
      run_id: run, document_id: id(item), position: item.position, kind: item.kind, trap: item.trap, new_supplier: item.new_supplier, expected_reason: item.expected_reason,
      reason_found: checks.some((c) => c.document_id === id(item) && c.code === item.expected_reason), answered: answer !== null,
    })))).error });
    check("benchmark_fields", { data: [], error: (await db.from("benchmark_fields").insert(items.flatMap(({ item, answer }) => score(item.truth, answer).map((s) => ({ run_id: run, document_id: id(item), ...s }))))).error });
  } catch (error) {
    await db.from("benchmark_runs").delete().eq("id", run);
    throw error;
  }
  return { documents: items.length };
}
