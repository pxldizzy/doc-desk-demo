import { cn } from "@/lib/utils";

/** A titled part of a page. `sub` is a smaller part inside another one. */
export function Section({ title, sub, className, children }: { title: string; sub?: boolean; className?: string; children: React.ReactNode }) {
  const Heading = sub ? "h3" : "h2";
  return (
    <section aria-label={title} className={cn("min-w-0", className)}>
      <Heading className={sub ? "mb-2.5 font-semibold" : "mb-2 text-xl font-semibold md:text-[22px] md:leading-7"}>{title}</Heading>
      {children}
    </section>
  );
}
