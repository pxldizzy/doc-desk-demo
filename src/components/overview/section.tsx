import { cn } from "@/lib/utils";

export function Section({ title, note, className, children }: { title: string; note?: string; className?: string; children: React.ReactNode }) {
  return (
    <section aria-label={title} className={cn("min-w-0", className)}>
      <h2 className="mb-3 flex flex-wrap items-baseline gap-x-2 text-sm font-semibold">
        {title}{note && <span className="font-normal text-muted-foreground">{note}</span>}
      </h2>
      {children}
    </section>
  );
}
