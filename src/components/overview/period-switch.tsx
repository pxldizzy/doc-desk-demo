import Link from "next/link";
import { PERIODS, type Period } from "@/lib/filters";
import { cn } from "@/lib/utils";

export function PeriodSwitch({ days }: { days: Period }) {
  return (
    <nav aria-label="Period" className="flex rounded-md border">
      {PERIODS.map((p) => (
        <Link key={p} href={`/overview?days=${p}`} scroll={false} aria-current={p === days ? "true" : undefined}
          className={cn("flex min-h-10 items-center border-l px-3 text-sm first:rounded-l-md first:border-l-0 last:rounded-r-md", p === days ? "bg-primary font-medium text-primary-foreground" : "hover:bg-accent")}>
          {p} days
        </Link>
      ))}
    </nav>
  );
}
