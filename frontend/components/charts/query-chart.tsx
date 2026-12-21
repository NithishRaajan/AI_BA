"use client";

import { ChartView } from "@/components/charts/chart-view";
import type { ChartType } from "@/lib/api";
import { pretty } from "@/lib/format";

/** Chart of query result rows (an Ask AI answer): one column on the x axis, one or more number columns as series. */
export function QueryChart({ type, data, x, y, overTime }: {
  type: ChartType;
  data: Record<string, string | number | null>[];
  x: string;
  y: string[];
  overTime: boolean;
}) {
  if (type === "scatter") {
    return <ChartView type="scatter" data={data.map((d) => ({ x: d[x], y: d[y[0]] }))} series={[{ key: "y", name: pretty(y[0]) }]} xLabel={x} height={260} />;
  }
  return (
    <ChartView type={type} data={data} xKey={x} series={y.map((c) => ({ key: c, name: pretty(c) }))}
      xKind={overTime ? "time" : "category"} xLabel={pretty(x)} height={260} />
  );
}
