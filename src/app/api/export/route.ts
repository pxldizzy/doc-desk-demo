import { refuseUnlessOwner } from "@/lib/auth";
import { FORMATS, toCsv, type ExportRow, type Format } from "@/lib/csv";
import { getSettings, queueArgs } from "@/lib/data";
import { exportStatuses, parseQueue } from "@/lib/filters";
import { getScope } from "@/lib/scope";
import { getSupabase } from "@/lib/supabase/server";

const STEP = 500;

/** Approved invoices as a CSV file, with the same filters as the Queue. Read with the rights of the person. */
export async function GET(request: Request) {
  const refusal = await refuseUnlessOwner();
  if (refusal) return refusal;
  const params = Object.fromEntries(new URL(request.url).searchParams);
  const filters = parseQueue(params);
  const statuses = exportStatuses(filters.tab);
  const format = (Object.keys(FORMATS) as Format[]).find((f) => f === params.format);
  if (!statuses.length || !format) return Response.json({ error: "Choose Approved, Auto-approved or All, and a format." }, { status: 422 });

  const [db, args, scope, settings] = await Promise.all([getSupabase(), queueArgs(filters), getScope(), getSettings()]);
  const rows: ExportRow[] = [];
  for (;;) {
    const { data, error } = await db.rpc("export_documents", { ...args, p_statuses: [...statuses] })
      .order("decided_at", { ascending: false }).order("id").range(rows.length, rows.length + STEP - 1);
    if (error && error.code !== "PGRST103") {
      console.error(`[export] ${error.code}`);
      return Response.json({ error: "The file could not be made. Try again." }, { status: 502 });
    }
    rows.push(...((data ?? []) as ExportRow[]));
    if ((data?.length ?? 0) < STEP) break;
  }
  const group = scope === "sample" ? "Sample data" : "My uploads";
  const name = `doc-desk-${group.toLowerCase().replace(" ", "-")}-${new Date().toISOString().slice(0, 10)}.csv`;
  return new Response(toCsv(rows, format, group, settings.ok ? settings.data.timezone : "UTC"), {
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${name}"`, "Cache-Control": "no-store" },
  });
}
