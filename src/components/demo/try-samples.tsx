import { LoadError } from "@/components/retry";
import { requireRole } from "@/lib/auth";
import { getDemoCopies } from "@/lib/data";
import { DEMO, DEMO_RECORDED_ON, demoPath } from "@/lib/demo";
import { day } from "@/lib/format";
import { Samples } from "./samples";

/** The first thing a guest sees. The owner has uploads instead. */
export async function TrySamples() {
  if ((await requireRole()) !== "guest") return null;
  const r = await getDemoCopies();
  return (
    <section aria-label="Try 5 sample invoices" className="rounded-xl bg-accent px-4 py-4 md:px-7 md:py-6">
      <h2 className="text-lg leading-6 font-semibold md:text-[22px] md:leading-7">Try 5 sample invoices</h2>
      <p className="mt-1 mb-2 text-pretty text-soft-foreground md:mb-4">Open one and see why it passes or stops. The AI response was recorded on {day(DEMO_RECORDED_ON)}, the checks run now.</p>
      {r.ok ? <div className="md:-mx-4"><Samples samples={DEMO.map((d) => ({ name: d.name, title: d.title, about: d.about, status: r.data.find((c) => c.shared_file === demoPath(d.file))?.status ?? null }))} /></div> : <LoadError what="the sample invoices" />}
    </section>
  );
}
