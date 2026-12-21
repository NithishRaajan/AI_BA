import type { AggregateResult, ForecastResult } from "@/lib/api";
import { pretty } from "@/lib/format";

/** Table view (columns + rows) for an aggregation result, using readable series names. */
export function aggregateTable(result: AggregateResult) {
  if (result.x_kind === "numeric" && result.series[0]?.key === "y") {
    return {
      columns: [
        { key: "x", label: pretty(result.x) },
        { key: "y", label: pretty(result.y) },
        ...(result.data.some((d) => "group" in d) ? [{ key: "group", label: pretty(result.breakdown) }] : []),
      ],
      rows: result.data,
    };
  }
  return {
    columns: [{ key: "x", label: pretty(result.x) }, ...result.series.map((s) => ({ key: s.key, label: s.name }))],
    rows: result.data,
  };
}

/** Table view of the forecasted periods. */
export function forecastTable(result: ForecastResult) {
  return {
    columns: [{ key: "x", label: "Period" }, { key: "value", label: "Forecast" }, { key: "lower", label: "Low (80%)" }, { key: "upper", label: "High (80%)" }],
    rows: result.forecast,
  };
}

export function chartSubtitle(result: AggregateResult) {
  const parts: string[] = [];
  if (result.grain) parts.push(`by ${result.grain}`);
  if (result.breakdown) parts.push(`split by ${pretty(result.breakdown).toLowerCase()}`);
  if (result.truncated) parts.push(`top ${result.truncated.shown} of ${result.truncated.total}`);
  if (result.partial_last) parts.push(`${result.partial_last} is incomplete`);
  const unusual = result.anomalies?.length ?? 0;
  if (unusual) parts.push(`${unusual} unusual ${result.grain ?? "period"}${unusual > 1 ? "s" : ""} marked`);
  return parts.join(" · ");
}
