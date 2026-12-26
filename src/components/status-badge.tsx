import { cn } from "@/lib/utils";
import { STATUS, type Status } from "@/lib/format";

const TONE = {
  ok: "text-ok", warn: "text-warn", bad: "text-bad", plain: "text-foreground",
};

export function StatusBadge({ status }: { status: Status }) {
  const { label, tone } = STATUS[status];
  return <span className={cn("whitespace-nowrap", TONE[tone])}>{label}</span>;
}
