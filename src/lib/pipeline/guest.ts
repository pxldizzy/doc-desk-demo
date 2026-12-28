import "server-only";
import { createHash, createHmac, randomBytes, randomUUID } from "node:crypto";
import { DEMO, DEMO_RECORDED_ON, demoPath, type DemoName } from "@/lib/demo";
import { getAdmin } from "@/lib/supabase/admin";
import { pdfPages } from "./file";
import { finish } from "./process";
import { recordedAnswer, sharedFile } from "./shared-file";

/** One address, one fingerprint. IPv6 users own a whole /64, so only that half counts. The address itself is not kept. */
export function addressHash(address: string, key: string): string {
  let part = address.trim().toLowerCase().replace(/^::ffff:(?=\d+\.)/, "");
  if (part.includes(":")) {
    const [head = "", tail] = part.split("::");
    const left = head ? head.split(":") : [];
    const right = tail ? tail.split(":") : [];
    const all = tail === undefined ? left : [...left, ...Array<string>(Math.max(0, 8 - left.length - right.length)).fill("0"), ...right];
    part = all.slice(0, 4).map((g) => g.replace(/^0+(?=.)/, "")).join(":");
  }
  return createHmac("sha256", key).update(`guest-address:${part}`).digest("hex");
}

export type NewGuest = { email: string; password: string } | { refused: "address" | "site" };
/** Creates a temporary account. Sign-up stays closed: only the server can do this, and the database counts how often. */
export async function createGuest(address: string): Promise<NewGuest> {
  const db = getAdmin();
  const key = process.env.BANK_HASH_KEY;
  if (!key) throw new Error("BANK_HASH_KEY is not set");
  const limit = process.env.DOCDESK_TEST === "1" ? Number(process.env.DOCDESK_TEST_GUEST_LIMIT) || undefined : undefined;
  const place = await db.rpc("reserve_guest", { p_address_hash: addressHash(address, key), p_address_limit: limit, p_site_limit: limit });
  if (place.error) throw new Error(`reserve_guest: ${place.error.code}`);
  if (place.data !== "ok") return { refused: place.data === "site" ? "site" : "address" };

  const email = `guest-${randomUUID()}@docdesk.test`;
  const password = randomBytes(24).toString("base64url");
  const made = await db.auth.admin.createUser({ email, password, email_confirm: true, app_metadata: { guest: true } });
  if (made.error) throw new Error(`createUser: ${made.error.code}`);
  const opened = await db.rpc("open_guest", { p_user: made.data.user.id });
  if (opened.error) {
    await db.auth.admin.deleteUser(made.data.user.id);
    throw new Error(`open_guest: ${opened.error.code}`);
  }
  return { email, password };
}

/** Puts a copy of a demo invoice into the guest's own group: the recorded answer, then the live checks. */
export async function startSample(guest: string, name: DemoName): Promise<string> {
  const db = getAdmin();
  const demo = DEMO.find((d) => d.name === name)!;
  const path = demoPath(demo.file);
  const bytes = await sharedFile(path);
  const type = demo.file.endsWith(".pdf") ? "application/pdf" : "image/jpeg";
  const { data, error } = await db.rpc("start_guest_sample", {
    p_guest: guest, p_file_name: demo.file, p_shared_file: path, p_file_hash: createHash("sha256").update(bytes).digest("hex"),
    p_mime_type: type, p_size: bytes.length, p_recorded_on: DEMO_RECORDED_ON,
  });
  if (error) throw new Error(`start_guest_sample: ${error.code}`);
  const { document_id, claim } = data[0]!;
  if (!claim) return document_id;
  const answer = await recordedAnswer(path);
  if (!answer) throw new Error("no recorded answer");
  await finish(db, { id: document_id, claim_id: claim }, answer, type === "application/pdf" ? await pdfPages(bytes) : null, DEMO_RECORDED_ON);
  return document_id;
}
