"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { AreaChart as AreaIcon, BarChart3, LineChart as LineIcon, ScatterChart as ScatterIcon } from "lucide-react";

import { useDataset, useFilters } from "@/components/app/dataset-context";
import { ErrorNote, PageHeader } from "@/components/app/states";
import { ChartCard } from "@/components/charts/chart-card";
import { ChartView } from "@/components/charts/chart-view";
import { aggregateTable, chartSubtitle } from "@/components/charts/helpers";
import { PinButton } from "@/components/charts/pin-button";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type AggregateResult, type Agg, type ChartType, type Grain, type PinSpec } from "@/lib/api";
import { pretty } from "@/lib/format";
import { isRatioMetric } from "@/lib/metrics";

const AGG_OPTIONS: { value: Agg; label: string }[] = [
  { value: "sum", label: "Sum" },
  { value: "mean", label: "Average" },
  { value: "median", label: "Median" },
  { value: "min", label: "Minimum" },
  { value: "max", label: "Maximum" },
  { value: "count", label: "Count rows" },
];

const GRAIN_OPTIONS = [
  { value: "", label: "Automatic" },
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "year", label: "Year" },
];

const CHART_TYPES: ChartType[] = ["bar", "line", "area", "scatter"];

function Explore() {
  const ds = useDataset();
  const searchParams = useSearchParams();
  const { metrics, dimensions, dates, default_metric } = ds.profile.roles;
  const { filters } = useFilters();

  // Starting settings can come from the address ("Open in Explore" in Ask AI); anything unknown is ignored
  const fromUrl = <T extends string>(key: string, allowed: readonly T[]) => allowed.find((v) => v === searchParams.get(key));
  const [type, setType] = useState<ChartType>(() => fromUrl("type", CHART_TYPES) ?? (dates.length ? "line" : "bar"));
  const [x, setX] = useState<string>(() => fromUrl("x", ds.profile.columns.map((c) => c.name)) ?? dates[0] ?? dimensions[0] ?? ds.profile.columns[0]?.name ?? "");
  const [y, setY] = useState<string>(() => fromUrl("y", metrics) ?? default_metric ?? "");
  const [agg, setAgg] = useState<Agg>(() => fromUrl("agg", AGG_OPTIONS.map((a) => a.value)) ?? (default_metric ? "sum" : "count"));
  const [breakdown, setBreakdown] = useState<string>(() => fromUrl("split", dimensions) ?? "");
  const [grain, setGrain] = useState<string>(() => fromUrl("grain", GRAIN_OPTIONS.map((g) => g.value)) ?? "");
  const [result, setResult] = useState<AggregateResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const xOptions = useMemo(() => {
    if (type === "scatter") return metrics.map((m) => ({ value: m, label: pretty(m) }));
    if (type === "line" || type === "area") return [...dates, ...dimensions].map((c) => ({ value: c, label: pretty(c) }));
    return [...dimensions, ...dates, ...ds.profile.columns.filter((c) => c.role === "text").map((c) => c.name)].map((c) => ({ value: c, label: pretty(c) }));
  }, [type, metrics, dates, dimensions, ds.profile.columns]);

  // Keep the selection valid when the chart type changes
  const effectiveX = xOptions.some((o) => o.value === x) ? x : xOptions[0]?.value ?? "";
  const effectiveY = type === "scatter" && y === effectiveX ? metrics.find((m) => m !== effectiveX) ?? "" : y;
  const isTime = dates.includes(effectiveX);

  useEffect(() => {
    if (!effectiveX || (agg !== "count" && !effectiveY && type !== "scatter")) return;
    let active = true;
    const timer = setTimeout(() => {
      setLoading(true);
      api
        .aggregate(ds.id, {
          x: effectiveX,
          y: agg === "count" && type !== "scatter" ? null : effectiveY || null,
          agg,
          breakdown: breakdown && breakdown !== effectiveX ? breakdown : null,
          grain: isTime && grain ? (grain as Grain) : null,
          chart_type: type,
          limit: 20,
          filters,
        })
        .then((r) => active && (setResult(r), setError(null)))
        .catch((e: Error) => active && setError(e.message))
        .finally(() => active && setLoading(false));
    }, 150);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [ds.id, type, effectiveX, effectiveY, agg, breakdown, grain, isTime, filters]);

  const title =
    type === "scatter"
      ? `${pretty(effectiveY)} vs ${pretty(effectiveX).toLowerCase()}`
      : agg === "count"
        ? `Rows by ${pretty(effectiveX).toLowerCase()}`
        : `${AGG_OPTIONS.find((a) => a.value === agg)?.label} of ${pretty(effectiveY).toLowerCase()} by ${pretty(effectiveX).toLowerCase()}`;

  // Same settings as the request above, so the pinned chart shows the same numbers
  const pin: PinSpec = {
    kind: "explore",
    title,
    chart_type: type,
    x: effectiveX,
    y: agg === "count" && type !== "scatter" ? null : effectiveY || null,
    agg,
    breakdown: breakdown && breakdown !== effectiveX ? breakdown : null,
    grain: isTime && grain ? (grain as Grain) : null,
    filters,
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Explore" description="Build any chart. Grouping runs on the server, so large files stay fast." />

      <div className="flex flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-border">
        <Segmented
          label="Chart"
          value={type}
          onChange={setType}
          options={[
            { value: "bar", label: "Bar", icon: <BarChart3 /> },
            { value: "line", label: "Line", icon: <LineIcon /> },
            { value: "area", label: "Area", icon: <AreaIcon /> },
            { value: "scatter", label: "Scatter", icon: <ScatterIcon /> },
          ]}
        />
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
          <Select label={type === "scatter" ? "X value" : "Group by"} value={effectiveX} onChange={setX} options={xOptions} />
          <Select label={type === "scatter" ? "Y value" : "Value"} value={effectiveY}
            onChange={(v) => {
              setY(v);
              if (isRatioMetric(ds.profile, v) && agg === "sum") setAgg("mean");
            }}
            options={metrics.filter((m) => type !== "scatter" || m !== effectiveX).map((m) => ({ value: m, label: pretty(m) }))}
            disabled={agg === "count" && type !== "scatter"} />
          {type !== "scatter" && <Select label="Calculation" value={agg} onChange={(v) => setAgg(v as Agg)} options={AGG_OPTIONS} />}
          <Select label={type === "scatter" ? "Colour by" : "Split by"} value={breakdown} onChange={setBreakdown} placeholder="None"
            options={dimensions.filter((d) => d !== effectiveX).map((d) => ({ value: d, label: pretty(d) }))} />
          {isTime && type !== "scatter" && <Select label="Time grain" value={grain} onChange={setGrain} options={GRAIN_OPTIONS} />}
        </div>
      </div>

      {error && <ErrorNote message={error} />}
      {!result && !error && <Skeleton className="h-96" />}
      {result && (
        <ChartCard title={title} subtitle={chartSubtitle(result)} table={aggregateTable(result)} actions={<PinButton spec={pin} disabled={loading || !!error} />} className={loading ? "opacity-60 transition-opacity" : ""}>
          <ChartView
            type={type}
            data={result.data}
            series={result.series}
            xKind={result.x_kind}
            stacked={!!result.breakdown && (type === "bar" || type === "area") && (agg === "sum" || agg === "count")}
            xLabel={pretty(result.x)}
            height={380}
            unusual={result.anomalies}
          />
        </ChartCard>
      )}
    </div>
  );
}

export default function ExplorePage() {
  return (
    <Suspense>
      <Explore />
    </Suspense>
  );
}
