import { Rows } from "@/components/queue/rows";
import { LoadError } from "@/components/retry";
import { getLatest } from "@/lib/data";

export async function Latest() {
  const r = await getLatest();
  if (!r.ok) return <LoadError what="the latest documents" />;
  if (r.data.length === 0) return <p className="text-sm text-muted-foreground">No documents yet. They will appear here as soon as the first one arrives.</p>;
  return <Rows rows={r.data} show={["status", "reason", "age"]} label="Latest documents" />;
}
