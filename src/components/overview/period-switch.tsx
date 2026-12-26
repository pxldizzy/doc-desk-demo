import Link from "next/link";
import { PERIODS, type Period } from "@/lib/filters";
import { cn } from "@/lib/utils";

export function PeriodSwitch({ days }: { days: Period }) {
  return (
    <nav aria-label="Period" className="grid grid-cols-3 gap-1 md:flex">
      {PERIODS.map((p) => (
        <Link key={p} href={`/overview?days=${p}`} scroll={false} aria-current={p === days ? "true" : undefined}
          className={cn("flex min-h-11 items-center justify-center rounded-lg px-3.5", p === days ? "bg-accent font-semibold text-primary" : "hover:bg-accent")}>
          {p} days
        </Link>
      ))}
    </nav>
  );
}
