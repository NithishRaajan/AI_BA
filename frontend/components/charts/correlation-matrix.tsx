"use client";

import { useState } from "react";

import type { CorrelationResult } from "@/lib/api";
import { pretty } from "@/lib/format";

function strength(r: number) {
  const a = Math.abs(r);
  return a >= 0.9 ? "very strong" : a >= 0.7 ? "strong" : a >= 0.5 ? "moderate" : a >= 0.3 ? "weak" : "no clear";
}

/** Blue for "move together", red for "move opposite"; the stronger the link, the deeper the colour. */
function cellColor(r: number | null) {
  if (r === null) return "transparent";
  const tone = r >= 0 ? "var(--diverging-pos)" : "var(--diverging-neg)";
  return `color-mix(in oklab, ${tone} ${Math.round(Math.abs(r) * 85)}%, transparent)`;
}

export function describePair(a: string, b: string, r: number) {
  return `${pretty(a)} × ${pretty(b)}: r = ${r.toFixed(2)} (${strength(r)}${Math.abs(r) >= 0.3 ? (r > 0 ? " positive" : " negative") : ""} link)`;
}

/** Heatmap of a correlation matrix with a hover read-out and a -1 … +1 legend. */
export function CorrelationMatrix({ result }: { result: CorrelationResult }) {
  const [hover, setHover] = useState<{ i: number; j: number } | null>(null);
  const { columns, matrix } = result;
  const hovered = hover && matrix[hover.i][hover.j] !== null ? describePair(columns[hover.i], columns[hover.j], matrix[hover.i][hover.j]!) : null;

  return (
    <div className="flex flex-col gap-3">
      <div className="overflow-x-auto">
        <table className="border-separate border-spacing-0.5 text-xs" onMouseLeave={() => setHover(null)}>
          <thead>
            <tr>
              <th />
              {columns.map((c, j) => (
                <th key={c} scope="col" className={`h-24 w-12 max-w-12 align-bottom font-medium ${hover?.j === j ? "text-foreground" : "text-muted-foreground"}`}>
                  <span className="mx-auto block max-h-24 truncate [writing-mode:vertical-rl] rotate-180" title={pretty(c)}>
                    {pretty(c)}
                  </span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody className="tabular">
            {columns.map((row, i) => (
              <tr key={row}>
                <th scope="row" className={`max-w-36 truncate pr-2 text-right font-medium ${hover?.i === i ? "text-foreground" : "text-muted-foreground"}`} title={pretty(row)}>
                  {pretty(row)}
                </th>
                {matrix[i].map((r, j) => (
                  <td
                    key={columns[j]}
                    onMouseEnter={() => setHover({ i, j })}
                    title={r === null ? undefined : describePair(row, columns[j], r)}
                    className={`h-10 w-12 min-w-12 rounded text-center ${i === j ? "bg-muted text-muted-foreground" : r !== null && Math.abs(r) >= 0.6 ? "text-white" : ""} ${
                      hover && (hover.i === i || hover.j === j) && i !== j ? "ring-1 ring-foreground/30" : ""
                    }`}
                    style={i === j ? undefined : { backgroundColor: cellColor(r) }}
                  >
                    {i === j ? "—" : r === null ? "n/a" : r.toFixed(2)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
        <span className="flex items-center gap-2">
          <span className="tabular">−1</span>
          <span
            className="h-2 w-40 rounded-full"
            style={{ background: "linear-gradient(to right, var(--diverging-neg), transparent, var(--diverging-pos))" }}
            aria-hidden
          />
          <span className="tabular">+1</span>
        </span>
        <span>Red: one goes up as the other goes down · Blue: they go up together</span>
      </div>
      <p className="min-h-4 text-xs text-foreground" aria-live="polite">
        {hovered ?? <span className="text-muted-foreground">Hover a cell to read it.</span>}
      </p>
    </div>
  );
}
