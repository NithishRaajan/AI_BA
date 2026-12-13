// Helpers for the global filters (date range + category values) shared across pages.
import type { Filters } from "@/lib/api";
import { pretty } from "@/lib/format";

/** Drop empty parts; returns null when nothing is filtered so requests stay unfiltered. */
export function activeFilters(f: Filters | null | undefined): Filters | null {
  if (!f) return null;
  const categories = Object.fromEntries(Object.entries(f.categories ?? {}).filter(([, values]) => values.length > 0));
  const hasDates = !!f.date_column && (!!f.start || !!f.end);
  if (!hasDates && Object.keys(categories).length === 0) return null;
  return {
    ...(hasDates ? { date_column: f.date_column, start: f.start || null, end: f.end || null } : {}),
    ...(Object.keys(categories).length ? { categories } : {}),
  };
}

/** Stable string for effect dependencies and request keys. */
export function filtersKey(f: Filters | null): string {
  return f ? JSON.stringify(f) : "";
}

/** Short plain-language description, e.g. "order date from 2025-01-01 · region: North, East". */
export function describeFilters(f: Filters | null): string {
  if (!f) return "";
  const parts: string[] = [];
  if (f.date_column && (f.start || f.end)) {
    const col = pretty(f.date_column).toLowerCase();
    if (f.start && f.end) parts.push(`${col} ${f.start} to ${f.end}`);
    else if (f.start) parts.push(`${col} from ${f.start}`);
    else parts.push(`${col} until ${f.end}`);
  }
  for (const [col, values] of Object.entries(f.categories ?? {})) {
    parts.push(`${pretty(col).toLowerCase()}: ${values.length > 3 ? `${values.slice(0, 3).join(", ")} +${values.length - 3}` : values.join(", ")}`);
  }
  return parts.join(" · ");
}
