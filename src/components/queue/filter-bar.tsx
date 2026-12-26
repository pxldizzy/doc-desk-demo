"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { Input } from "@/components/ui/input";
import { REASONS, queueHref, type QueueFilters, type Reason } from "@/lib/filters";
import { REASON_LABEL, day } from "@/lib/format";

export function FilterBar({ filters }: { filters: QueueFilters }) {
  const router = useRouter();
  const [q, setQ] = useState(filters.q);
  // The address can also change without typing here (Clear filters, Back): follow it then.
  const [seen, setSeen] = useState(filters.q);
  const [sent, setSent] = useState(filters.q);
  if (filters.q !== seen) {
    setSeen(filters.q);
    if (filters.q !== sent) setQ(filters.q);
  }
  const [pending, start] = useTransition();
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  const go = (change: Partial<QueueFilters>) => {
    clearTimeout(timer.current);
    const next = { ...filters, q: q.trim(), page: 1, ...change };
    setSent(next.q);
    start(() => router.replace(queueHref(next), { scroll: false }));
  };
  const chips: [string, Partial<QueueFilters>][] = [];
  if (filters.day) chips.push([`Outcome on ${day(filters.day)}`, { day: null }]);
  if (filters.days) chips.push([`Outcome in the last ${filters.days} days`, { days: null }]);
  if (filters.decided) chips.push(["Decided only", { decided: false }]);
  if (filters.sort) chips.push(["Slowest decision first", { sort: null }]);

  return (
    <div className="space-y-3" aria-busy={pending}>
      <form role="search" className="flex flex-col gap-2 sm:flex-row" onSubmit={(e) => { e.preventDefault(); go({}); }}>
        <Input type="search" aria-label="Search by supplier or number" placeholder="Search supplier or number" maxLength={100} value={q}
          className="h-11 sm:w-80"
          onChange={(e) => {
            const value = e.target.value;
            setQ(value);
            clearTimeout(timer.current);
            timer.current = setTimeout(() => go({ q: value.trim() }), 350);
          }} />
        <select aria-label="Filter by reason" value={filters.reason ?? ""} onChange={(e) => go({ reason: (e.target.value || null) as Reason | null })}
          className="h-11 rounded-lg border border-input bg-background px-2.5 text-base outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 md:text-[15px]">
          <option value="">Any reason</option>
          {REASONS.map((r) => <option key={r} value={r}>{REASON_LABEL[r]}</option>)}
        </select>
      </form>
      {chips.length > 0 && (
        <ul aria-label="Active filters" className="flex flex-wrap gap-2 text-sm">
          {chips.map(([text, change]) => (
            <li key={text}>
              <Link href={queueHref({ ...filters, page: 1, ...change })} aria-label={`Remove filter: ${text}`} className="flex min-h-11 items-center gap-2 rounded-lg bg-accent px-3 font-medium text-primary hover:underline">
                {text}<span aria-hidden>×</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
