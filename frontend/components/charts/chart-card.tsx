"use client";

import { useRef, useState } from "react";
import { Download, Image as ImageIcon, Table2 } from "lucide-react";

import { DataTable } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { downloadCsv } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Card that frames a chart with a title, a table view toggle, and PNG/CSV export. */
export function ChartCard({
  title,
  subtitle,
  children,
  table,
  tableToggle = true,
  className,
  actions,
  reportBlock,
}: {
  title: string;
  subtitle?: string;
  children: React.ReactNode;
  table?: { columns: { key: string; label: string }[]; rows: object[] };
  /** Set to false when the page has its own chart/table switch; CSV download stays. */
  tableToggle?: boolean;
  className?: string;
  actions?: React.ReactNode;
  /** Include this card in the PDF report (see lib/report-pdf.ts). */
  reportBlock?: "full" | "half";
}) {
  const ref = useRef<HTMLDivElement>(null);
  const [showTable, setShowTable] = useState(false);

  const exportPng = async () => {
    if (!ref.current) return;
    const { toPng } = await import("html-to-image");
    const background = getComputedStyle(document.documentElement).getPropertyValue("--card").trim() || "#ffffff";
    const url = await toPng(ref.current, {
      pixelRatio: 2,
      backgroundColor: background,
      filter: (node) => !(node instanceof HTMLElement && node.dataset.exportIgnore === "true"),
    });
    const a = document.createElement("a");
    a.href = url;
    a.download = `${title.replace(/[^\w]+/g, "-").toLowerCase()}.png`;
    a.click();
  };

  return (
    <section ref={ref} data-report={reportBlock} className={cn("flex min-w-0 flex-col gap-4 rounded-xl bg-card p-4 ring-1 ring-border sm:p-5", className)}>
      <header className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="truncate text-sm font-semibold">{title}</h3>
          {subtitle && <p className="mt-0.5 text-xs text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="flex shrink-0 items-center gap-0.5" data-export-ignore="true">
          {actions}
          {table && tableToggle && (
            <Button variant="ghost" size="icon-sm" onClick={() => setShowTable((v) => !v)} aria-pressed={showTable}
              aria-label={showTable ? "Show chart" : "Show as table"} title={showTable ? "Show chart" : "Show as table"}>
              <Table2 />
            </Button>
          )}
          {table && (
            <Button variant="ghost" size="icon-sm" aria-label="Download CSV" title="Download CSV"
              onClick={() => downloadCsv(`${title.replace(/[^\w]+/g, "-").toLowerCase()}.csv`, table.columns.map((c) => c.key), table.rows as Record<string, unknown>[])}>
              <Download />
            </Button>
          )}
          <Button variant="ghost" size="icon-sm" onClick={exportPng} aria-label="Download PNG" title="Download PNG">
            <ImageIcon />
          </Button>
        </div>
      </header>
      {showTable && table ? <DataTable columns={table.columns} rows={table.rows} maxHeight={360} /> : children}
    </section>
  );
}
