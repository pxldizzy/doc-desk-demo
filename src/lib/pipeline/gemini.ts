import "server-only";
import { createHash } from "node:crypto";
import { Extraction, PROMPT, extractionJsonSchema } from "@/lib/invoice/schema";
import type { Json } from "@/lib/supabase/types";

type Usage = { response: Json; inputTokens: number | null; outputTokens: number | null };
export type AiResult =
  | ({ outcome: "ok"; data: Extraction } & Usage)
  | ({ outcome: "bad_json" } & Usage)
  | { outcome: "rate_limited"; until: Date }
  | { outcome: "timeout" }
  | { outcome: "error"; retry: boolean; status: number };

export const aiModel = () => process.env.GEMINI_MODEL || "gemini-3.5-flash-lite";
const TIMEOUT = 60_000;

/** Tests talk to a stand-in on this computer. In a test run the real address is never used. */
function endpoint() {
  if (process.env.DOCDESK_TEST === "1") {
    const fake = process.env.DOCDESK_TEST_AI ?? "";
    if (!/^http:\/\/127\.0\.0\.1:\d+$/.test(fake)) throw new Error("A test run must not reach the real AI service");
    return { url: `${fake}/v1beta/interactions`, key: "test", timeout: Number(process.env.DOCDESK_TEST_AI_TIMEOUT) || TIMEOUT };
  }
  const key = process.env.GEMINI_API_KEY;
  return key ? { url: "https://generativelanguage.googleapis.com/v1beta/interactions", key, timeout: TIMEOUT } : null;
}
export const aiIsSetUp = () => endpoint() !== null;

/** Google's day ends at midnight Pacific time. */
export function nextPacificDay(now: Date): Date {
  const clock = new Intl.DateTimeFormat("en-US", { timeZone: "America/Los_Angeles", hour: "numeric", hourCycle: "h23", day: "numeric" });
  const day = (d: Date) => clock.formatToParts(d).find((p) => p.type === "day")!.value;
  const next = new Date(Math.floor(now.getTime() / 60_000) * 60_000);
  while (day(next) === day(now)) next.setTime(next.getTime() + 60_000);
  return next;
}

export function waitAfterLimit(body: string, now = new Date()): Date {
  if (/per.?day/i.test(body)) return nextPacificDay(now);
  const seconds = Number(body.match(/"retry_?delay"\s*:\s*"(\d+(?:\.\d+)?)s"/i)?.[1] ?? 0);
  return new Date(now.getTime() + Math.min(Math.max(seconds, 60), 3600) * 1000);
}

export function readAnswer(body: unknown): { text: string | null; inputTokens: number | null; outputTokens: number | null } {
  const b = body as { status?: string; steps?: { type?: string; content?: { type?: string; text?: string }[] }[]; usage?: Record<string, unknown> } | null;
  const parts = b?.steps?.filter((s) => s.type === "model_output").at(-1)?.content?.filter((c) => c.type === "text").map((c) => c.text ?? "") ?? [];
  const n = (v: unknown) => (Number.isInteger(v) ? (v as number) : null);
  return { text: b?.status === "completed" && parts.length ? parts.join("") : null, inputTokens: n(b?.usage?.total_input_tokens), outputTokens: n(b?.usage?.total_output_tokens) };
}

/** Everything that shapes the answer, except the file itself. */
export const request = () => ({
  model: aiModel(), store: false,
  prompt: { type: "text", text: PROMPT },
  generation_config: { thinking_level: "low" },
  response_format: { type: "text", mime_type: "application/json", schema: extractionJsonSchema() },
});
/** Changes with any change of the model, the prompt, the settings or the form of the answer. */
export const requestFingerprint = () => createHash("sha256").update(JSON.stringify(request())).digest("hex").slice(0, 16);

/** One request to Gemini. Nothing about the file or the key is ever written to the log. */
export async function readDocument(bytes: Uint8Array, mimeType: string): Promise<AiResult> {
  const target = endpoint();
  if (!target) return { outcome: "error", retry: false, status: 0 };
  const { prompt, ...rest } = request();
  let response: Response;
  let body: string;
  try {
    response = await fetch(target.url, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-goog-api-key": target.key, "Api-Revision": "2026-05-20" },
      body: JSON.stringify({
        ...rest,
        input: [{ type: mimeType === "application/pdf" ? "document" : "image", data: Buffer.from(bytes).toString("base64"), mime_type: mimeType }, prompt],
      }),
      signal: AbortSignal.timeout(target.timeout),
    });
    body = await response.text();
  } catch (error) {
    return (error as Error).name === "TimeoutError" ? { outcome: "timeout" } : { outcome: "error", retry: true, status: 0 };
  }
  if (response.status === 429) return { outcome: "rate_limited", until: waitAfterLimit(body) };
  if (!response.ok) return { outcome: "error", retry: response.status >= 500 || response.status === 408, status: response.status };

  let json: Json = null;
  try { json = JSON.parse(body) as Json; } catch { /* handled as a bad answer below */ }
  const { text, inputTokens, outputTokens } = readAnswer(json);
  const usage = { response: json, inputTokens, outputTokens };
  try {
    return { outcome: "ok", data: Extraction.parse(JSON.parse(text ?? "")), ...usage };
  } catch {
    return { outcome: "bad_json", ...usage };
  }
}
