"use server";

import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getReviewOrder, getSettings } from "@/lib/data";
import { STATUS, moment } from "@/lib/format";
import { FIELDS } from "@/lib/invoice/schema";
import { approve, correct, reject, reopen, type Outcome, type Press } from "@/lib/pipeline/review";
import { getSupabase } from "@/lib/supabase/server";

/** `go` is where to continue, `reload` means that the page shows something old. */
export type Reply = { ok: true; go?: string } | { error: string; reload?: boolean; decided?: boolean; line?: number };

const Base = z.object({ id: z.uuid(), version: z.int().min(1), request: z.uuid() });
const cell = z.string().max(500);
const Correction = Base.extend({ change: z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("field"), field: z.enum(FIELDS), value: cell }),
  z.object({ kind: z.literal("lines"), lines: z.array(z.object({ description: cell, quantity: cell, unit_price: cell, amount: cell })).max(200) }),
  z.object({ kind: z.literal("invoice") }),
]) });
const Decision = Base.extend({ decision: z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("approve"), bankConfirmed: z.boolean() }),
  z.object({ kind: z.literal("reject"), reason: z.string().trim().min(1).max(300) }),
]) });
const FAILED = "It did not work. Nothing was changed. Try again.";

async function pressedBy(input: z.infer<typeof Base>): Promise<Press | null> {
  if ((await requireRole()) !== "owner") return null;
  const { data } = await (await getSupabase()).auth.getClaims();
  return data?.claims ? { id: input.id, version: input.version, request: input.request, actor: data.claims.sub } : null;
}
async function explain(id: string, outcome: Exclude<Outcome, "done">): Promise<Reply> {
  switch (outcome) {
    case "stale": return { error: "Something changed since you opened this page. The latest values are shown now. Look once more.", reload: true };
    case "missing": return { error: "A required field is empty. Fill it in first." };
    case "confirm_bank": return { error: "Confirm the new bank account first.", reload: true };
    case "key": return { error: "Decisions are paused: BANK_HASH_KEY on the site is not the key the suppliers were saved with. Nothing was changed." };
    case "refused": return { error: "This document cannot be changed." };
    case "decided": {
      const [{ data }, settings] = await Promise.all([(await getSupabase()).from("documents").select("status, decided_at").eq("id", id).maybeSingle(), getSettings()]);
      if (!data?.decided_at) return { error: "This document is not waiting for a decision.", decided: true };
      const at = moment(data.decided_at, settings.ok ? settings.data.timezone : "UTC");
      return { error: `Already ${STATUS[data.status].label.toLowerCase()} at ${at.split(", ").toReversed().join(", ")}. Nothing was changed.`, decided: true };
    }
  }
}
async function answer(input: unknown, run: () => Promise<Reply>): Promise<Reply> {
  try { return await run(); } catch (e) {
    console.error(`[review] ${Base.safeParse(input).data?.id ?? "bad request"}: ${e instanceof Error ? e.message.slice(0, 80) : "unknown error"}`);
    return { error: FAILED };
  }
}

export const saveCorrection = async (raw: z.infer<typeof Correction>): Promise<Reply> => answer(raw, async () => {
  const input = Correction.parse(raw);
  const press = await pressedBy(input);
  if (!press) return { error: "Only the owner can do this." };
  const r = await correct(press, input.change);
  if ("problem" in r) return { error: r.problem, line: r.line };
  return r.outcome === "done" ? { ok: true } : explain(input.id, r.outcome);
});

export const decide = async (raw: z.infer<typeof Decision>): Promise<Reply> => answer(raw, async () => {
  const input = Decision.parse(raw);
  const press = await pressedBy(input);
  if (!press) return { error: "Only the owner can do this." };
  const before = await getReviewOrder();
  const { decision } = input;
  const outcome = decision.kind === "approve" ? await approve(press, decision.bankConfirmed) : await reject(press, decision.reason);
  if (outcome !== "done") return explain(input.id, outcome);
  const order = before.ok ? before.data : [];
  const at = order.indexOf(input.id);
  const next = order[at + 1] ?? order.find((id) => id !== input.id);
  return { ok: true, go: next ? `/documents/${next}?after=${input.id}` : `/queue?tab=review&after=${input.id}` };
});

export const returnToReview = async (raw: z.infer<typeof Base>): Promise<Reply> => answer(raw, async () => {
  const input = Base.parse(raw);
  const press = await pressedBy(input);
  if (!press) return { error: "Only the owner can do this." };
  const outcome = await reopen(press);
  if (outcome === "done") return { ok: true, go: `/documents/${input.id}` };
  return outcome === "decided" ? { error: "This document is already back in review.", reload: true } : explain(input.id, outcome);
});
