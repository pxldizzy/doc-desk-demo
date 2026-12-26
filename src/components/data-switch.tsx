"use client";

import { usePathname } from "next/navigation";
import { useTransition } from "react";
import { chooseData } from "@/app/(app)/actions";
import { cn } from "@/lib/utils";

const GROUPS = [["sample", "Sample data"], ["uploads", "My uploads"]] as const;

/** Sample data and real uploads are never on the screen together. */
export function DataSwitch({ current }: { current: "sample" | "uploads" }) {
  const path = usePathname();
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label="Which documents to show" aria-busy={pending} className="flex rounded-lg border border-[#aab0c6] md:border-white/50">
      {GROUPS.map(([group, label]) => (
        <button key={group} type="button" aria-pressed={current === group} disabled={pending} onClick={() => start(() => chooseData(group, path))}
          className={cn("min-h-11 px-3 text-sm whitespace-nowrap first:rounded-l-[7px] last:rounded-r-[7px] md:min-h-9",
            current === group ? "bg-primary font-semibold text-primary-foreground md:bg-background md:text-primary" : "hover:bg-background md:hover:bg-white/15")}>
          {label}
        </button>
      ))}
    </div>
  );
}
