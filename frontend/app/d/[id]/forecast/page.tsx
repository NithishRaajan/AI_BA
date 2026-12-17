"use client";

import { useEffect, useState } from "react";
import { CalendarX2, CheckCircle2, Info, TriangleAlert } from "lucide-react";

import { useDataset, useFilters } from "@/components/app/dataset-context";
import { EmptyState, ErrorNote, PageHeader } from "@/components/app/states";
import { ChartCard } from "@/components/charts/chart-card";
import { ForecastChart, ForecastLegend } from "@/components/charts/forecast-chart";
import { StatTile } from "@/components/stat-tile";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type ForecastResult, type Grain, type SegmentForecast } from "@/lib/api";
import { filtersKey } from "@/lib/filters";
import { formatNumber, formatPct, pretty } from "@/lib/format";
import { isRatioMetric } from "@/lib/metrics";

const GRAINS = [
  { value: "", label: "Automatic" },
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
];

/** Highest value shown in any segment chart, so the small multiples share one scale. */
function sharedMax(result: SegmentForecast): number {
  let max = 0;
  for (const seg of result.segments)
    for (const r of seg.rows) max = Math.max(max, r.actual ?? 0, r.forecast ?? 0, r.band?.[1] ?? 0);
  return max;
}

function SegmentGrid({ result, sameScale }: { result: SegmentForecast; sameScale: boolean }) {
  const yMax = sameScale ? sharedMax(result) : undefined;
  const anyUnusual = result.segments.some((s) => (s.anomalies ?? []).length > 0);
  return (
    <div className="flex flex-col gap-3">
      <ForecastLegend unusual={anyUnusual} />
      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        {result.segments.map((seg) => {
          const next = seg.forecast[0];
          const parts = [
            seg.share !== null ? `${formatPct(seg.share * 100, 0)} of ${result.agg === "sum" ? "total" : "rows"}` : null,
            `next ${result.grain}: ${formatNumber(next.value)}`,
            seg.summary.aggregate_over_horizon && seg.summary.change_pct !== null
              ? `${formatPct(seg.summary.change_pct, 0, true)} over ${result.horizon} ${result.grain}s vs ${seg.summary.compare_label}`
              : null,
          ];
          return (
            <ChartCard key={seg.value} title={`${pretty(result.segment_by)}: ${seg.value}`} subtitle={parts.filter(Boolean).join(" · ")}
              table={{
                columns: [{ key: "x", label: "Period" }, { key: "value", label: "Forecast" }, { key: "lower", label: "Low (80%)" }, { key: "upper", label: "High (80%)" }],
                rows: seg.forecast,
              }}>
              <ForecastChart result={seg} height={200} yMax={yMax} legend={false} />
            </ChartCard>
          );
        })}
      </div>
    </div>
  );
}

