"use client";

import { useRouter } from "next/navigation";
import { Bar, BarChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { queueHref } from "@/lib/filters";
import { day as formatDay } from "@/lib/format";
import { DayTooltip } from "./day-tooltip";
import { OUTCOMES, dayTotal, type DayRow } from "./outcomes";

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

function ColumnTooltip({ active, payload }: { active?: boolean; payload?: readonly { payload?: DayRow }[] }) {
  const row = payload?.[0]?.payload;
  return active && row ? <DayTooltip row={row} /> : null;
}

const AXIS = 26; // room for the numbers on the left
const EDGE = 4;

/** Ordinary stacked columns: for 90 days, or when some day has too many documents for blocks. */
export function PerDayChart({ rows }: { rows: DayRow[] }) {
  const router = useRouter();
  const max = Math.max(...rows.map(dayTotal));
  return (
    // The day comes from the place of the click: the chart's own state lags behind quick clicks and taps.
    <div className="h-52 [&_.recharts-surface]:cursor-pointer" onClick={(e) => {
      const box = e.currentTarget.getBoundingClientRect();
      const row = rows[Math.floor(((e.clientX - box.left - AXIS) / (box.width - AXIS - EDGE)) * rows.length)];
      if (row && dayTotal(row) > 0) router.push(queueHref({ tab: "all", day: row.day }));
    }}>
      <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 320, height: 208 }}>
        <BarChart data={rows} margin={{ top: 4, right: EDGE, bottom: 0, left: 0 }} barCategoryGap="20%">
          <CartesianGrid vertical={false} stroke="var(--border)" />
          <XAxis dataKey="day" tickFormatter={(d: string) => formatDay(d, false)} tickLine={false} axisLine={{ stroke: "var(--border)" }}
            tick={{ fontSize: 14, fill: "var(--muted-foreground)" }} minTickGap={24} />
          <YAxis allowDecimals={false} domain={[0, max]} tickCount={max + 1 > 6 ? 5 : max + 1} width={AXIS} tickLine={false} axisLine={false}
            tick={{ fontSize: 14, fill: "var(--muted-foreground)" }} />
          <Tooltip content={<ColumnTooltip />} cursor={{ fill: "var(--muted)" }} isAnimationActive={false} />
          {OUTCOMES.map((o, i) => <Bar key={o.key} dataKey={o.key} stackId="day" fill={o.color} maxBarSize={24} shape={SEGMENTS[i]} isAnimationActive={false} />)}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}
