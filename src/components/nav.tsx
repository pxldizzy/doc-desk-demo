"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cn } from "@/lib/utils";

const ITEMS = [{ href: "/overview", label: "Overview" }, { href: "/queue", label: "Queue" }, { href: "/upload", label: "Upload" }, { href: "/quality", label: "Quality" }];

export function Nav({ upload }: { upload: boolean }) {
  const path = usePathname();
  return (
    <nav aria-label="Main" className="flex gap-0.5 md:gap-1">
      {ITEMS.filter((i) => upload || i.href !== "/upload").map(({ href, label }) => {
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
