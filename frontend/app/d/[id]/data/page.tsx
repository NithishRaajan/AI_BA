"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Calculator, Check, ChartScatter, ChevronLeft, ChevronRight, Download, GitBranch, Loader2, Pencil, Plus, Sparkles, Trash2, X } from "lucide-react";

import { useDataset, useDatasetState } from "@/components/app/dataset-context";
import { ErrorNote, PageHeader, Panel } from "@/components/app/states";
import { ChartCard } from "@/components/charts/chart-card";
import { CorrelationMatrix } from "@/components/charts/correlation-matrix";
import { DataTable } from "@/components/data-table";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { api, type CleaningFix, type ColumnProfile, type CorrelationResult, type Dataset, type FileSource, type Role } from "@/lib/api";
import { downloadCsv, formatNumber, pretty } from "@/lib/format";

const ROLE_LABEL: Record<Role, string> = { date: "Date", id: "Identifier", metric: "Number", dimension: "Category", text: "Text" };
const ROLE_OPTIONS = (Object.keys(ROLE_LABEL) as Role[]).map((r) => ({ value: r, label: ROLE_LABEL[r] }));
const PAGE = 100;
const ENCODING_LABEL: Record<string, string> = { "utf-8": "UTF-8", cp1252: "Windows-1252", "latin-1": "Latin-1" };

function describeSource(s: FileSource): string {
  if (s.format === "xlsx") {
    const others = (s.sheets?.length ?? 1) - 1;
    return `Excel file · sheet "${s.sheet}"${others > 0 ? ` (${others} other sheet${others > 1 ? "s" : ""} not loaded)` : ""}`;
  }
  return `CSV file · ${s.delimiter ?? "comma"}-separated · ${ENCODING_LABEL[s.encoding ?? ""] ?? s.encoding ?? "UTF-8"} text`;
}

function ColumnSummary({ c }: { c: ColumnProfile }) {
  if (c.formula)
    return (
      <span className="tabular">
        = {c.formula} · {formatNumber(Number(c.stats.min))} – {formatNumber(Number(c.stats.max))}
      </span>
    );
  if (c.role === "date") return <>{c.stats.min} → {c.stats.max}</>;
  if (c.role === "metric" || (c.role === "id" && c.stats.median !== undefined))
    return (
      <span className="tabular">
        {formatNumber(Number(c.stats.min))} – {formatNumber(Number(c.stats.max))} · median {formatNumber(c.stats.median ?? null)}
        {c.stats.outliers ? ` · ${c.stats.outliers} outliers` : ""}
      </span>
    );
  const top = c.stats.top?.slice(0, 3).map((t) => t.value).join(", ");
  return <>{top ? `Most common: ${top}` : ""}</>;
}

function ColumnRow({ c, busy, onChange }: { c: ColumnProfile; busy: boolean; onChange: (change: { role?: Role; name?: string }) => Promise<boolean> }) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(c.name);

  const saveName = async () => {
    const name = draft.trim();
    if (!name || name === c.name) return setEditing(false);
    if (await onChange({ name })) setEditing(false);
  };

  return (
    <tr className="border-b last:border-0">
      <td className="px-4 py-2.5 font-medium">
        {editing ? (
          <form
            className="flex items-center gap-1"
            onSubmit={(e) => {
              e.preventDefault();
              void saveName();
            }}
          >
            <Input
              autoFocus
              value={draft}
              disabled={busy}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={(e) => e.key === "Escape" && (setDraft(c.name), setEditing(false))}
              aria-label={`New name for ${pretty(c.name)}`}
              className="h-8 w-40"
            />
            <Button type="submit" variant="ghost" size="icon-sm" disabled={busy} aria-label="Save name">
              {busy ? <Loader2 className="animate-spin" /> : <Check />}
            </Button>
            <Button type="button" variant="ghost" size="icon-sm" disabled={busy} onClick={() => (setDraft(c.name), setEditing(false))} aria-label="Cancel rename">
              <X />
            </Button>
          </form>
        ) : (
          <span className="group inline-flex items-center gap-1">
            {pretty(c.name)}
            <Button
              variant="ghost"
              size="icon-sm"
              disabled={busy}
              onClick={() => (setDraft(c.name), setEditing(true))}
              aria-label={`Rename ${pretty(c.name)}`}
              className="text-muted-foreground opacity-60 group-hover:opacity-100 focus-visible:opacity-100"
            >
              <Pencil />
            </Button>
          </span>
        )}
      </td>
      <td className="px-4 py-2">
        <div className="flex items-center gap-2">
          <Select
            value={c.role}
            disabled={busy || !!c.formula}
            onChange={(v) => void onChange({ role: v as Role })}
            options={ROLE_OPTIONS}
            className="w-32"
          />
          {busy && !editing ? (
            <Loader2 className="size-4 animate-spin text-muted-foreground" aria-label="Updating" />
          ) : c.formula ? (
            <Badge title={`Custom metric: ${c.formula}`}>custom metric</Badge>
          ) : c.overridden ? (
            <Badge title="You set this type">
              set by you
            </Badge>
          ) : null}
        </div>
      </td>
      <td className="px-4 py-2.5 tabular">
        <div className="flex items-center gap-2">
          <div className="h-1.5 w-16 overflow-hidden rounded-full bg-muted" aria-hidden>
            <div className={`h-full ${c.completeness >= 95 ? "bg-good" : c.completeness >= 80 ? "bg-warning" : "bg-critical"}`} style={{ width: `${c.completeness}%` }} />
          </div>
          {c.completeness}%
        </div>
      </td>
      <td className="px-4 py-2.5 tabular">{c.unique.toLocaleString()}</td>
      <td className="max-w-md truncate px-4 py-2.5 text-muted-foreground">
        <ColumnSummary c={c} />
      </td>
    </tr>
  );
}

