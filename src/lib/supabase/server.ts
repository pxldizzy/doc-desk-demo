import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { supabaseEnv } from "@/lib/env";
import type { Database } from "./types";

/** Works with the rights of the signed-in user; the database decides what they may see. */
export const getSupabase = cache(async () => {
  const store = await cookies();
  const { url, key } = supabaseEnv();
  return createServerClient<Database>(url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll(list) {
        try {
          list.forEach(({ name, value, options }) => store.set(name, value, options));
        } catch {
          // Pages cannot write cookies; proxy.ts refreshes the session instead.
        }
      },
    },
  });
});
