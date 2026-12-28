"use client";

import { returnToReview } from "@/app/(app)/documents/[id]/actions";
import { Button } from "@/components/ui/button";
import { usePress } from "./press";

/** Takes a decision back. The decision stays in the history. */
export function ReturnButton({ id, version }: { id: string; version: number }) {
  const { pending, failure, press } = usePress();
  return (
    <div>
      <Button variant="outline" className="h-11 px-4 text-[15px] font-semibold" disabled={pending} onClick={() => press(`return ${version}`, (request) => returnToReview({ id, version, request }))}>
        {pending ? "Returning…" : "Return to review"}
      </Button>
      {failure && <p role="alert" className="mt-2 text-bad">{failure.error}</p>}
    </div>
  );
}
