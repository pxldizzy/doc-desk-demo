import { Skeleton } from "@/components/ui/skeleton";

export default function Loading() {
  return (
    <div role="status" aria-label="Loading the document" className="space-y-5">
      <Skeleton className="h-6 w-40" /><Skeleton className="h-9 w-80 max-w-full" />
      <div className="grid gap-10 lg:grid-cols-2"><Skeleton className="hidden h-130 lg:block" /><div className="space-y-4">{Array.from({ length: 8 }, (_, i) => <Skeleton key={i} className="h-10" />)}</div></div>
    </div>
  );
}
