import "server-only";
import { createHash } from "node:crypto";
import { BUCKET, getAdmin } from "@/lib/supabase/admin";
import { MAX_PAGES, TooManyPages, pdfPages, realType } from "./file";
import { processNext } from "./process";
import { uploadScope } from "./scope";

export type Completed = { ok: true; documentId: string } | { ok: true; failedDocumentId: string } | { ok: false; status: number; error: string };

/** The file has reached the storage: look at what it really is and make a document of it. */
export async function completeUpload(id: string): Promise<Completed> {
  const db = getAdmin();
  const { data: upload, error } = await db.from("uploads").select("*").eq("id", id).eq("scope", uploadScope()).maybeSingle();
  if (error) throw new Error(`uploads: ${error.code}`);
  if (!upload) {
    // Asked twice: the document already exists.
    const { data: doc } = await db.from("documents").select("id").eq("id", id).maybeSingle();
    return doc ? { ok: true, documentId: doc.id } : { ok: false, status: 404, error: "This upload was not found. Choose the file again." };
  }
  const file = await db.storage.from(BUCKET).download(upload.file_path);
  if (file.error) return { ok: false, status: 409, error: "The file has not arrived. Choose it again." };
  const bytes = new Uint8Array(await file.data.arrayBuffer());

  const problem = await whatIsWrong(bytes, upload.mime_type, upload.size_bytes);
  if (problem) {
    await discard(id, upload.file_path);
    return { ok: false, status: 422, error: problem };
  }
  const done = await db.rpc("complete_upload", { p_upload: id, p_hash: createHash("sha256").update(bytes).digest("hex") });
  if (done.error) throw new Error(`complete_upload: ${done.error.code}`);
  const { document_id, failed_document_id } = done.data[0] ?? {};
  if (failed_document_id) {
    await db.storage.from(BUCKET).remove([upload.file_path]);
    return { ok: true, failedDocumentId: failed_document_id };
  }
  if (!document_id) return { ok: false, status: 404, error: "This upload was not found. Choose the file again." };
  return { ok: true, documentId: document_id };
}

async function whatIsWrong(bytes: Uint8Array, mimeType: string, size: number): Promise<string | null> {
  const type = realType(bytes);
  if (!type) return "This is not a PDF, JPG or PNG file.";
  if (type !== mimeType) return "The file type does not match its name.";
  if (bytes.length !== size) return "The file did not arrive in full. Choose it again.";
  if (type !== "application/pdf") return null;
  try {
    await pdfPages(bytes);
    return null;
  } catch (error) {
    if (error instanceof TooManyPages) return `This PDF has ${error.pages} pages, the limit is ${MAX_PAGES}.`;
    return "This PDF cannot be opened. It may be damaged or locked with a password.";
  }
}

async function discard(id: string, path: string) {
  const db = getAdmin();
  const removed = await db.storage.from(BUCKET).remove([path]);
  if (removed.error) throw new Error("the file could not be removed");
  const { error } = await db.from("uploads").delete().eq("id", id);
  if (error) throw new Error(`uploads: ${error.code}`);
}

/** Started by the schedule: picks up what a closed tab or a stopped server left behind. */
export async function runRetryJob(budget = 150_000): Promise<{ adopted: number; removed: number; processed: number }> {
  const db = getAdmin();
  const end = Date.now() + budget;
  const count = { adopted: 0, removed: 0, processed: 0 };
  const { data, error } = await db.from("uploads").select("id, file_path, created_at").eq("scope", uploadScope())
    .lt("created_at", new Date(Date.now() - 10 * 60_000).toISOString()).order("created_at").limit(20);
  if (error) throw new Error(`uploads: ${error.code}`);
  for (const u of data) {
    // One broken upload must not stop the others.
    try {
      // The file may have arrived in full while the page was already closed.
      const r = await completeUpload(u.id);
      if (r.ok) count.adopted++;
      else if (r.status === 409 && Date.parse(u.created_at) < Date.now() - 24 * 3600_000) { await discard(u.id, u.file_path); count.removed++; }
    } catch (e) {
      // A day is enough: a file that still cannot become a document is given up.
      if (Date.parse(u.created_at) < Date.now() - 24 * 3600_000) await discard(u.id, u.file_path).then(() => count.removed++, () => {});
      console.error(`[jobs] upload ${u.id}: ${e instanceof Error ? e.message.slice(0, 80) : "unknown error"}`);
    }
  }
  while (Date.now() < end && await processNext()) count.processed++;
  return count;
}
