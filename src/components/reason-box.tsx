import type { Reason } from "@/lib/filters";
import { REASON_LABEL } from "@/lib/format";
import { cn } from "@/lib/utils";

type Props = { reason: Reason; message: string | null; knownBank: string | null; invoiceBank: string | null; children?: React.ReactNode };

/** Why a document stopped. A changed bank account shows both endings side by side. */
export function ReasonBox({ reason, message, knownBank, invoiceBank, children }: Props) {
  const bank = reason === "bank_changed";
  return (
    <div className="rounded-[10px] bg-background px-3.5 py-3 md:px-4.5 md:py-4">
      <p className={cn("font-semibold", bank && "text-bad")}>{REASON_LABEL[reason]}</p>
      {bank && knownBank && invoiceBank ? (
        <dl className="mt-2 grid grid-cols-2 gap-3 text-[17px] leading-6 tabular-nums md:flex md:gap-8 md:text-[19px]">
          <div><dt className="text-sm text-muted-foreground">Earlier invoices</dt><dd className="font-medium">ends in {knownBank}</dd></div>
          <div><dt className="text-sm text-muted-foreground">This invoice</dt><dd className="font-semibold text-bad">ends in {invoiceBank}</dd></div>
        </dl>
      ) : <p className="mt-1 text-pretty">{message}</p>}
      {children}
    </div>
  );
}
