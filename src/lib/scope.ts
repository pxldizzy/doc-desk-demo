import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { requireRole } from "./auth";
import { uploadScope } from "./pipeline/scope";
import { SCOPE_COOKIE } from "./scope-cookie";

/** The one group of documents on the screen. Groups are never added together. A guest has "My copies" in place of My uploads. */
export const getScope = cache(async () => {
  const role = await requireRole();
  if (!role || (await cookies()).get(SCOPE_COOKIE)?.value !== "uploads") return "sample" as const;
  return role === "owner" ? uploadScope() : ("guest" as const);
});
export const GROUP = { sample: "Sample data", guest: "My copies", live: "My uploads", test: "My uploads", benchmark: "Quality" } as const;
