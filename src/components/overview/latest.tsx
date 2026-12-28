import Link from "next/link";
import { Rows } from "@/components/queue/rows";
import { LoadError } from "@/components/retry";
import { AutoRefresh } from "@/components/auto-refresh";
import { getLatest } from "@/lib/data";
import { stillReading } from "@/lib/format";
import { getScope } from "@/lib/scope";

export async function Latest() {
  const r = await getLatest();
  if (!r.ok) return <LoadError what="the latest documents" />;
  if (r.data.length === 0 && (await getScope()) === "guest") return <p className="text-muted-foreground">Nothing here yet. Open one of the sample invoices above.</p>;
  if (r.data.length === 0 && (await getScope()) !== "sample") {
    return <p className="text-muted-foreground">No uploads yet. <Link href="/upload" className="inline-flex min-h-11 items-center text-primary underline underline-offset-2">Upload an invoice</Link></p>;
  }
  if (r.data.length === 0) return <p className="text-muted-foreground">No documents yet. They will appear here as soon as the first one arrives.</p>;
  return <>{stillReading(r.data) && <AutoRefresh seconds={5} />}<Rows rows={r.data} show={["status", "age"]} label="Latest documents" /></>;
}
