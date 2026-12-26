import { createClient } from "@supabase/supabase-js";
import { supabaseEnv } from "@/lib/env";
import type { Database } from "@/lib/supabase/types";

export const dynamic = "force-dynamic";

/** Called by Vercel Cron (vercel.json). One short database request keeps the free project awake. */
export async function GET(request: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || request.headers.get("authorization") !== `Bearer ${secret}`) {
    return Response.json({ ok: false }, { status: 401 });
  }
  const { url, key } = supabaseEnv();
  const { data, error } = await createClient<Database>(url, key, { auth: { persistSession: false } })
    .rpc("keep_alive")
    .abortSignal(AbortSignal.timeout(20_000));
  if (error) {
    console.error("keep-alive failed:", error.code, error.message);
    return Response.json({ ok: false }, { status: 502 });
  }
  return Response.json({ ok: true, databaseTime: data });
}
