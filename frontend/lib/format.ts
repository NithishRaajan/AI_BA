// Number and label formatting shared by every page.

export function pretty(column: string | null | undefined): string {
  if (!column) return "";
  const s = column.replace(/_/g, " ");
  return s.charAt(0).toUpperCase() + s.slice(1);
}

export function formatNumber(value: number | null | undefined, opts: { compact?: boolean; digits?: number } = {}): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const { compact = true, digits } = opts;
  const abs = Math.abs(value);
  if (compact && abs >= 1000) {
    return new Intl.NumberFormat("en", { notation: "compact", maximumFractionDigits: digits ?? 1 }).format(value);
  }
  const fraction = digits ?? (abs >= 100 ? 0 : abs >= 1 ? 2 : 3);
  return new Intl.NumberFormat("en", { maximumFractionDigits: fraction }).format(value);
}

export function formatPct(value: number | null | undefined, digits = 1, signed = false): string {
  if (value === null || value === undefined || Number.isNaN(value)) return "—";
  const s = `${Math.abs(value).toFixed(digits)}%`;
  if (!signed) return `${value < 0 ? "-" : ""}${s}`;
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${s}`;
}

export function formatSigned(value: number): string {
  return `${value > 0 ? "+" : value < 0 ? "−" : ""}${formatNumber(Math.abs(value))}`;
}

export function formatCell(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "number") return formatNumber(value, { compact: false });
  return String(value);
}

export function timeAgo(iso: string): string {
  const then = new Date(iso).getTime();
  if (Number.isNaN(then)) return "";
  const mins = Math.round((Date.now() - then) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours} h ago`;
  return new Date(iso).toLocaleDateString();
}

export function downloadCsv(filename: string, columns: string[], rows: Record<string, unknown>[]) {
  const escape = (v: unknown) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const csv = [columns.join(","), ...rows.map((r) => columns.map((c) => escape(r[c])).join(","))].join("\n");
  const url = URL.createObjectURL(new Blob([csv], { type: "text/csv" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}