export default function ForecastPage() {
  const ds = useDataset();
  const { metrics, dates, dimensions, default_metric } = ds.profile.roles;
  const [metric, setMetric] = useState(default_metric ?? "__count__");
  const [agg, setAgg] = useState<"sum" | "mean">("sum");
  const [dateCol, setDateCol] = useState(dates[0] ?? "");
  const [grain, setGrain] = useState("");
  const [horizon, setHorizon] = useState("");
  const [splitBy, setSplitBy] = useState("");
  const [sameScale, setSameScale] = useState(true);
  const [result, setResult] = useState<ForecastResult | null>(null);
  const [segResult, setSegResult] = useState<SegmentForecast | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const { filters } = useFilters();

  // Fade the old result while a new one loads
  const requestKey = [metric, agg, dateCol, grain, horizon, splitBy, filtersKey(filters)].join("|");
  const shown = splitBy ? segResult : result;
  const loading = loadedKey !== requestKey && shown !== null;

  useEffect(() => {
    if (!dateCol) return;
    let active = true;
    const body = {
      date_column: dateCol,
      metric: metric === "__count__" ? null : metric,
      agg: (metric === "__count__" ? "count" : agg) as "sum" | "mean" | "count",
      grain: (grain || null) as Grain | null,
      horizon: horizon ? Number(horizon) : null,
      filters,
    };
    const done = (err: string | null) => active && (setError(err), setLoadedKey(requestKey));
    if (splitBy) {
      api
        .forecastSegments(ds.id, { ...body, segment_by: splitBy })
        .then((r) => active && (setSegResult(r), done(null)))
        .catch((e: Error) => active && (setSegResult(null), done(e.message)));
    } else {
      api
        .forecast(ds.id, body)
        .then((r) => active && (setResult(r), done(null)))
        .catch((e: Error) => active && (setResult(null), done(e.message)));
    }
    return () => {
      active = false;
    };
  }, [ds.id, metric, agg, dateCol, grain, horizon, splitBy, filters, requestKey]);

  if (!dates.length) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Forecast" />
        <EmptyState icon={<CalendarX2 />} title="This dataset has no date column" body="Forecasting needs a column of dates to learn the pattern over time." />
      </div>
    );
  }

  const bt = result?.backtest;
  const isBaseline = result?.method.startsWith("Seasonal naive") ?? false;
  const beatsBaseline = !isBaseline && bt && bt.mape !== null && bt.baseline_mape !== null ? bt.mape <= bt.baseline_mape : null;

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Forecast" description="Picks the model that best predicted your recent history, then projects forward with a likely range." />

      <div className="grid gap-3 rounded-xl bg-card p-4 ring-1 ring-border sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-6">
        <Select label="Metric" value={metric}
          onChange={(v) => {
            setMetric(v);
            if (isRatioMetric(ds.profile, v)) setAgg("mean");
          }}
          options={[...metrics.map((m) => ({ value: m, label: pretty(m) })), { value: "__count__", label: "Number of rows" }]} />
        <Select label="Calculation" value={agg} onChange={(v) => setAgg(v as "sum" | "mean")} disabled={metric === "__count__"}
          options={[{ value: "sum", label: "Total per period" }, { value: "mean", label: "Average per period" }]} />
        <Select label="Date column" value={dateCol} onChange={setDateCol} options={dates.map((d) => ({ value: d, label: pretty(d) }))} />
        <Select label="Period" value={grain} onChange={setGrain} options={GRAINS} />
        <Select label="Periods ahead" value={horizon} onChange={setHorizon}
          options={[{ value: "", label: "Automatic" }, ...[3, 6, 8, 12, 24].map((h) => ({ value: String(h), label: String(h) }))]} />
        <Select label="Split by" value={splitBy} onChange={setSplitBy}
          options={[{ value: "", label: "Nothing (one forecast)" }, ...dimensions.map((d) => ({ value: d, label: pretty(d) }))]} />
      </div>

      {error && <ErrorNote message={error} />}
      {!shown && !error && <Skeleton className="h-96" />}

      {splitBy && segResult && (
        <div className={`flex flex-col gap-4 ${loading ? "opacity-60 transition-opacity" : ""}`}>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted-foreground">
              {segResult.series_label} per {segResult.grain}, forecast for each {pretty(segResult.segment_by).toLowerCase()}
              {segResult.other_segments > 0 && ` (largest ${segResult.segments.length + segResult.skipped.length} of ${segResult.total_segments})`}.
            </p>
            <label className="flex items-center gap-2 text-sm text-muted-foreground">
              <input type="checkbox" className="size-4 accent-[var(--series-1)]" checked={sameScale} onChange={(e) => setSameScale(e.target.checked)} />
              Same scale for all charts
            </label>
          </div>
          {segResult.segments.length > 0 ? (
            <SegmentGrid result={segResult} sameScale={sameScale} />
          ) : (
            <EmptyState icon={<CalendarX2 />} title="No segment had enough history" body="Try a smaller period, or widen the filters." />
          )}
          <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
            <li className="flex items-start gap-2">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              Each segment gets its own best-fitting model. Periods where a segment had no rows count as zero, so every chart covers the same dates.
            </li>
            {segResult.skipped.map((s) => (
              <li key={s.value} className="flex items-start gap-2">
                <TriangleAlert className="mt-0.5 size-4 shrink-0" aria-hidden />
                {s.value}: {s.reason}
              </li>
            ))}
          </ul>
        </div>
      )}

      {!splitBy && result && (
        <div className={`flex flex-col gap-6 ${loading ? "opacity-60 transition-opacity" : ""}`}>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile label={`Next ${result.grain} (${result.forecast[0].x})`} value={formatNumber(result.forecast[0].value)}
              hint={`likely ${formatNumber(result.forecast[0].lower)} – ${formatNumber(result.forecast[0].upper)}`} />
            {result.summary.aggregate_over_horizon ? (
              <StatTile label={`Next ${result.horizon} ${result.grain}s, total`} value={formatNumber(result.summary.next_total)}
                change={result.summary.change_pct} hint={`vs ${result.summary.compare_label}`} />
            ) : (
              <StatTile label={`In ${result.horizon} ${result.grain}s`} value={formatNumber(result.forecast[result.forecast.length - 1].value)} />
            )}
            <div className="flex flex-col gap-1 rounded-xl bg-card p-4 ring-1 ring-border">
              <span className="text-xs font-medium text-muted-foreground">Accuracy on recent history</span>
              <span className="text-2xl font-semibold tracking-tight">{bt?.mape != null ? `±${formatPct(bt.mape, 1)}` : "—"}</span>
              {isBaseline && (
                <span className="flex items-center gap-1 text-xs text-muted-foreground">
                  <Info className="size-3.5" aria-hidden /> Repeating last year beat the smoothing models here
                </span>
              )}
              {beatsBaseline !== null && (
                <span className={`flex items-center gap-1 text-xs ${beatsBaseline ? "text-up" : "text-muted-foreground"}`}>
                  {beatsBaseline ? <CheckCircle2 className="size-3.5" aria-hidden /> : <TriangleAlert className="size-3.5" aria-hidden />}
                  {beatsBaseline ? "As good as or better than" : "Not better than"} a simple baseline ({formatPct(bt!.baseline_mape, 1)})
                </span>
              )}
            </div>
          </div>

          <ChartCard title={`${result.series_label} — forecast`} subtitle={`${result.method} · per ${result.grain}`}
            table={{
              columns: [{ key: "x", label: "Period" }, { key: "value", label: "Forecast" }, { key: "lower", label: "Low (80%)" }, { key: "upper", label: "High (80%)" }],
              rows: result.forecast,
            }}>
            <ForecastChart result={result} />
          </ChartCard>

          <ul className="flex flex-col gap-1.5 text-sm text-muted-foreground">
            <li className="flex items-start gap-2">
              <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
              The shaded band is where the value is expected to land 8 times out of 10. It widens the further ahead you look.
            </li>
            {bt && (
              <li className="flex items-start gap-2">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                Accuracy was measured by hiding the last {bt.holdout} {result.grain}s, forecasting them, and comparing with what actually happened.
              </li>
            )}
            {result.partial_period_dropped && (
              <li className="flex items-start gap-2">
                <Info className="mt-0.5 size-4 shrink-0" aria-hidden />
                {result.partial_period_dropped} is incomplete, so it was left out of the history.
              </li>
            )}
          </ul>
        </div>
      )}
    </div>
  );
}
