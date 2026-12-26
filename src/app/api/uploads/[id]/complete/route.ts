import { cookies } from "next/headers";
import { after } from "next/server";
import { z } from "zod";
import { refuseUnlessOwner } from "@/lib/auth";
import { processNext } from "@/lib/pipeline/process";
import { completeUpload } from "@/lib/pipeline/upload";
import { SCOPE_COOKIE, scopeCookie } from "@/lib/scope-cookie";

export const maxDuration = 300;

/** The browser says the file has arrived. Reading starts on the server and does not need the tab any more. */
export async function POST(_: Request, { params }: RouteContext<"/api/uploads/[id]/complete">) {
  const refusal = await refuseUnlessOwner();
  if (refusal) return refusal;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return Response.json({ error: "This upload was not found." }, { status: 404 });
  try {
    const done = await completeUpload(id);
    if (!done.ok) return Response.json({ error: done.error }, { status: done.status });
    (await cookies()).set(SCOPE_COOKIE, "uploads", scopeCookie);
    if ("failedDocumentId" in done) return Response.json({ failedDocumentId: done.failedDocumentId });
    after(() => processNext(done.documentId).catch((e) => console.error(`[pipeline] ${e instanceof Error ? e.message : "failed"}`)));
    return Response.json({ documentId: done.documentId });
  } catch (error) {
    console.error(`[upload] ${error instanceof Error ? error.message : "failed"}`);
    return Response.json({ error: "Something went wrong on our side. The file is safe and will be picked up in about 10 minutes." }, { status: 502 });
  }
}
