import Link from "next/link";
import { StatusBadge } from "@/components/status-badge";
import { Skeleton } from "@/components/ui/skeleton";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import type { Row } from "@/lib/data";
import { REASON_LABEL, day, duration, money, sourceLabel } from "@/lib/format";
import { cn } from "@/lib/utils";

export type Column = "date" | "status" | "reason" | "source" | "age" | "time";
const HEAD: Record<Column, string> = { date: "Date", status: "Status", reason: "Reason", source: "Source", age: "Age", time: "Decision time" };
const RIGHT: Column[] = ["age", "time"];

/** A document still waiting for the AI has no number yet; that is not the same as a missing one. */
const number = (r: Row, none: string) => r.invoice_number ?? (r.status === "received" || r.status === "extracting" ? <span className="text-muted-foreground">Not read yet</span> : none);
const reasonText = (r: Row) => (r.primary_reason ? REASON_LABEL[r.primary_reason] : null);
const Reason = ({ row }: { row: Row }) => {
  const text = reasonText(row);
  if (!text && row.status === "needs_review") return <span className="text-ok">Checks pass</span>;
  if (!text) return <span className="text-muted-foreground">—</span>;
  return <span className={cn(row.is_bank_change && row.status === "needs_review" && "font-semibold text-bad")}>{text}</span>;
};

function cell(row: Row, column: Column) {
  switch (column) {
    case "date": return day(row.issue_date);
    case "status": return <StatusBadge status={row.status} />;
    case "reason": return <Reason row={row} />;
    case "source": return sourceLabel(row.source, row.scope);
    case "age": return duration(row.age_seconds);
    case "time": return duration(row.decision_seconds);
  }
}

/** A dense table on wide screens, a list of cards on phones. The whole row opens the document. */
export function Rows({ rows, show, label }: { rows: Row[]; show: Column[]; label: string }) {
  return (
    <>
      <div className="hidden md:block">
        <Table aria-label={label}>
          <TableHeader>
            <TableRow>
              <TableHead className="pl-0">Supplier</TableHead>
              <TableHead>Number</TableHead>
              {show.includes("date") && <TableHead>Date</TableHead>}
              <TableHead className="text-right">Total</TableHead>
              {show.filter((c) => c !== "date").map((c) => <TableHead key={c} className={cn(RIGHT.includes(c) && "text-right")}>{HEAD[c]}</TableHead>)}
            </TableRow>
          </TableHeader>
          <TableBody className="tabular-nums">
            {rows.map((row) => (
              <TableRow key={row.id} data-testid="row" className="relative">
                <TableCell className="max-w-64 truncate pl-0 font-semibold">
                  <Link href={`/documents/${row.id}`} className="after:absolute after:inset-0 focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:-outline-offset-2 focus-visible:after:outline-ring">{row.supplier_name ?? row.file_name}</Link>
                </TableCell>
                <TableCell>{number(row, "—")}</TableCell>
                {show.includes("date") && <TableCell>{day(row.issue_date)}</TableCell>}
                <TableCell className="text-right">{money(row.total, row.currency)}</TableCell>
                {show.filter((c) => c !== "date").map((c) => <TableCell key={c} className={cn(RIGHT.includes(c) && "text-right")}>{cell(row, c)}</TableCell>)}
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
      <ul aria-label={label} className="divide-y border-b md:hidden">
        {rows.map((row) => (
          <li key={row.id} data-testid="card">
            <Link href={`/documents/${row.id}`} className="block py-3 tabular-nums">
              <span className="flex justify-between gap-3">
                <span className="min-w-0 truncate font-semibold">{row.supplier_name ?? row.file_name}</span>
                <span className="shrink-0">{money(row.total, row.currency)}</span>
              </span>
              {show.includes("date") && (
                <span className="mt-0.5 flex justify-between gap-3 text-muted-foreground">
                  <span className="min-w-0 truncate">{number(row, "No number")}</span>
                  <span className="shrink-0">{day(row.issue_date)}</span>
                </span>
              )}
              <span className="mt-0.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  {show.includes("status") && <StatusBadge status={row.status} />}
                  {show.includes("reason") && (reasonText(row) || row.status === "needs_review") && <Reason row={row} />}
                </span>
                <span className="ml-auto text-muted-foreground">{show.includes("time") && row.decision_seconds !== null ? `Decided in ${duration(row.decision_seconds)}` : `${duration(row.age_seconds)} old`}</span>
              </span>
            </Link>
          </li>
        ))}
      </ul>
    </>
  );
}

export const RowsLoading = ({ count }: { count: number }) => (
  <div role="status" aria-label="Loading documents" className="border-b">
    {Array.from({ length: count }, (_, i) => <div key={i} className="flex h-17 items-center gap-6 border-t md:h-10.5"><Skeleton className="h-4 w-1/3" /><Skeleton className="h-4 w-1/6" /><Skeleton className="ml-auto h-4 w-1/5" /></div>)}
  </div>
);
