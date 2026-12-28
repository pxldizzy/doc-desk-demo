"use client";

import { useState, useTransition } from "react";
import { openSample } from "@/app/(app)/actions";
import { StatusBadge } from "@/components/status-badge";
import type { DemoName } from "@/lib/demo";
import type { Status } from "@/lib/format";

export type Sample = { name: DemoName; title: string; about: string; status: Status | null };

export function Samples({ samples }: { samples: Sample[] }) {
  const [pending, start] = useTransition();
  const [chosen, setChosen] = useState<DemoName | null>(null);
  const [error, setError] = useState<string | null>(null);
  const open = (name: DemoName) => start(async () => { setChosen(name); setError(null); setError((await openSample(name))?.error ?? null); });
  return (
    <>
      <ul className="grid divide-y divide-[#c3c9e6] md:grid-cols-5 md:divide-x md:divide-y-0">
        {samples.map((s) => (
          <li key={s.name} data-testid="demo-sample">
            <button type="button" disabled={pending} onClick={() => open(s.name)} className="flex min-h-14 w-full items-center justify-between gap-3 py-2.5 text-left hover:text-primary md:h-full md:flex-col md:items-start md:justify-start md:gap-2 md:px-4 md:py-1">
              <span><span className="font-semibold text-primary underline underline-offset-3">{s.title}</span><span className="block text-soft-foreground">{s.about}</span></span>
              <span className="shrink-0 md:mt-auto">{pending && chosen === s.name ? "Checking…" : s.status && <StatusBadge status={s.status} />}</span>
            </button>
          </li>
        ))}
      </ul>
      {error && <p role="alert" className="mt-2 text-bad">{error}</p>}
    </>
  );
}
