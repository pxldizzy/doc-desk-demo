"use server";

import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { z } from "zod";
import { requireRole, whoActs } from "@/lib/auth";
import { DEMO } from "@/lib/demo";
import { startSample } from "@/lib/pipeline/guest";
import { KEY_PROBLEM, savedKeyFits } from "@/lib/pipeline/key";
import { processNext } from "@/lib/pipeline/process";
import { SCOPE_COOKIE, scopeCookie } from "@/lib/scope-cookie";
import { getAdmin } from "@/lib/supabase/admin";
import { getSupabase } from "@/lib/supabase/server";

export async function chooseData(group: "sample" | "uploads", from: string) {
  await requireRole();
  (await cookies()).set(SCOPE_COOKIE, group === "uploads" ? "uploads" : "sample", scopeCookie);
  // An open document belongs to the group that was just left.
  if (!["/overview", "/queue", "/quality"].includes(from)) redirect("/overview");
}

/** Try again on a failed document. The database checks the role once more. */
export async function retryDocument(id: string): Promise<{ error: string } | void> {
  if ((await requireRole()) !== "owner" || !z.uuid().safeParse(id).success) return { error: "Only the owner can do this." };
  const fits = await savedKeyFits(getAdmin()).catch(() => null);
  if (fits === null) return { error: "It did not work. Try again in a minute." };
  if (!fits) return { error: KEY_PROBLEM };
  const { error } = await (await getSupabase()).rpc("retry_document", { p_id: id });
  if (error) {
    console.error(`[retry] ${error.code}`);
    return { error: "It did not work. Try again in a minute." };
  }
  (await cookies()).set(SCOPE_COOKIE, "uploads", scopeCookie);
  after(() => processNext(id).catch((e) => console.error(`[pipeline] ${e instanceof Error ? e.message : "failed"}`)));
  redirect(`/documents/${id}`);
}

/** A guest opens one of the demo invoices. No request to the AI: the answer was recorded, the checks run now. */
export async function openSample(name: string): Promise<{ error: string }> {
  const who = await whoActs();
  const demo = DEMO.find((d) => d.name === name);
  if (!who?.guest || !demo) return { error: "This works only in the demo." };
  let id: string;
  try {
    id = await startSample(who.actor, demo.name);
  } catch (e) {
    console.error(`[demo] ${e instanceof Error ? e.message.slice(0, 80) : "unknown error"}`);
    return { error: "It did not open. Try again." };
  }
  (await cookies()).set(SCOPE_COOKIE, "uploads", scopeCookie);
  redirect(`/documents/${id}`);
}
