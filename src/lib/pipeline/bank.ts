import "server-only";
import { createHmac, timingSafeEqual } from "node:crypto";

/** The same rule as in scripts/sample-data.ts: only letters and digits count. A test compares the two. */
export const bankHash = (account: string, key: string) =>
  createHmac("sha256", key).update(account.replace(/[^0-9A-Z]/gi, "").toUpperCase()).digest("hex");
export const KEY_CHECK = "DOC-DESK-KEY-CHECK";

export const sign = (time: string, job: string, key: string) => createHmac("sha256", key).update(`${time}.${job}`).digest("hex");

/** Requests older than five minutes are refused, so an old one cannot be sent again. */
export function signatureOk(headers: Headers, job: string, key: string | undefined, now = Date.now()): boolean {
  const time = headers.get("x-docdesk-time") ?? "";
  const given = Buffer.from(headers.get("x-docdesk-signature") ?? "");
  if (!key || !/^\d{10}$/.test(time) || Math.abs(now / 1000 - Number(time)) > 300) return false;
  const right = Buffer.from(sign(time, job, key));
  return given.length === right.length && timingSafeEqual(given, right);
}
