"use client";

import { useState, useTransition } from "react";
import { retryDocument } from "@/app/(app)/actions";
import { Button } from "@/components/ui/button";

export function TryAgain({ id }: { id: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      <Button className="mt-3 h-11 px-5 text-base font-semibold" disabled={pending}
        onClick={() => start(async () => { setError(null); const r = await retryDocument(id); if (r?.error) setError(r.error); })}>
        {pending ? "Starting…" : "Try again"}
      </Button>
      {error && <p role="alert" className="mt-2 text-bad">{error}</p>}
    </>
  );
}
