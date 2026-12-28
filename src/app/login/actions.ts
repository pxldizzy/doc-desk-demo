"use server";

import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { z } from "zod";
import { createGuest } from "@/lib/pipeline/guest";
import { SCOPE_COOKIE, scopeCookie } from "@/lib/scope-cookie";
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

const GUEST_COOKIE = "docdesk-guest";
const Remembered = z.object({ email: z.string().startsWith("guest-"), password: z.string() });

/** Opens the demo without a password. The same browser comes back to the same guest while the 24 hours last. */
export async function openDemo(): Promise<{ error: string }> {
  const store = await cookies();
  const supabase = await getSupabase();
  try {
    let login = Remembered.safeParse(JSON.parse(store.get(GUEST_COOKIE)?.value ?? "null")).data;
    if (login) {
      const { data } = await supabase.auth.signInWithPassword(login);
      // An expired guest can still sign in until the hourly cleanup, but has no role any more.
      const role = data.user && (await supabase.from("profiles").select("role").eq("user_id", data.user.id).maybeSingle()).data?.role;
      if (role !== "guest") login = undefined;
    }
    if (!login) {
      const from = await headers();
      const made = await createGuest(from.get("x-real-ip") ?? from.get("x-forwarded-for")?.split(",")[0] ?? "unknown");
      if ("refused" in made) {
        return { error: made.refused === "site" ? "Many people opened the demo today. Please come back tomorrow." : "The demo was opened from your network several times. Try again in an hour." };
      }
      const { error } = await supabase.auth.signInWithPassword(made);
      if (error) throw new Error(`signIn: ${error.code}`);
      const kept = { httpOnly: true, sameSite: "lax", path: "/", maxAge: 60 * 60 * 24, secure: process.env.VERCEL === "1" } as const;
      store.set(GUEST_COOKIE, JSON.stringify(made), kept);
      store.set(SCOPE_COOKIE, "sample", scopeCookie);
    }
  } catch (e) {
    console.error(`[demo] ${e instanceof Error ? e.message.slice(0, 80) : "unknown error"}`);
    return { error: "The demo could not be opened. Try again in a minute." };
  }
  redirect("/overview");
}

export async function signOut() {
  const supabase = await getSupabase();
  await supabase.auth.signOut({ scope: "local" });
  redirect("/login");
}
