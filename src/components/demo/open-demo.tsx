"use client";

import { useState, useTransition } from "react";
import { openDemo } from "@/app/login/actions";
import { Button } from "@/components/ui/button";

export function OpenDemo({ label = "Open the demo" }: { label?: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div>
      <Button type="button" disabled={pending} className="h-12 w-full text-base font-semibold" onClick={() => start(async () => { setError(null); setError((await openDemo())?.error ?? null); })}>
        {pending ? "Opening…" : label}
      </Button>
      {error && <p role="alert" className="mt-2 text-pretty text-bad">{error}</p>}
    </div>
  );
}
