"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [{ href: "/overview", label: "Overview" }, { href: "/queue", label: "Queue" }];

export function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-0.5 md:gap-1">
      {ITEMS.map(({ href, label }) => {
        const active = path.startsWith(href) || (href === "/queue" && path.startsWith("/documents"));
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={cn("flex min-h-11 items-center rounded-lg px-2.75 md:px-3.5", active ? "bg-background font-semibold text-primary" : "hover:bg-white/15")}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
