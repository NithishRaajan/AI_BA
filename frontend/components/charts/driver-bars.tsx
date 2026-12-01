import type { DriverRow } from "@/lib/api";
import { formatNumber, formatPct, formatSigned } from "@/lib/format";

/** Diverging bars around a zero line: blue pushed the total up, red pulled it down. */
export function DriverBars({ rows, label }: { rows: (DriverRow & { dimension?: string })[]; label?: (r: DriverRow & { dimension?: string }) => string }) {
  const max = Math.max(...rows.map((r) => Math.abs(r.delta)), 1);
  return (
    <ul className="flex flex-col gap-2.5">
      {rows.map((r, i) => {
        const width = (Math.abs(r.delta) / max) * 100;
        const up = r.delta >= 0;
        return (
          <li key={`${r.dimension ?? ""}-${r.value}-${i}`} className="grid grid-cols-[minmax(7rem,11rem)_1fr_5.5rem] items-center gap-3 text-sm">
            <span className="truncate" title={label ? label(r) : r.value}>
              {label ? label(r) : r.value}
            </span>
            <div className="relative grid h-5 grid-cols-2" role="img" aria-label={`${r.value}: ${formatSigned(r.delta)}`}>
              <div className="flex justify-end border-r border-[var(--chart-axis)]">
                {!up && <div className="h-full rounded-l bg-[var(--diverging-neg)]" style={{ width: `${width}%` }} />}
              </div>
              <div className="flex">
                {up && <div className="h-full rounded-r bg-[var(--diverging-pos)]" style={{ width: `${width}%` }} />}
              </div>
            </div>
            <span className="text-right tabular">
              <span className={up ? "text-up" : "text-down"}>{formatSigned(r.delta)}</span>
              {r.pct_change !== null && (
                <span className="block text-xs text-muted-foreground">{formatPct(r.pct_change, 0, true)}</span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

export function DriverTable({ rows }: { rows: DriverRow[] }) {
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b text-left text-xs text-muted-foreground">
          <th className="py-2 font-medium">Value</th>
          <th className="py-2 text-right font-medium">Previous</th>
          <th className="py-2 text-right font-medium">Current</th>
          <th className="py-2 text-right font-medium">Change</th>
          <th className="py-2 text-right font-medium">Share of change</th>
        </tr>
      </thead>
      <tbody className="tabular">
        {rows.map((r) => (
          <tr key={r.value} className="border-b last:border-0">
            <td className="py-2">{r.value}</td>
            <td className="py-2 text-right text-muted-foreground">{formatNumber(r.previous)}</td>
            <td className="py-2 text-right">{formatNumber(r.current)}</td>
            <td className={`py-2 text-right ${r.delta >= 0 ? "text-up" : "text-down"}`}>{formatSigned(r.delta)}</td>
            <td className="py-2 text-right text-muted-foreground">{r.share_of_change === null ? "—" : formatPct(r.share_of_change * 100, 0)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}
