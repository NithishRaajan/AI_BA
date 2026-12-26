"use client";

import { useEffect, useState } from "react";
import { CalendarX2, Info, Sparkles } from "lucide-react";

import { useDataset, useFilters } from "@/components/app/dataset-context";
import { EmptyState, ErrorNote, PageHeader } from "@/components/app/states";
import { ChartCard } from "@/components/charts/chart-card";
import { DriverBars } from "@/components/charts/driver-bars";
import { StatTile } from "@/components/stat-tile";
import { Select } from "@/components/ui/select";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type DriversResult, type Grain } from "@/lib/api";
import { filtersKey } from "@/lib/filters";
import { formatNumber, formatSigned, pretty } from "@/lib/format";
import { useLanguage } from "@/lib/language";
import { isRatioMetric } from "@/lib/metrics";

const GRAINS = [
  { value: "", label: "Automatic" },
  { value: "day", label: "Day" },
  { value: "week", label: "Week" },
  { value: "month", label: "Month" },
  { value: "quarter", label: "Quarter" },
  { value: "year", label: "Year" },
];

export default function InsightsPage() {
  const ds = useDataset();
  const { metrics, dates, default_metric } = ds.profile.roles;
  const [metric, setMetric] = useState(default_metric ?? "__count__");
  const [dateCol, setDateCol] = useState(dates[0] ?? "");
  const [grain, setGrain] = useState("");
  const [result, setResult] = useState<DriversResult | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loadedKey, setLoadedKey] = useState("");
  const { filters } = useFilters();
  // The explanation is written in the answer language
  const language = useLanguage();

  // Fade the old result while a new one loads
  const requestKey = [metric, dateCol, grain, filtersKey(filters), language].join("|");
  const loading = loadedKey !== requestKey && result !== null;

  useEffect(() => {
    if (!dateCol) return;
    let active = true;
    api
      .drivers(ds.id, {
        date_column: dateCol,
        metric: metric === "__count__" ? null : metric,
        agg: metric === "__count__" ? "count" : "sum",
        grain: (grain || null) as Grain | null,
        filters,
      })
      .then((r) => active && (setResult(r), setError(null)))
      .catch((e: Error) => active && (setError(e.message), setResult(null)))
      .finally(() => active && setLoadedKey(requestKey));
    return () => {
      active = false;
    };
  }, [ds.id, metric, dateCol, grain, filters, requestKey]);

  if (!dates.length) {
    return (
      <div className="flex flex-col gap-6">
        <PageHeader title="Why it changed" />
        <EmptyState icon={<CalendarX2 />} title="This dataset has no date column"
          body="Change analysis compares one period with the one before it, so it needs a column of dates (for example an order date)." />
      </div>
    );
  }

  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Why it changed" description="Compares the latest full period with the one before it, and shows which segments explain the difference." />

      <div className="grid gap-3 rounded-xl bg-card p-4 ring-1 ring-border sm:grid-cols-3">
        <Select label="Metric" value={metric} onChange={setMetric}
          options={[...metrics.filter((m) => !isRatioMetric(ds.profile, m)).map((m) => ({ value: m, label: `Total ${pretty(m).toLowerCase()}` })), { value: "__count__", label: "Number of rows" }]} />
        <Select label="Date column" value={dateCol} onChange={setDateCol} options={dates.map((d) => ({ value: d, label: pretty(d) }))} />
        <Select label="Compare by" value={grain} onChange={setGrain} options={GRAINS} />
      </div>

      {error && <ErrorNote message={error} />}
      {!result && !error && <Skeleton className="h-96" />}

      {result && (
        <div className={`flex flex-col gap-6 ${loading ? "opacity-60 transition-opacity" : ""}`}>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile label={`${result.series_label} · ${result.current.label}`} value={formatNumber(result.current.value)} change={result.change_pct}
              hint={`vs ${result.previous.label}`} />
            <StatTile label={`${result.series_label} · ${result.previous.label}`} value={formatNumber(result.previous.value)} />
            <StatTile label="Difference" value={formatSigned(result.change)} hint={`per ${result.grain}`} />
          </div>

          {result.skipped_partial_period && (
            <p className="flex items-center gap-2 text-sm text-muted-foreground">
              <Info className="size-4" aria-hidden />
              {result.skipped_partial_period} is still in progress, so it was left out to keep the comparison fair.
            </p>
          )}

          {result.narrative && (
            <div className="flex gap-3 rounded-xl bg-accent/60 p-4 text-sm ring-1 ring-primary/15">
              <Sparkles className="mt-0.5 size-4 shrink-0 text-accent-foreground" aria-hidden />
              <p className="leading-relaxed">{result.narrative}</p>
            </div>
          )}

          {result.top_drivers.length > 0 && (
            <ChartCard title="Biggest movers" subtitle="Largest changes across all categories. Blue pushed the total up; red pulled it down."
              table={{
                columns: [{ key: "dimension", label: "Category" }, { key: "value", label: "Value" }, { key: "previous", label: result.previous.label },
                  { key: "current", label: result.current.label }, { key: "delta", label: "Change" }],
                rows: result.top_drivers,
              }}>
              <DriverBars rows={result.top_drivers} label={(r) => `${pretty(r.dimension ?? "")}: ${r.value}`} />
            </ChartCard>
          )}

          <div className="grid gap-4 lg:grid-cols-2">
            {result.breakdowns.map((b) => (
              <ChartCard key={b.dimension} title={`By ${pretty(b.dimension).toLowerCase()}`}
                subtitle={b.concentration >= 0.7 ? "Most of the change comes from one or two values" : "Change is spread across several values"}
                table={{
                  columns: [{ key: "value", label: pretty(b.dimension) }, { key: "previous", label: result.previous.label },
                    { key: "current", label: result.current.label }, { key: "delta", label: "Change" }],
                  rows: b.rows,
                }}>
                <DriverBars rows={b.rows.slice(0, 8)} />
              </ChartCard>
            ))}
          </div>
          <p className="text-xs text-muted-foreground">Each breakdown is a separate view of the same total, so shares across different categories don&apos;t add up.</p>
        </div>
      )}
    </div>
  );
}
