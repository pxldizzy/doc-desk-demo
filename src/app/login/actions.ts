"use server";

import { redirect } from "next/navigation";
import { z } from "zod";
import { safeNext } from "@/lib/safe-next";
import { getSupabase } from "@/lib/supabase/server";

const Credentials = z.object({ email: z.email(), password: z.string().min(1).max(200) });
export type SignInState = { error: string | null; email: string };

export async function signIn(_: SignInState, form: FormData): Promise<SignInState> {
  const email = String(form.get("email") ?? "").trim();
  const parsed = Credentials.safeParse({ email, password: form.get("password") });
  if (!parsed.success) return { error: "Enter your email and password.", email };

  const supabase = await getSupabase();
  const { error } = await supabase.auth.signInWithPassword(parsed.data);
  if (error) {
    const message =
      error.code === "invalid_credentials" ? "Email or password is incorrect."
      : error.status === 429 ? "Too many attempts. Wait a few minutes and try again."
      : "Sign-in is not available right now. Try again in a minute.";
    return { error: message, email };
  }
  redirect(safeNext(form.get("next")));
}

export async function signOut() {
  const supabase = await getSupabase();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
