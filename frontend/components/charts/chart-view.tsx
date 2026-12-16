"use client";

import {
  Area, AreaChart, Bar, BarChart, CartesianGrid, Line, LineChart, ReferenceDot, ResponsiveContainer, Scatter, ScatterChart,
  Tooltip, XAxis, YAxis, ZAxis,
} from "recharts";

import type { ChartType, Series, UnusualPoint } from "@/lib/api";
import { formatNumber, pretty } from "@/lib/format";

type Row = Record<string, string | number | null>;

/** Categorical colours in fixed order; "Other" is always neutral grey. */
export function seriesColor(index: number, name?: string) {
  if (name === "Other") return "var(--series-other)";
  return `var(--series-${(index % 8) + 1})`;
}

/** Ring drawn on unusual periods: hollow so the line or bar underneath stays visible. */
export const UNUSUAL_MARK = { r: 5, fill: "var(--chart-surface)", stroke: "var(--status-critical)", strokeWidth: 2 } as const;

/** "Unusual: 195% above the usual ~7.0K" */
export function unusualText(a: UnusualPoint) {
  const pct = a.expected ? Math.abs((a.value - a.expected) / a.expected) * 100 : null;
  return `Unusual: ${pct !== null ? `${Math.round(pct)}% ` : ""}${a.direction === "high" ? "above" : "below"} the usual ~${formatNumber(a.expected)}`;
}

export function UnusualLegendItem() {
  return (
    <li className="flex items-center gap-1.5">
      <span className="size-2.5 rounded-full border-2 border-[var(--status-critical)]" aria-hidden />
      Unusual period
    </li>
  );
}

export function UnusualNote({ point }: { point?: UnusualPoint }) {
  if (!point) return null;
  return (
    <p className="mt-1.5 flex items-center gap-1.5 border-t pt-1.5 text-foreground">
      <span className="size-2 shrink-0 rounded-full border-2 border-[var(--status-critical)]" aria-hidden />
      {unusualText(point)}
    </p>
  );
}

const AXIS = { stroke: "var(--chart-axis)", tick: { fill: "var(--chart-label)", fontSize: 12 }, tickLine: false };

export function Legend({ series, unusual = false }: { series: Series[]; unusual?: boolean }) {
  if (series.length < 2 && !unusual) return null;
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
      {series.length > 1 && series.map((s, i) => (
        <li key={s.key} className="flex items-center gap-1.5">
          <span className="size-2.5 rounded-sm" style={{ background: seriesColor(i, s.name) }} aria-hidden />
          {s.name}
        </li>
      ))}
      {unusual && <UnusualLegendItem />}
    </ul>
  );
}

interface TooltipEntry {
  dataKey?: string | number;
  name?: string | number;
  value?: number | string | (number | string)[];
  color?: string;
  payload?: Row;
}

function ChartTooltip({ active, payload, label, series, xLabel, unusual }: {
  active?: boolean;
  payload?: TooltipEntry[];
  label?: string | number;
  series: Series[];
  xLabel?: string;
  unusual?: UnusualPoint[];
}) {
  if (!active || !payload?.length) return null;
  const nameOf = (key: string | number | undefined) => series.find((s) => s.key === key)?.name ?? String(key ?? "");
  return (
    <div className="min-w-36 rounded-lg bg-popover px-3 py-2 text-xs shadow-lg ring-1 ring-border">
      {label !== undefined && label !== "" && (
        <p className="mb-1.5 font-medium text-foreground">
          {xLabel ? `${xLabel}: ` : ""}
          {label}
        </p>
      )}
      <ul className="flex flex-col gap-1">
        {payload.map((p, i) => (
          <li key={`${p.dataKey}-${i}`} className="flex items-center justify-between gap-4">
            <span className="flex items-center gap-1.5 text-muted-foreground">
              <span className="size-2 rounded-sm" style={{ background: p.color }} aria-hidden />
              {nameOf(p.dataKey)}
            </span>
            <span className="font-medium text-foreground tabular">
              {Array.isArray(p.value) ? p.value.map((v) => formatNumber(Number(v))).join(" – ") : formatNumber(Number(p.value), { compact: false })}
            </span>
          </li>
        ))}
      </ul>
      <UnusualNote point={unusual?.find((a) => a.x === label)} />
    </div>
  );
}

