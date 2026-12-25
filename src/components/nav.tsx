"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [{ href: "/overview", label: "Overview" }, { href: "/queue", label: "Queue" }];

export function Nav() {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex self-stretch">
      {ITEMS.map(({ href, label }) => {
        const active = path.startsWith(href) || (href === "/queue" && path.startsWith("/documents"));
        return (
          <Link key={href} href={href} aria-current={active ? "page" : undefined}
            className={cn("flex items-center border-b-2 px-3 text-sm", active ? "border-primary font-medium" : "border-transparent text-muted-foreground hover:text-foreground")}>
            {label}
          </Link>
        );
      })}
    </nav>
  );
}
