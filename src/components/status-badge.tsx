import { cn } from "@/lib/utils";
import { STATUS, type Status } from "@/lib/format";

const TONE = {
  ok: "bg-ok-soft text-ok", warn: "bg-warn-soft text-warn", bad: "bg-bad-soft text-bad", plain: "bg-muted text-foreground",
};

export function StatusBadge({ status }: { status: Status }) {
  const { label, tone } = STATUS[status];
  return <span className={cn("inline-block rounded px-1.5 py-0.5 text-xs font-medium whitespace-nowrap", TONE[tone])}>{label}</span>;
}
