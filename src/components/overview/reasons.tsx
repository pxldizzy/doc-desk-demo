import Link from "next/link";
import { LoadError } from "@/components/retry";
import { Skeleton } from "@/components/ui/skeleton";
import { getReasons } from "@/lib/data";
import { queueHref } from "@/lib/filters";
import { REASON_LABEL } from "@/lib/format";

export const ReasonsLoading = () => <div className="space-y-4">{[80, 60, 45, 45].map((w, i) => <Skeleton key={i} className="h-7" style={{ width: `${w}%` }} />)}</div>;

export async function Reasons() {
  const r = await getReasons();
  if (!r.ok) return <LoadError what="the reasons" />;
  if (r.data.length === 0) return <p className="text-sm text-muted-foreground">Nothing is stopped right now.</p>;
  const max = Math.max(...r.data.map((x) => x.documents));
  return (
    <ul>
      {r.data.map(({ reason, documents }) => (
        <li key={reason}>
          <Link href={queueHref({ tab: "review", reason })} className="block rounded px-1 py-1.5 hover:bg-accent">
            <span className="flex justify-between gap-3 text-sm"><span>{REASON_LABEL[reason]}</span><span className="tabular-nums">{documents}</span></span>
            <span aria-hidden className="mt-1 block h-2 rounded-r bg-primary" style={{ width: `${(documents / max) * 100}%` }} />
          </Link>
        </li>
      ))}
    </ul>
  );
}
