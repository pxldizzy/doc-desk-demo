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