const FIX_LABEL: Record<CleaningFix["kind"], string> = {
  merge_categories: "Spelling",
  fill_missing: "Missing",
  drop_missing: "Missing",
  cap_outliers: "Outliers",
};

function VersionNote({ ds }: { ds: Dataset }) {
  if (!ds.parent_id) return null;
  return (
    <div className="-mt-3 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted-foreground">
      <GitBranch className="size-3.5" aria-hidden />
      <span>
        Version {ds.version} · cleaned copy with {ds.fixes?.length ?? 0} fix{(ds.fixes?.length ?? 0) === 1 ? "" : "es"}:{" "}
        {ds.fixes?.map((f) => f.title).join("; ")}.
      </span>
      <Link href={`/d/${ds.parent_id}/data`} className="text-primary hover:underline">
        Open previous version
      </Link>
    </div>
  );
}

function FixesPanel({ ds }: { ds: Dataset }) {
  const router = useRouter();
  const [fixes, setFixes] = useState<CleaningFix[] | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .fixes(ds.id)
      .then((r) => active && (setFixes(r.fixes), setError(null)))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [ds.id, ds.profile]);

  const applyFix = async (fix: CleaningFix) => {
    setBusy(fix.id);
    setError(null);
    try {
      const next = await api.applyFix(ds.id, fix.id);
      router.push(`/d/${next.id}/data`);
    } catch (e) {
      setError((e as Error).message);
      setBusy(null);
    }
  };

  if (error) return <ErrorNote message={error} />;
  if (!fixes) return null;
  return (
    <Panel className="p-4">
      <div className="flex items-start gap-2">
        <Sparkles className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <div>
          <h2 className="text-sm font-medium">Suggested fixes</h2>
          <p className="text-xs text-muted-foreground">
            {fixes.length
              ? "Nothing changes until you apply a fix. Each fix makes a new version of the data; this version stays as it is."
              : "No cleaning needed: no mixed spellings, missing values or unusual numbers found."}
          </p>
        </div>
      </div>
      {fixes.length > 0 && (
        <ul className="mt-3 flex flex-col divide-y">
          {fixes.map((f) => (
            <li key={f.id} className="flex flex-wrap items-center gap-3 py-2.5">
              <Badge className="w-20 justify-center">{FIX_LABEL[f.kind]}</Badge>
              <div className="min-w-0 flex-1">
                <p className="text-sm font-medium">{f.title}</p>
                <p className="text-xs text-muted-foreground">{f.description}</p>
              </div>
              <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void applyFix(f)}>
                {busy === f.id ? <Loader2 className="animate-spin" /> : <Check />} Apply
              </Button>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

function CorrelationPanel({ ds }: { ds: Dataset }) {
  const [result, setResult] = useState<CorrelationResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .correlations(ds.id)
      .then((r) => active && (setResult(r), setError(null)))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [ds.id, ds.profile]);

  if (error) return <ErrorNote message={error} />;
  if (!result) return null;
  if (result.columns.length < 2)
    return (
      <Panel className="flex items-start gap-2 p-4">
        <ChartScatter className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <div>
          <h2 className="text-sm font-medium">How number columns move together</h2>
          <p className="text-xs text-muted-foreground">{result.message}</p>
        </div>
      </Panel>
    );

  const notes = [
    result.truncated && `first ${result.truncated.shown} of ${result.truncated.total} number columns`,
    result.skipped.length > 0 && `left out (same value in every row): ${result.skipped.map(pretty).join(", ")}`,
  ].filter(Boolean);
  const table = {
    columns: [{ key: "column", label: "Column" }, ...result.columns.map((c) => ({ key: c, label: pretty(c) }))],
    rows: result.columns.map((c, i) => ({ column: pretty(c), ...Object.fromEntries(result.columns.map((o, j) => [o, i === j ? 1 : result.matrix[i][j]])) })),
  };

  return (
    <div className="grid gap-3 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
      <ChartCard
        title="How number columns move together"
        subtitle={["Correlation (Pearson r)", ...notes].join(" · ")}
        table={table}
      >
        <CorrelationMatrix result={result} />
      </ChartCard>
      <Panel className="p-4">
        <h2 className="text-sm font-medium">Strongest links</h2>
        <p className="text-xs text-muted-foreground">
          Moving together doesn&apos;t mean one causes the other. Use these as leads: plot the pair as a scatter chart in Explore to check.
        </p>
        {result.pairs.length > 0 ? (
          <ul className="mt-3 flex flex-col divide-y">
            {result.pairs.map((p) => (
              <li key={`${p.a}-${p.b}`} className="flex items-start gap-3 py-2.5">
                <span
                  className={`mt-0.5 w-12 shrink-0 rounded px-1.5 py-0.5 text-center text-xs font-medium tabular ${p.direction === "positive" ? "text-up" : "text-down"} ring-1 ring-border`}
                >
                  {p.r > 0 ? "+" : ""}
                  {p.r.toFixed(2)}
                </span>
                <div className="min-w-0 flex-1">
                  <p className="text-sm">{p.sentence}</p>
                  <p className="text-xs text-muted-foreground">
                    Based on {p.n.toLocaleString()} rows{p.derived ? " · calculated metric" : ""}
                  </p>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="mt-3 text-sm text-muted-foreground">{result.message}</p>
        )}
      </Panel>
    </div>
  );
}

const METRIC_EXAMPLES = ["profit / sales", "units * unit_price", "(sales - cost) / sales"];

function MetricsPanel({ ds, onChange }: { ds: Dataset; onChange: (next: Dataset) => void }) {
  const [name, setName] = useState("");
  const [formula, setFormula] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const metrics = ds.metrics ?? [];
  const numberColumns = ds.profile.columns.filter((c) => c.role === "metric").map((c) => c.name);

  const run = async (key: string, call: () => Promise<Dataset>): Promise<boolean> => {
    setBusy(key);
    setError(null);
    try {
      onChange(await call());
      return true;
    } catch (e) {
      setError((e as Error).message);
      return false;
    } finally {
      setBusy(null);
    }
  };

  const add = async () => {
    if (await run("add", () => api.addMetric(ds.id, name, formula))) {
      setName("");
      setFormula("");
    }
  };

  return (
    <Panel className="p-4">
      <div className="flex items-start gap-2">
        <Calculator className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden />
        <div>
          <h2 className="text-sm font-medium">Custom metrics</h2>
          <p className="text-xs text-muted-foreground">
            Define a metric once, e.g. margin = profit / sales. It is calculated for every row and shows up in Explore, Forecast, Why it changed and Ask AI.
            Ratios (with a /) are shown as averages, and Why it changed, which explains totals, leaves them out.
          </p>
        </div>
      </div>
      {metrics.length > 0 && (
        <ul className="mt-3 flex flex-col divide-y">
          {metrics.map((m) => (
            <li key={m.name} className="flex items-center gap-3 py-2">
              <span className="text-sm font-medium">{pretty(m.name)}</span>
              <code className="min-w-0 flex-1 truncate text-xs text-muted-foreground">= {m.formula}</code>
              <Button variant="ghost" size="icon-sm" disabled={busy !== null} onClick={() => void run(m.name, () => api.deleteMetric(ds.id, m.name))}
                aria-label={`Delete ${pretty(m.name)}`}>
                {busy === m.name ? <Loader2 className="animate-spin" /> : <Trash2 />}
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form
        className="mt-3 flex flex-wrap items-end gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <label className="flex flex-col gap-1 text-xs text-muted-foreground">
          Name
          <Input value={name} onChange={(e) => setName(e.target.value)} placeholder="margin" className="w-36" disabled={busy !== null} />
        </label>
        <label className="flex min-w-56 flex-1 flex-col gap-1 text-xs text-muted-foreground">
          Formula
          <Input value={formula} onChange={(e) => setFormula(e.target.value)} placeholder={METRIC_EXAMPLES[metrics.length % METRIC_EXAMPLES.length]}
            className="font-mono" disabled={busy !== null} />
        </label>
        <Button type="submit" size="sm" disabled={busy !== null || !name.trim() || !formula.trim()}>
          {busy === "add" ? <Loader2 className="animate-spin" /> : <Plus />} Add metric
        </Button>
      </form>
      {numberColumns.length > 0 && (
        <div className="mt-2 flex flex-wrap items-center gap-1 text-xs text-muted-foreground">
          <span>Insert:</span>
          {numberColumns.map((c) => (
            <button key={c} type="button" onClick={() => setFormula((f) => (f.trim() ? `${f.trimEnd()} ${c}` : c))}
              className="rounded-md px-1.5 py-0.5 font-mono ring-1 ring-border hover:bg-muted">
              {c}
            </button>
          ))}
          <span className="ml-1">and use + − * / ( )</span>
        </div>
      )}
      {error && <ErrorNote message={error} className="mt-3" />}
    </Panel>
  );
}

export default function DataPage() {
  const ds = useDataset();
  const { replace } = useDatasetState();
  const [busyColumn, setBusyColumn] = useState<string | null>(null);
  const [columnError, setColumnError] = useState<string | null>(null);
  const [view, setView] = useState<"columns" | "rows">("columns");
  const [offset, setOffset] = useState(0);
  const [sort, setSort] = useState<{ key: string; desc: boolean } | null>(null);
  const [page, setPage] = useState<{ total: number; columns: string[]; rows: Record<string, string | number | null>[] } | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (view !== "rows") return;
    let active = true;
    api
      .rows(ds.id, { offset, limit: PAGE, sort: sort?.key, desc: sort?.desc })
      .then((p) => active && (setPage(p), setError(null)))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [ds.id, view, offset, sort]);

  const changeColumn = async (column: string, change: { role?: Role; name?: string }): Promise<boolean> => {
    setBusyColumn(column);
    setColumnError(null);
    try {
      replace(await api.updateColumn(ds.id, column, change));
      setPage(null);
      setSort(null);
      return true;
    } catch (e) {
      setColumnError((e as Error).message);
      return false;
    } finally {
      setBusyColumn(null);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader
        title="Data"
        description="How each column was understood, and the cleaned rows. Missing values are kept as missing unless you apply a suggested fix."
        actions={<Segmented value={view} onChange={setView} options={[{ value: "columns", label: "Columns" }, { value: "rows", label: "Rows" }]} />}
      />
      {ds.profile.source && <p className="-mt-3 text-xs text-muted-foreground">Read as: {describeSource(ds.profile.source)}</p>}
      <VersionNote ds={ds} />

      {view === "columns" ? (
        <div className="flex flex-col gap-3">
          <p className="text-xs text-muted-foreground">
            Wrong type or unclear name? Pick another type or click the pencil to rename. Overview, insights, charts and Ask AI update right away.
          </p>
          <FixesPanel ds={ds} />
          <MetricsPanel
            ds={ds}
            onChange={(next) => {
              replace(next);
              setPage(null);
              setSort(null);
            }}
          />
          <CorrelationPanel ds={ds} />
          {columnError && <ErrorNote message={columnError} />}
          <div className="overflow-x-auto rounded-xl bg-card ring-1 ring-border">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b text-left text-xs text-muted-foreground">
                  <th className="px-4 py-2.5 font-medium">Column</th>
                  <th className="px-4 py-2.5 font-medium">Type</th>
                  <th className="px-4 py-2.5 font-medium">Complete</th>
                  <th className="px-4 py-2.5 font-medium">Distinct</th>
                  <th className="px-4 py-2.5 font-medium">Summary</th>
                </tr>
              </thead>
              <tbody>
                {ds.profile.columns.map((c) => (
                  <ColumnRow key={c.name} c={c} busy={busyColumn === c.name} onChange={(change) => changeColumn(c.name, change)} />
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="flex flex-col gap-3">
          {error && <ErrorNote message={error} />}
          {page && (
            <>
              <DataTable
                columns={page.columns.map((c) => ({ key: c, label: pretty(c) }))}
                rows={page.rows}
                maxHeight={600}
                sort={sort}
                onSort={(key) => {
                  setOffset(0);
                  setSort((s) => (s?.key === key ? { key, desc: !s.desc } : { key, desc: true }));
                }}
              />
              <div className="flex items-center justify-between text-sm text-muted-foreground">
                <span className="tabular">
                  {offset + 1}–{Math.min(offset + PAGE, page.total)} of {page.total.toLocaleString()} rows
                </span>
                <div className="flex items-center gap-1">
                  <Button variant="outline" size="sm" onClick={() => downloadCsv(`${ds.name.replace(/\.\w+$/, "")}-page.csv`, page.columns, page.rows)}>
                    <Download /> This page
                  </Button>
                  <Button variant="outline" size="icon-sm" disabled={offset === 0} onClick={() => setOffset((o) => Math.max(0, o - PAGE))} aria-label="Previous page">
                    <ChevronLeft />
                  </Button>
                  <Button variant="outline" size="icon-sm" disabled={offset + PAGE >= page.total} onClick={() => setOffset((o) => o + PAGE)} aria-label="Next page">
                    <ChevronRight />
                  </Button>
                </div>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
