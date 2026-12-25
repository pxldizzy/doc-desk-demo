"use client";

import { useEffect, useRef } from "react";

/** On phones the tabs scroll sideways; this keeps the chosen one in view. */
export function TabStrip({ active, children }: { active: string; children: React.ReactNode }) {
  const ref = useRef<HTMLElement>(null);
  useEffect(() => {
    const strip = ref.current;
    const tab = strip?.querySelector<HTMLElement>("[aria-current]");
    if (strip && tab) strip.scrollLeft = tab.offsetLeft - (strip.clientWidth - tab.offsetWidth) / 2;
  }, [active]);
  return (
    <nav ref={ref} aria-label="Queue tabs" className="relative -mx-4 flex overflow-x-auto px-4 shadow-[inset_0_-1px_var(--border)] [scrollbar-width:none]">
      {children}
    </nav>
  );
}
