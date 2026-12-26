import Link from "next/link";
import { LoadError } from "@/components/retry";
import { Skeleton } from "@/components/ui/skeleton";
import { getReasons } from "@/lib/data";
import { queueHref } from "@/lib/filters";
import { REASON_LABEL } from "@/lib/format";

export const ReasonsLoading = () => <div className="space-y-4 pt-1">{[70, 60, 55, 45, 50, 45].map((w, i) => <Skeleton key={i} className="h-5" style={{ width: `${w}%` }} />)}</div>;

export async function Reasons() {
  const r = await getReasons();
  if (!r.ok) return <LoadError what="the reasons" />;
  if (r.data.length === 0) return <p className="text-muted-foreground">Nothing is stopped right now.</p>;
  return (
    <ul>
      {r.data.map(({ reason, documents }) => (
        <li key={reason}>
          <Link href={queueHref({ tab: "review", reason })} className="flex min-h-11 items-center justify-between gap-3 border-b hover:text-primary lg:min-h-9 lg:border-b-0">
            <span>{REASON_LABEL[reason]}</span><span data-testid="reason-count" className="font-semibold tabular-nums">{documents}</span>
          </Link>
        </li>
      ))}
    </ul>
  );
}
