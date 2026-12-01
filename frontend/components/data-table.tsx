import { formatCell } from "@/lib/format";
import { cn } from "@/lib/utils";

export function DataTable({
  columns,
  rows,
  maxHeight = 480,
  onSort,
  sort,
  className,
}: {
  columns: { key: string; label: string; numeric?: boolean }[];
  rows: object[];
  maxHeight?: number;
  onSort?: (key: string) => void;
  sort?: { key: string; desc: boolean } | null;
  className?: string;
}) {
  const data = rows as Record<string, unknown>[];
  const numericCols = new Set(
    columns.filter((c) => c.numeric ?? data.some((r) => typeof r[c.key] === "number")).map((c) => c.key)
  );
  return (
    <div className={cn("overflow-auto rounded-lg ring-1 ring-border", className)} style={{ maxHeight }}>
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-muted">
          <tr>
            {columns.map((c) => (
              <th
                key={c.key}
                scope="col"
                className={cn("whitespace-nowrap px-3 py-2 text-left text-xs font-medium text-muted-foreground", numericCols.has(c.key) && "text-right")}
                aria-sort={sort?.key === c.key ? (sort.desc ? "descending" : "ascending") : undefined}
              >
                {onSort ? (
                  <button type="button" onClick={() => onSort(c.key)} className="hover:text-foreground">
                    {c.label}
                    {sort?.key === c.key ? (sort.desc ? " ↓" : " ↑") : ""}
                  </button>
                ) : (
                  c.label
                )}
              </th>
            ))}
          </tr>
        </thead>
        <tbody className="tabular">
          {data.map((r, i) => (
            <tr key={i} className="border-t hover:bg-muted/50">
              {columns.map((c) => (
                <td
                  key={c.key}
                  className={cn("max-w-72 truncate whitespace-nowrap px-3 py-1.5", numericCols.has(c.key) && "text-right")}
                  title={formatCell(r[c.key])}
                >
                  {r[c.key] === null || r[c.key] === undefined ? <span className="text-muted-foreground/60">—</span> : formatCell(r[c.key])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
