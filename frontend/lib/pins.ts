// Helpers for charts pinned to the Overview.
import type { Pin, PinSpec } from "@/lib/api";
import { activeFilters } from "@/lib/filters";

/** Same text for the same chart, whether it's about to be pinned or came back from the server. Titles don't count. */
function pinKey(p: PinSpec): string {
  if (p.kind === "sql") return JSON.stringify([p.kind, p.sql, p.chart.type, p.chart.x, p.chart.y]);
  const f = activeFilters(p.filters);
  const categories = Object.entries(f?.categories ?? {}).sort(([a], [b]) => a.localeCompare(b));
  const filters = f ? [f.date_column ?? null, f.start ?? null, f.end ?? null, categories] : null;
  if (p.kind === "forecast") return JSON.stringify([p.kind, p.date_column, p.metric, p.agg, p.grain ?? null, p.horizon ?? null, filters]);
  return JSON.stringify([p.kind, p.chart_type, p.x, p.y ?? null, p.agg, p.breakdown ?? null, p.grain ?? null, filters]);
}

export function findPin(pins: Pin[] | undefined, spec: PinSpec): Pin | undefined {
  const key = pinKey(spec);
  return pins?.find((p) => pinKey(p) === key);
}
