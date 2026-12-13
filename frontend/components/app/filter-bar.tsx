"use client";

import { useEffect, useMemo, useState } from "react";
import { Filter, X } from "lucide-react";

import { useDataset, useFilters } from "@/components/app/dataset-context";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select } from "@/components/ui/select";
import { api, type FilterOptions, type Filters } from "@/lib/api";
import { filtersKey } from "@/lib/filters";
import { formatNumber, pretty } from "@/lib/format";
import { cn } from "@/lib/utils";

/** Values picker for one category column; changes apply only when the user clicks Apply. */
function ValuePicker({
  column,
  options,
  truncated,
  selected,
  onApply,
  onCancel,
}: {
  column: string;
  options: { value: string; count: number }[];
  truncated: boolean;
  selected: string[];
  onApply: (values: string[]) => void;
  onCancel: () => void;
}) {
  const [draft, setDraft] = useState<string[]>(selected);
  const [search, setSearch] = useState("");
  const shown = options.filter((o) => o.value.toLowerCase().includes(search.trim().toLowerCase()));
  const toggle = (v: string) => setDraft((d) => (d.includes(v) ? d.filter((x) => x !== v) : [...d, v]));

  return (
    <div className="flex flex-col gap-3 rounded-lg bg-background p-3 ring-1 ring-border">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm font-medium">Keep rows where {pretty(column).toLowerCase()} is…</p>
        {options.length > 12 && (
          <Input value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Search values" aria-label="Search values" className="h-7 w-48" />
        )}
      </div>
      <div className="grid max-h-56 gap-1 overflow-y-auto sm:grid-cols-2 lg:grid-cols-3">
        {shown.map((o) => (
          <label key={o.value} className="flex cursor-pointer items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted">
            <input type="checkbox" checked={draft.includes(o.value)} onChange={() => toggle(o.value)} className="size-3.5 accent-primary" />
            <span className="min-w-0 flex-1 truncate" title={o.value}>{o.value}</span>
            <span className="text-xs text-muted-foreground tabular">{formatNumber(o.count, { compact: false })}</span>
          </label>
        ))}
        {shown.length === 0 && <p className="px-2 py-1 text-sm text-muted-foreground">No matching values.</p>}
      </div>
      {truncated && <p className="text-xs text-muted-foreground">Showing the 100 most common values.</p>}
      <div className="flex justify-end gap-2">
        <Button variant="ghost" size="sm" onClick={onCancel}>Cancel</Button>
        <Button size="sm" onClick={() => onApply(draft)}>
          {draft.length ? `Apply (${draft.length})` : "Remove filter"}
        </Button>
      </div>
    </div>
  );
}

export function FilterBar() {
  const ds = useDataset();
  const { filters, setFilters } = useFilters();
  const [options, setOptions] = useState<FilterOptions | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [count, setCount] = useState<{ key: string; rows?: number; error?: string } | null>(null);
  const key = filtersKey(filters);

  useEffect(() => {
    let active = true;
    api.filterOptions(ds.id).then((o) => active && setOptions(o)).catch(() => active && setOptions(null));
    return () => {
      active = false;
    };
  }, [ds]);

  useEffect(() => {
    if (!filters) return;
    let active = true;
    api
      .filterCount(ds.id, filters)
      .then((c) => active && setCount({ key, rows: c.rows }))
      .catch((e: Error) => active && setCount({ key, error: e.message }));
    return () => {
      active = false;
    };
  }, [ds.id, filters, key]);

  const dateCols = useMemo(() => options?.dates ?? [], [options]);
  const dateCol = filters?.date_column && dateCols.some((d) => d.column === filters.date_column) ? filters.date_column : dateCols[0]?.column ?? "";
  const range = dateCols.find((d) => d.column === dateCol);
  const categories = filters?.categories ?? {};
  const catOptions = options?.categories ?? [];
  const editingOptions = catOptions.find((c) => c.column === editing);

  if (!options || (dateCols.length === 0 && catOptions.length === 0)) return null;

  const update = (patch: Partial<Filters>) => setFilters({ ...filters, date_column: dateCol, ...patch });
  const setCategory = (column: string, values: string[]) => {
    const next = { ...categories };
    if (values.length) next[column] = values;
    else delete next[column];
    update({ categories: next });
    setEditing(null);
  };
  const shownCount = filters && count?.key === key ? count : null;

  return (
    <section aria-label="Filters" className="mb-6 flex flex-col gap-3 rounded-xl bg-card p-3 ring-1 ring-border">
      <div className="flex flex-wrap items-end gap-3">
        <span className="flex h-9 items-center gap-1.5 text-sm font-medium">
          <Filter className="size-4 text-muted-foreground" aria-hidden /> Filters
        </span>

        {range && (
          <>
            {dateCols.length > 1 && (
              <Select label="Date column" value={dateCol} onChange={(v) => update({ date_column: v })} className="w-40"
                options={dateCols.map((d) => ({ value: d.column, label: pretty(d.column) }))} />
            )}
            <div className="flex flex-col gap-1.5">
              <label htmlFor="filter-from" className="text-xs font-medium text-muted-foreground">From</label>
              <Input id="filter-from" type="date" className="h-9 w-40" min={range.min} max={filters?.end || range.max}
                value={filters?.start ?? ""} onChange={(e) => update({ start: e.target.value || null })} />
            </div>
            <div className="flex flex-col gap-1.5">
              <label htmlFor="filter-to" className="text-xs font-medium text-muted-foreground">To</label>
              <Input id="filter-to" type="date" className="h-9 w-40" min={filters?.start || range.min} max={range.max}
                value={filters?.end ?? ""} onChange={(e) => update({ end: e.target.value || null })} />
            </div>
          </>
        )}

        {catOptions.length > 0 && (
          <Select label="Add a filter" value="" onChange={(v) => v && setEditing(v)} placeholder="Choose a category…" className="w-48"
            options={catOptions.filter((c) => !categories[c.column]).map((c) => ({ value: c.column, label: pretty(c.column) }))} />
        )}

        {Object.entries(categories).map(([column, values]) => (
          <span key={column}
            className={cn("flex h-9 items-center gap-1 rounded-lg bg-accent pl-3 pr-1 text-sm text-accent-foreground", editing === column && "ring-2 ring-primary/40")}>
            <button type="button" onClick={() => setEditing(column)} className="max-w-64 truncate hover:underline" title="Change values">
              {pretty(column)}: {values.length > 2 ? `${values.slice(0, 2).join(", ")} +${values.length - 2}` : values.join(", ")}
            </button>
            <Button variant="ghost" size="icon-xs" aria-label={`Remove ${pretty(column)} filter`} onClick={() => setCategory(column, [])}>
              <X />
            </Button>
          </span>
        ))}

        {filters && (
          <div className="ml-auto flex h-9 items-center gap-3 text-sm">
            {shownCount?.rows !== undefined && (
              <span className="text-muted-foreground tabular">
                {formatNumber(shownCount.rows, { compact: false })} of {formatNumber(ds.rows, { compact: false })} rows
              </span>
            )}
            <Button variant="outline" size="sm" onClick={() => (setFilters({}), setEditing(null))}>Clear all</Button>
          </div>
        )}
      </div>

      {shownCount?.error && <p role="alert" className="text-sm text-down">{shownCount.error}</p>}

      {editing && editingOptions && (
        <ValuePicker key={editing} column={editing} options={editingOptions.values} truncated={editingOptions.truncated}
          selected={categories[editing] ?? []} onApply={(v) => setCategory(editing, v)} onCancel={() => setEditing(null)} />
      )}
    </section>
  );
}
