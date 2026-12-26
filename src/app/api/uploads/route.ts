import { randomUUID } from "node:crypto";
import { z } from "zod";
import { refuseUnlessOwner } from "@/lib/auth";
import { MAX_BYTES, TYPES, type FileType } from "@/lib/pipeline/file";
import { KEY_PROBLEM, savedKeyFits } from "@/lib/pipeline/key";
import { uploadScope } from "@/lib/pipeline/scope";
import { BUCKET, getAdmin } from "@/lib/supabase/admin";
import { getSupabase } from "@/lib/supabase/server";

const Wanted = z.object({
  name: z.string().trim().min(1).max(200),
  type: z.enum(Object.keys(TYPES) as [FileType, ...FileType[]]),
  size: z.int().min(1).max(MAX_BYTES),
});

/** Gives the owner a one-time link for one file. The browser then sends the file straight to the closed storage. */
export async function POST(request: Request) {
  const refusal = await refuseUnlessOwner();
  if (refusal) return refusal;
  const wanted = Wanted.safeParse(await request.json().catch(() => null));
  if (!wanted.success) return Response.json({ error: "Choose a PDF, JPG or PNG file up to 10 MB." }, { status: 422 });

  const db = getAdmin();
  const fits = await savedKeyFits(db).catch(() => null);
  if (fits === null) return Response.json({ error: "The upload could not start. Try again." }, { status: 502 });
  if (!fits) return Response.json({ error: KEY_PROBLEM }, { status: 503 });

  const { data } = await (await getSupabase()).auth.getClaims();
  const id = randomUUID();
  const path = `${uploadScope()}/${id}.${TYPES[wanted.data.type]}`;
  const ticket = await db.from("uploads").insert({
    id, scope: uploadScope(), user_id: data!.claims.sub, file_name: wanted.data.name, file_path: path, mime_type: wanted.data.type, size_bytes: wanted.data.size,
  });
  const link = ticket.error ? null : await db.storage.from(BUCKET).createSignedUploadUrl(path);
  if (!link?.data) {
    console.error(`[upload] no link: ${ticket.error?.code ?? "storage"}`);
    return Response.json({ error: "The upload could not start. Try again." }, { status: 502 });
  }
  return Response.json({ id, url: link.data.signedUrl });
}
