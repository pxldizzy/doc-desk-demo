import { z } from "zod";
import { refuseUnlessOwner } from "@/lib/auth";
import { sharedFile } from "@/lib/pipeline/shared-file";
import { BUCKET, getAdmin } from "@/lib/supabase/admin";
import { getSupabase } from "@/lib/supabase/server";

/** Opens the original file: an upload through a link that works for one minute, a fictional file of the demo directly. */
export async function GET(_: Request, { params }: RouteContext<"/api/documents/[id]/file">) {
  const refusal = await refuseUnlessOwner({ guests: true });
  if (refusal) return refusal;
  const { id } = await params;
  const missing = () => Response.json({ error: "This file was not found." }, { status: 404 });
  if (!z.uuid().safeParse(id).success) return missing();
  // Read with the rights of the person, so the database has its say too.
  const { data } = await (await getSupabase()).from("documents").select("file_path, shared_file, mime_type").eq("id", id).maybeSingle();
  if (data?.shared_file) {
    const bytes = await sharedFile(data.shared_file).catch(() => null);
    return bytes ? new Response(Buffer.from(bytes), { headers: { "Content-Type": data.mime_type ?? "application/octet-stream", "Content-Disposition": "inline", "Cache-Control": "no-store" } }) : missing();
  }
  // Files in the storage are uploads, and those belong to the owner alone.
  if (await refuseUnlessOwner()) return missing();
  if (!data?.file_path) return missing();
  const link = await getAdmin().storage.from(BUCKET).createSignedUrl(data.file_path, 60);
  if (link.error) return missing();
  return new Response(null, { status: 302, headers: { Location: link.data.signedUrl, "Cache-Control": "no-store" } });
}
