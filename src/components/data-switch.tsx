"use client";

import { usePathname } from "next/navigation";
import { useTransition, type ReactNode } from "react";
import { chooseData } from "@/app/(app)/actions";
import { cn } from "@/lib/utils";

/** The measurement on Quality is the same for every group, so the switch and its note are not shown there. */
export function NotOnQuality({ children }: { children: ReactNode }) {
  return usePathname() === "/quality" ? null : children;
}

/** Sample data and a person's own documents are never on the screen together. */
export function DataSwitch({ current, own }: { current: "sample" | "uploads"; own: string }) {
  const path = usePathname();
  const [pending, start] = useTransition();
  return (
    <div role="group" aria-label="Which documents to show" aria-busy={pending} className="flex rounded-lg border border-[#aab0c6] md:border-white/50">
      {([["sample", "Sample data"], ["uploads", own]] as const).map(([group, label]) => (
        <button key={group} type="button" aria-pressed={current === group} disabled={pending} onClick={() => start(() => chooseData(group, path))}
          className={cn("min-h-11 px-3 text-sm whitespace-nowrap first:rounded-l-[7px] last:rounded-r-[7px] md:min-h-9",
            current === group ? "bg-primary font-semibold text-primary-foreground md:bg-background md:text-primary" : "hover:bg-background md:hover:bg-white/15")}>
          {label}
        </button>
      ))}
    </div>
  );
}
