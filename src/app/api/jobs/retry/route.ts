import { after } from "next/server";
import { signatureOk } from "@/lib/pipeline/bank";
import { runRetryJob } from "@/lib/pipeline/upload";

export const maxDuration = 300;

/** Called by the schedule in the database every five minutes. Answers at once and works afterwards. */
export async function POST(request: Request) {
  if (!signatureOk(request.headers, "retry", process.env.JOBS_SIGNING_KEY)) return Response.json({ ok: false }, { status: 401 });
  after(() => runRetryJob()
    .then((n) => console.log(`[jobs] picked up ${n.adopted}, removed ${n.removed}, processed ${n.processed}`))
    .catch((e) => console.error(`[jobs] ${e instanceof Error ? e.message : "failed"}`)));
  return Response.json({ ok: true }, { status: 202 });
}
