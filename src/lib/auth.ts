import "server-only";
import { cache } from "react";
import { redirect } from "next/navigation";
import { getSupabase } from "./supabase/server";

/** Every page calls this, so a page never relies on proxy.ts alone. */
export const requireRole = cache(async () => {
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) redirect("/login");
  const { data: profile, error } = await supabase
    .from("profiles").select("role").eq("user_id", data.claims.sub).maybeSingle();
  if (error) throw new Error("Could not read the user profile");
  return profile?.role ?? null;
});

/** For addresses that answer with data instead of a page. Returns a refusal, or null when the owner is asking. */
export async function refuseUnlessOwner(): Promise<Response | null> {
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) return Response.json({ error: "Sign in again." }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("role").eq("user_id", data.claims.sub).maybeSingle();
  return profile?.role === "owner" ? null : Response.json({ error: "Only the owner can do this." }, { status: 403 });
}
