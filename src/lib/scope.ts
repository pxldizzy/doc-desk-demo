import "server-only";
import { cache } from "react";
import { cookies } from "next/headers";
import { requireRole } from "./auth";
import { uploadScope } from "./pipeline/scope";
import { SCOPE_COOKIE } from "./scope-cookie";

/** The one group of documents on the screen. Groups are never added together. Guests see sample data only. */
export const getScope = cache(async () => {
  if ((await requireRole()) !== "owner") return "sample" as const;
  return (await cookies()).get(SCOPE_COOKIE)?.value === "uploads" ? uploadScope() : ("sample" as const);
});
