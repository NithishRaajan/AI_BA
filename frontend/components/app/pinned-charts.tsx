"use client";

import { useEffect, useState } from "react";
import { PinOff } from "lucide-react";

import { useDataset, useDatasetState, useFilters } from "@/components/app/dataset-context";
import { ErrorNote } from "@/components/app/states";
import { ChartCard } from "@/components/charts/chart-card";
import { ChartView } from "@/components/charts/chart-view";
import { ForecastChart } from "@/components/charts/forecast-chart";
import { aggregateTable, chartSubtitle, forecastTable } from "@/components/charts/helpers";
import { QueryChart } from "@/components/charts/query-chart";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type Pin, type PinData } from "@/lib/api";
import { activeFilters, describeFilters, filtersKey } from "@/lib/filters";
import { pretty } from "@/lib/format";

function PinnedCard({ pin, chart, onUnpin, busy }: { pin: Pin; chart: PinData; onUnpin: () => void; busy: boolean }) {
  const actions = (
    <Button variant="ghost" size="icon-sm" onClick={onUnpin} disabled={busy} aria-label={`Unpin ${pin.title}`} title="Unpin">
      <PinOff />
    </Button>
  );
  // Filters saved with the pin apply on top of the filter bar, so say so
  const own = pin.kind === "sql" ? "" : describeFilters(activeFilters(pin.filters));
  const subtitle = (text: string) => [text, own && `only ${own}`].filter(Boolean).join(" · ");

  if (chart.error) {
    return (
      <ChartCard reportBlock="half" title={pin.title} subtitle={subtitle("")} actions={actions}>
        <p className="py-12 text-center text-sm text-muted-foreground">{chart.error}</p>
      </ChartCard>
    );
  }
  if (pin.kind === "explore" && chart.result) {
    const r = chart.result;
    return (
      <ChartCard reportBlock="half" title={pin.title} subtitle={subtitle(chartSubtitle(r))} table={aggregateTable(r)} actions={actions}>
        <ChartView type={pin.chart_type} data={r.data} series={r.series} xKind={r.x_kind}
          stacked={!!r.breakdown && (pin.chart_type === "bar" || pin.chart_type === "area") && (r.agg === "sum" || r.agg === "count")}
          xLabel={pretty(r.x)} height={260} unusual={r.anomalies} />
      </ChartCard>
    );
  }
  if (pin.kind === "forecast" && chart.forecast) {
    return (
      <ChartCard reportBlock="half" title={pin.title} subtitle={subtitle(`${chart.forecast.method} · per ${chart.forecast.grain}`)} table={forecastTable(chart.forecast)} actions={actions}>
        <ForecastChart result={chart.forecast} height={260} />
      </ChartCard>
    );
  }
  if (pin.kind === "sql" && chart.data) {
    return (
      <ChartCard reportBlock="half" title={pin.title} subtitle="From Ask AI" actions={actions}
        table={{ columns: (chart.columns ?? []).map((c) => ({ key: c, label: pretty(c) })), rows: chart.data }}>
        <QueryChart type={pin.chart.type} data={chart.data} x={pin.chart.x} y={pin.chart.y} overTime={chart.x_kind === "time"} />
      </ChartCard>
    );
  }
  return null;
}

/** Charts pinned from Explore and Ask AI, recalculated from the current rows and the filter bar. */
export function PinnedCharts() {
  const ds = useDataset();
  const { replace } = useDatasetState();
  const { filters } = useFilters();
  const pins = ds.pins ?? [];
  const [charts, setCharts] = useState<PinData[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [unpinning, setUnpinning] = useState<string | null>(null);
  const hasPins = pins.length > 0;
  const requestKey = filtersKey(filters);
  const [loadedKey, setLoadedKey] = useState(requestKey);

  useEffect(() => {
    if (!hasPins) return;
    let active = true;
    api
      .pins(ds.id, filters)
      .then((d) => active && (setCharts(d.charts), setError(null)))
      .catch((e: Error) => active && (setError(e.message), setCharts(null)))
      .finally(() => active && setLoadedKey(requestKey));
    return () => {
      active = false;
    };
  }, [ds.id, filters, requestKey, hasPins]);

  if (!hasPins) return null;

  const unpin = async (id: string) => {
    setUnpinning(id);
    try {
      replace(await api.unpin(ds.id, id));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setUnpinning(null);
    }
  };

  return (
    <section className="flex flex-col gap-4">
      <div className="min-w-0" data-report="heading">
        <h2 className="text-base font-semibold">Pinned charts</h2>
        {filters && <p className="truncate text-xs text-muted-foreground">Filtered: {describeFilters(filters)}</p>}
      </div>
      {error && <ErrorNote message={error} />}
      {(charts || !error) && (
        <div className={`grid gap-4 lg:grid-cols-2 ${charts && loadedKey !== requestKey ? "opacity-60 transition-opacity" : ""}`}>
          {pins.map((pin) => {
            const chart = charts?.find((c) => c.id === pin.id);
            return chart ? (
              <PinnedCard key={pin.id} pin={pin} chart={chart} onUnpin={() => unpin(pin.id)} busy={unpinning !== null} />
            ) : (
              <Skeleton key={pin.id} className="h-80" />
            );
          })}
        </div>
      )}
    </section>
  );
}
