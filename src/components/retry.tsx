"use client";

import { useRouter } from "next/navigation";
import { useTransition } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

/** Shown in place of one block when its request fails. The rest of the page keeps working. */
export function LoadError({ what, className }: { what: string; className?: string }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  return (
    <div role="alert" className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 text-sm", className)}>
      <span>Couldn&apos;t load {what}.</span>
      <Button variant="outline" size="sm" className="min-h-9" disabled={pending} onClick={() => start(() => router.refresh())}>
        {pending ? "Retrying…" : "Retry"}
      </Button>
    </div>
  );
}
