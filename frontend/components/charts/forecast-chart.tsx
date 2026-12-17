"use client";

import { Area, CartesianGrid, ComposedChart, Line, ReferenceDot, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";

import { UNUSUAL_MARK, UnusualLegendItem, UnusualNote } from "@/components/charts/chart-view";
import type { ForecastResult, UnusualPoint } from "@/lib/api";
import { formatNumber } from "@/lib/format";

type Row = ForecastResult["rows"][number];

function ForecastTooltip({ active, payload, label, unusual }: { active?: boolean; payload?: { payload?: Row }[]; label?: string; unusual?: UnusualPoint[] }) {
  if (!active || !payload?.length) return null;
  const row = payload[0].payload;
  if (!row) return null;
  const isFuture = row.actual === undefined;
  return (
    <div className="min-w-40 rounded-lg bg-popover px-3 py-2 text-xs shadow-lg ring-1 ring-border">
      <p className="mb-1.5 font-medium">
        {label}
        {isFuture && <span className="ml-1.5 font-normal text-muted-foreground">forecast</span>}
      </p>
      {row.actual !== undefined && (
        <p className="flex justify-between gap-4 text-muted-foreground">
          Actual <span className="font-medium text-foreground tabular">{formatNumber(row.actual, { compact: false })}</span>
        </p>
      )}
      {isFuture && row.forecast !== undefined && (
        <>
          <p className="flex justify-between gap-4 text-muted-foreground">
            Forecast <span className="font-medium text-foreground tabular">{formatNumber(row.forecast, { compact: false })}</span>
          </p>
          {row.band && (
            <p className="flex justify-between gap-4 text-muted-foreground">
              80% range <span className="text-foreground tabular">{formatNumber(row.band[0])} – {formatNumber(row.band[1])}</span>
            </p>
          )}
        </>
      )}
      {!isFuture && <UnusualNote point={unusual?.find((a) => a.x === label)} />}
    </div>
  );
}

/** Legend for forecast charts; shown once above a grid of small multiples. */
export function ForecastLegend({ unusual = false }: { unusual?: boolean }) {
  return (
    <ul className="flex flex-wrap gap-x-4 gap-y-1 text-xs text-muted-foreground" aria-label="Legend">
      <li className="flex items-center gap-1.5">
        <span className="h-0.5 w-4 rounded bg-[var(--series-1)]" aria-hidden /> Actual
      </li>
      <li className="flex items-center gap-1.5">
        <span className="w-4 border-t-2 border-dashed border-[var(--series-1)]" aria-hidden /> Forecast
      </li>
      <li className="flex items-center gap-1.5">
        <span className="h-2.5 w-4 rounded-sm bg-[var(--series-1)] opacity-20" aria-hidden /> 80% likely range
      </li>
      {unusual && <UnusualLegendItem />}
    </ul>
  );
}

/** `yMax` shares one scale across small multiples; `legend={false}` when the legend is shown elsewhere. */
export function ForecastChart({ result, height = 320, yMax, legend = true }: { result: ForecastResult; height?: number; yMax?: number; legend?: boolean }) {
  const unusual = result.anomalies ?? [];
  return (
    <div className="flex flex-col gap-3">
      {legend && <ForecastLegend unusual={unusual.length > 0} />}
      <ResponsiveContainer width="100%" height={height}>
        <ComposedChart data={result.rows} margin={{ top: 8, right: 12, bottom: 4, left: 0 }}>
          <CartesianGrid stroke="var(--chart-grid)" vertical={false} />
          <XAxis dataKey="x" stroke="var(--chart-axis)" tick={{ fill: "var(--chart-label)", fontSize: 12 }} tickLine={false} minTickGap={24} />
          <YAxis stroke="var(--chart-axis)" tick={{ fill: "var(--chart-label)", fontSize: 12 }} tickLine={false} axisLine={false} width={52}
            domain={yMax !== undefined ? [(dataMin: number) => Math.min(0, dataMin), yMax] : undefined}
            tickFormatter={(v) => formatNumber(Number(v))} />
          <Tooltip content={<ForecastTooltip unusual={unusual} />} cursor={{ stroke: "var(--chart-axis)" }} />
          <Area dataKey="band" stroke="none" fill="var(--series-1)" fillOpacity={0.15} isAnimationActive={false} activeDot={false} />
          <Line dataKey="actual" stroke="var(--series-1)" strokeWidth={2} dot={false} isAnimationActive={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }} />
          <Line dataKey="forecast" stroke="var(--series-1)" strokeWidth={2} strokeDasharray="5 4" dot={false} isAnimationActive={false}
            activeDot={{ r: 4, strokeWidth: 2, stroke: "var(--chart-surface)" }} />
          {unusual.map((a) => (
            <ReferenceDot key={a.x} x={a.x} y={a.value} {...UNUSUAL_MARK} />
          ))}
        </ComposedChart>
      </ResponsiveContainer>
    </div>
  );
}
