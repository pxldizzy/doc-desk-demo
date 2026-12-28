import Link from "next/link";
import type { Reason } from "@/lib/filters";
import { REASON_LABEL } from "@/lib/format";

const RESULT = { pass: ["No problem", "text-ok"], fail: ["Stopped here", "text-bad font-medium"], skipped: ["Not checked", "text-muted-foreground"] } as const;
const ORDER = { fail: 0, skipped: 1, pass: 2 };
export type Check = { code: Reason; result: keyof typeof RESULT; message: string | null; related_document_id: string | null };

/** All checks, failed ones first. `explain` adds the message under each failed one. */
export function Checks({ checks, explain }: { checks: Check[]; explain?: boolean }) {
  if (checks.length === 0) return <p className="text-muted-foreground">Checks have not run for this document.</p>;
  return (
    <ul className="divide-y border-y">
      {checks.toSorted((a, b) => ORDER[a.result] - ORDER[b.result]).map((c) => (
        <li key={c.code} className="py-2.5">
          <span className="flex justify-between gap-4"><span>{REASON_LABEL[c.code]}</span><span className={RESULT[c.result][1]}>{RESULT[c.result][0]}</span></span>
          {explain && c.result === "fail" && <span className="mt-0.5 block text-pretty text-muted-foreground">{c.message}</span>}
          {explain && c.result === "fail" && c.related_document_id && <Link href={`/documents/${c.related_document_id}`} className="inline-flex min-h-11 items-center text-primary underline underline-offset-2">Open the earlier document</Link>}
        </li>
      ))}
    </ul>
  );
}
