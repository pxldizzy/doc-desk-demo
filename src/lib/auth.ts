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

/** The id of the person and whether they are a guest. Null when nobody may act. */
export async function whoActs(): Promise<{ actor: string; guest: boolean } | null> {
  const role = await requireRole();
  const { data } = await (await getSupabase()).auth.getClaims();
  return role && data?.claims ? { actor: data.claims.sub, guest: role === "guest" } : null;
}

/** For addresses that answer with data instead of a page. Returns a refusal, or null when the owner (or also a guest) may ask. */
export async function refuseUnlessOwner({ guests = false } = {}): Promise<Response | null> {
  const supabase = await getSupabase();
  const { data } = await supabase.auth.getClaims();
  if (!data?.claims) return Response.json({ error: "Sign in again." }, { status: 401 });
  const { data: profile } = await supabase.from("profiles").select("role").eq("user_id", data.claims.sub).maybeSingle();
  return profile?.role === "owner" || (guests && profile?.role === "guest") ? null : Response.json({ error: "Only the owner can do this." }, { status: 403 });
}
