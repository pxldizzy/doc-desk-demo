"use client";

import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { queueHref } from "@/lib/filters";
import { day as formatDay } from "@/lib/format";
import { OUTCOMES, type DayRow } from "./outcomes";

type Shape = { x?: number; y?: number; width?: number; height?: number; fill?: string; payload?: DayRow };

/** One outcome inside a column: a small gap above it, rounded only at the very top. */
function segment(index: number) {
  return function Segment({ x = 0, y = 0, width = 0, height = 0, fill, payload }: Shape) {
    if (height <= 0 || !payload) return <g />;
    const top = OUTCOMES.slice(index + 1).every((o) => payload[o.key] === 0);
    const gap = top ? 0 : Math.min(2, height / 3);
    const r = top ? Math.min(4, width / 2, height) : 0;
    const [t, b, right] = [y + gap, y + height, x + width];
    return <path fill={fill} d={`M${x},${b}V${t + r}Q${x},${t} ${x + r},${t}H${right - r}Q${right},${t} ${right},${t + r}V${b}Z`} />;
  };
}
const SEGMENTS = OUTCOMES.map((_, i) => segment(i));

function DayTooltip({ active, payload }: { active?: boolean; payload?: readonly { payload?: DayRow }[] }) {
  const row = payload?.[0]?.payload;
  if (!active || !row) return null;
  return (
    <div className="rounded-md border bg-background px-3 py-2 text-xs shadow-sm">
      <p className="mb-1 font-medium">{formatDay(row.day)}</p>
      {OUTCOMES.map((o) => (
        <p key={o.key} className="flex items-center gap-2">
          <span className="size-2 rounded-xs" style={{ background: o.color }} />{o.label}<span className="ml-auto pl-4 tabular-nums">{row[o.key]}</span>
        </p>
      ))}
    </div>
  );
}

export function PerDayChart({ rows }: { rows: DayRow[] }) {
  const router = useRouter();
  const max = Math.max(...rows.map((r) => OUTCOMES.reduce((a, o) => a + r[o.key], 0)));
  return (
    <div data-testid="per-day-chart">
      <ul className="mb-2 flex flex-wrap gap-x-4 gap-y-1 text-xs">
        {OUTCOMES.map((o) => <li key={o.key} className="flex items-center gap-1.5"><span className="size-2.5 rounded-xs" style={{ background: o.color }} />{o.label}</li>)}
      </ul>
      <div className="h-52 [&_.recharts-surface]:cursor-pointer">
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 208 }}>
          <BarChart data={rows} margin={{ top: 4, right: 4, bottom: 0, left: 0 }} barCategoryGap="20%"
            onClick={(state) => {
              const row = rows[Number(state?.activeTooltipIndex)];
              if (row && OUTCOMES.some((o) => row[o.key] > 0)) router.push(queueHref({ tab: "all", day: row.day }));
            }}>
            <CartesianGrid vertical={false} stroke="var(--border)" />
            <XAxis dataKey="day" tickFormatter={(d: string) => formatDay(d, false)} tickLine={false} axisLine={{ stroke: "var(--border)" }}
              tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} minTickGap={24} />
            <YAxis allowDecimals={false} domain={[0, max]} tickCount={max + 1 > 6 ? 5 : max + 1} width={24} tickLine={false} axisLine={false}
              tick={{ fontSize: 12, fill: "var(--muted-foreground)" }} />
            <Tooltip content={<DayTooltip />} cursor={{ fill: "var(--muted)" }} isAnimationActive={false} />
            {OUTCOMES.map((o, i) => <Bar key={o.key} dataKey={o.key} stackId="day" fill={o.color} maxBarSize={24} shape={SEGMENTS[i]} isAnimationActive={false} />)}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