export function ChartView({
  type,
  data,
  series,
  xKey = "x",
  xKind = "category",
  height = 280,
  stacked = false,
  xLabel,
  unusual = [],
}: {
  type: ChartType;
  data: Row[];
  series: Series[];
  xKey?: string;
  xKind?: "time" | "category" | "numeric";
  height?: number;
  stacked?: boolean;
  xLabel?: string;
  /** Unusual periods to ring on a single-series time chart. */
  unusual?: UnusualPoint[];
}) {
  if (!data.length) {
    return <p className="py-12 text-center text-sm text-muted-foreground">No data for this selection.</p>;
  }
  // Only a single time series can be marked: with several series the ring would be ambiguous
  const marks = xKind === "time" && series.length === 1 && !stacked ? unusual : [];
  const dots = marks.map((a) => <ReferenceDot key={a.x} x={a.x} y={a.value} {...UNUSUAL_MARK} />);
  const tooltip = <Tooltip cursor={{ fill: "var(--muted)", stroke: "var(--chart-axis)" }} content={<ChartTooltip series={series} xLabel={xLabel} unusual={marks} />} />;
  const grid = <CartesianGrid stroke="var(--chart-grid)" vertical={false} />;
  const yAxis = <YAxis {...AXIS} axisLine={false} width={52} tickFormatter={(v) => formatNumber(Number(v))} />;

  if (type === "scatter") {
    // Up to three groups keep their own colour; the rest fold into grey "Other"
    const groups = Array.from(new Set(data.map((d) => String(d.group ?? ""))));
    const keep = groups.slice(0, 3);
    const buckets = new Map<string, Row[]>();
    data.forEach((d) => {
      const g = String(d.group ?? "");
      const key = keep.includes(g) ? g : "Other";
      buckets.set(key, [...(buckets.get(key) ?? []), d]);
    });
    const scatterSeries = Array.from(buckets.keys()).map((k) => ({ key: k, name: k || series[0]?.name || "Value" }));
    return (
      <div className="flex flex-col gap-3">
        <Legend series={scatterSeries} />
        <ResponsiveContainer width="100%" height={height}>
          <ScatterChart margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
            <CartesianGrid stroke="var(--chart-grid)" />
            <XAxis {...AXIS} type="number" dataKey="x" name={xKey} tickFormatter={(v) => formatNumber(Number(v))} domain={["auto", "auto"]} />
            <YAxis {...AXIS} type="number" dataKey="y" axisLine={false} width={52} tickFormatter={(v) => formatNumber(Number(v))} domain={["auto", "auto"]} />
            <ZAxis range={[36, 36]} />
            <Tooltip cursor={{ stroke: "var(--chart-axis)" }} content={<ScatterTooltip xLabel={xLabel} yLabel={series[0]?.name} />} />
            {scatterSeries.map((s, i) => (
              <Scatter key={s.key} name={s.name} data={buckets.get(s.key)} fill={seriesColor(i, s.name)} fillOpacity={0.7} stroke="var(--chart-surface)" strokeWidth={1} />
            ))}
          </ScatterChart>
        </ResponsiveContainer>
      </div>
    );
  }

  if (type === "line" || type === "area") {
    const Chart = type === "line" ? LineChart : AreaChart;
    return (
      <div className="flex flex-col gap-3">
        <Legend series={series} unusual={marks.length > 0} />
        <ResponsiveContainer width="100%" height={height}>
          <Chart data={data} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
            {grid}
            <XAxis {...AXIS} dataKey={xKey} minTickGap={24} />
            {yAxis}
            {tooltip}
            {series.map((s, i) =>
              type === "line" ? (
                <Line key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={seriesColor(i, s.name)} strokeWidth={2}
                  dot={data.length <= 2 ? { r: 4, strokeWidth: 2, stroke: "var(--chart-surface)", fill: seriesColor(i, s.name) } : false}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }} connectNulls isAnimationActive={false} />
              ) : (
                <Area key={s.key} type="monotone" dataKey={s.key} name={s.name} stroke={seriesColor(i, s.name)} strokeWidth={2}
                  fill={seriesColor(i, s.name)} fillOpacity={stacked ? 0.35 : 0.1} stackId={stacked ? "a" : undefined}
                  activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }} connectNulls isAnimationActive={false} />
              )
            )}
            {dots}
          </Chart>
        </ResponsiveContainer>
      </div>
    );
  }

  // Bars: horizontal when there are many or long category labels
  const longest = Math.max(...data.map((d) => String(d[xKey] ?? "").length));
  const horizontal = xKind === "category" && (data.length > 8 || longest > 12);
  const barHeight = horizontal ? Math.max(height, data.length * (series.length > 1 && !stacked ? 14 * series.length + 12 : 30) + 40) : height;
  const lastIndex = series.length - 1;
  return (
    <div className="flex flex-col gap-3">
      <Legend series={series} unusual={marks.length > 0} />
      <ResponsiveContainer width="100%" height={barHeight}>
        <BarChart data={data} layout={horizontal ? "vertical" : "horizontal"} margin={{ top: 8, right: 12, bottom: 4, left: 0 }} barCategoryGap="20%" barGap={2}>
          <CartesianGrid stroke="var(--chart-grid)" vertical={horizontal} horizontal={!horizontal} />
          {horizontal ? (
            <>
              <XAxis {...AXIS} type="number" axisLine={false} tickFormatter={(v) => formatNumber(Number(v))} />
              <YAxis {...AXIS} type="category" dataKey={xKey} width={Math.min(160, Math.max(60, longest * 7))}
                tickFormatter={(v) => (String(v).length > 22 ? `${String(v).slice(0, 21)}…` : String(v))} />
            </>
          ) : (
            <>
              <XAxis {...AXIS} dataKey={xKey} minTickGap={8} interval="preserveStartEnd" />
              {yAxis}
            </>
          )}
          {tooltip}
          {series.map((s, i) => {
            // Round only the data-end of the outermost segment; the baseline stays square
            const rounded = !stacked || i === lastIndex;
            const radius: [number, number, number, number] = rounded ? (horizontal ? [0, 4, 4, 0] : [4, 4, 0, 0]) : [0, 0, 0, 0];
            return (
              <Bar key={s.key} dataKey={s.key} name={s.name} fill={seriesColor(i, s.name)} radius={radius} maxBarSize={24}
                stackId={stacked ? "a" : undefined} stroke={stacked ? "var(--chart-surface)" : undefined} strokeWidth={stacked ? 1 : 0}
                isAnimationActive={false} />
            );
          })}
          {dots}
        </BarChart>
      </ResponsiveContainer>
    </div>
  );
}

function ScatterTooltip({ active, payload, xLabel, yLabel }: { active?: boolean; payload?: TooltipEntry[]; xLabel?: string; yLabel?: string }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload ?? {};
  return (
    <div className="rounded-lg bg-popover px-3 py-2 text-xs shadow-lg ring-1 ring-border">
      {row.group !== undefined && <p className="mb-1 font-medium">{String(row.group)}</p>}
      <p className="text-muted-foreground">
        {pretty(xLabel) || "x"}: <span className="font-medium text-foreground tabular">{formatNumber(Number(row.x), { compact: false })}</span>
      </p>
      <p className="text-muted-foreground">
        {yLabel || "y"}: <span className="font-medium text-foreground tabular">{formatNumber(Number(row.y), { compact: false })}</span>
      </p>
    </div>
  );
}
