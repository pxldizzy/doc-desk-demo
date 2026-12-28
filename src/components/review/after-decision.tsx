import Link from "next/link";
import { z } from "zod";
import { requireRole } from "@/lib/auth";
import { getDocument } from "@/lib/data";
import { getScope } from "@/lib/scope";
import { ReturnButton } from "./return-button";

/** The strip above the next document: what was just decided, and the way back. */
export async function AfterDecision({ id }: { id: string | string[] | undefined }) {
  if (typeof id !== "string" || !z.uuid().safeParse(id).success || (await requireRole()) !== "owner") return null;
  const r = await getDocument(id);
  const doc = r.ok ? r.data.document : null;
  if (!doc || doc.scope !== (await getScope()) || (doc.status !== "approved" && doc.status !== "rejected")) return null;
  const name = doc.suppliers?.name ?? doc.invoices?.supplier_name ?? doc.file_name;
  return (
    <div role="status" className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-xl bg-accent px-4 py-2.5">
      <p className="min-w-0 break-words"><span className={doc.status === "approved" ? "font-semibold text-ok" : "font-semibold text-bad"}>{doc.status === "approved" ? "Approved" : "Rejected"}:</span>{" "}
        <Link href={`/documents/${id}`} className="underline underline-offset-2">{name}{doc.invoices?.invoice_number && `, ${doc.invoices.invoice_number}`}</Link></p>
      <ReturnButton id={id} version={doc.version} />
    </div>
  );
}
