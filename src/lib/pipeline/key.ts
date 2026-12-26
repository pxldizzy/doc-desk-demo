import "server-only";
import type { getAdmin } from "@/lib/supabase/admin";
import { KEY_CHECK, bankHash } from "./bank";

export const KEY_PROBLEM = "Uploads are paused: BANK_HASH_KEY on the site is not the key the suppliers were saved with. Nothing was uploaded or changed.";

/** A different key would make every known supplier look like a changed bank account. */
export function keyFits(saved: string | null): boolean {
  const key = process.env.BANK_HASH_KEY;
  const fits = Boolean(key) && saved === bankHash(KEY_CHECK, key!);
  if (!fits) console.error("[pipeline] BANK_HASH_KEY is missing or is not the one the suppliers were saved with");
  return fits;
}
export async function savedKeyFits(db: ReturnType<typeof getAdmin>): Promise<boolean> {
  const { data, error } = await db.from("app_settings").select("bank_key_check").single();
  if (error) throw new Error(`settings: ${error.code}`);
  return keyFits(data.bank_key_check);
}
