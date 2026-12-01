"use client";

import { useEffect, useState } from "react";
import { AlertTriangle, BrainCircuit, Loader2, Play, Sigma, Sparkles, Trophy, X } from "lucide-react";

import { useDataset } from "@/components/app/dataset-context";
import { ErrorNote, PageHeader } from "@/components/app/states";
import { ChartCard } from "@/components/charts/chart-card";
import { DriverBars } from "@/components/charts/driver-bars";
import { StatTile } from "@/components/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { Select } from "@/components/ui/select";
import { api, type PredictResult, type RegressionResult, type SimulatorFeature, type TrainResult } from "@/lib/api";
import { formatNumber, formatPct, pretty } from "@/lib/format";

function Interpretation({ text }: { text: string | null }) {
  if (!text) return null;
  return (
    <div className="flex gap-3 rounded-xl bg-accent/60 p-4 text-sm ring-1 ring-primary/15">
      <Sparkles className="mt-0.5 size-4 shrink-0 text-accent-foreground" aria-hidden />
      <div className="answer leading-relaxed">
        {text.split(/\n\n+/).map((p, i) => (
          <p key={i}>{p}</p>
        ))}
      </div>
    </div>
  );
}

function HBar({ label, value, max, display }: { label: string; value: number; max: number; display: string }) {
  return (
    <li className="grid grid-cols-[minmax(6rem,10rem)_1fr_4rem] items-center gap-3 text-sm">
      <span className="truncate" title={label}>
        {label}
      </span>
      <div className="h-4" role="img" aria-label={`${label}: ${display}`}>
        <div className="h-full rounded-r bg-[var(--series-1)]" style={{ width: `${Math.max(1, (value / (max || 1)) * 100)}%` }} />
      </div>
      <span className="text-right tabular">{display}</span>
    </li>
  );
}

function FeatureInput({ f, value, onChange }: { f: SimulatorFeature; value: string | number; onChange: (v: string | number) => void }) {
  if (f.type === "categorical") {
    return <Select label={pretty(f.name)} value={String(value)} onChange={onChange} options={(f.categories ?? []).map((c) => ({ value: c, label: c }))} />;
  }
  const min = f.min ?? 0;
  const max = f.max ?? 100;
  const step = Number.isInteger(min) && Number.isInteger(max) && max - min > 20 ? 1 : (max - min) / 100 || 0.01;
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={`f-${f.name}`} className="flex justify-between text-xs font-medium text-muted-foreground">
        {pretty(f.name)}
        <span className="text-foreground tabular">{formatNumber(Number(value), { compact: false })}</span>
      </label>
      <input id={`f-${f.name}`} type="range" min={min} max={max} step={step} value={Number(value)} onChange={(e) => onChange(Number(e.target.value))}
        className="accent-[var(--primary)]" />
      <div className="flex justify-between text-[11px] text-muted-foreground tabular">
        <span>{formatNumber(min)}</span>
        <span>{formatNumber(max)}</span>
      </div>
    </div>
  );
}

function AutoML() {
  const ds = useDataset();
  const candidates = ds.profile.columns.filter((c) => c.role === "metric" || c.role === "dimension").map((c) => c.name);
  const [target, setTarget] = useState(ds.profile.roles.default_metric ?? candidates[0] ?? "");
  const [result, setResult] = useState<TrainResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [inputs, setInputs] = useState<Record<string, string | number>>({});
  const [model, setModel] = useState("");
  const [prediction, setPrediction] = useState<PredictResult | null>(null);

  const [exclude, setExclude] = useState<string[]>([]);

  const train = async (excluded: string[] = exclude) => {
    setBusy(true);
    setError(null);
    setExclude(excluded);
    try {
      const r = await api.train(ds.id, target, excluded);
      setResult(r);
      setModel(r.best);
      setInputs(Object.fromEntries(r.simulator.map((f) => [f.name, f.type === "numeric" ? (f.median ?? 0) : (f.mode ?? "")])));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!result) return;
    let active = true;
    const t = setTimeout(() => {
      api.predict(ds.id, inputs, model).then((p) => active && setPrediction(p)).catch(() => null);
    }, 150);
    return () => {
      active = false;
      clearTimeout(t);
    };
  }, [ds.id, result, inputs, model]);

  const best = result?.leaderboard[0];
  const maxImportance = Math.max(...(result?.importances.map((i) => i.importance) ?? [1]));

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-3 rounded-xl bg-card p-4 ring-1 ring-border">
        <Select className="w-64" label="What do you want to predict?" value={target} onChange={(v) => (setTarget(v), setExclude([]))}
          options={candidates.map((c) => ({ value: c, label: pretty(c) }))} />
        <Button onClick={() => train()} disabled={busy || !target} size="lg">
          {busy ? <Loader2 className="animate-spin" /> : <Play />} {busy ? "Training 3 models…" : "Train models"}
        </Button>
        <p className="text-xs text-muted-foreground">Trains three model types on 80% of rows and scores them on the other 20%.</p>
      </div>

      {error && <ErrorNote message={error} />}

      {exclude.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5 text-sm text-muted-foreground">
          Not using:
          {exclude.map((f) => (
            <button key={f} type="button" onClick={() => train(exclude.filter((x) => x !== f))} disabled={busy}
              className="inline-flex items-center gap-1 rounded-md bg-muted px-2 py-0.5 text-xs text-foreground hover:bg-secondary" aria-label={`Use ${pretty(f)} again`}>
              {pretty(f)} <X className="size-3" aria-hidden />
            </button>
          ))}
        </div>
      )}

      {result?.leakage_warning && (
        <div role="alert" className="flex flex-wrap items-start gap-3 rounded-xl bg-warning/15 p-4 text-sm ring-1 ring-warning/40">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div className="min-w-0 flex-1">
            <p className="font-medium">
              {pretty(result.leakage_warning.feature)} drives {formatPct(result.leakage_warning.importance, 0)} of every prediction
            </p>
            <p className="mt-0.5 text-muted-foreground">
              If {pretty(result.leakage_warning.feature).toLowerCase()} is only known after {pretty(result.target).toLowerCase()}{" "}
              (for example it&apos;s calculated from it), the score above is too optimistic. Retrain without it to see the real accuracy.
            </p>
          </div>
          <Button variant="outline" size="sm" disabled={busy} onClick={() => train([...exclude, result.leakage_warning!.feature])}>
            Retrain without {pretty(result.leakage_warning.feature).toLowerCase()}
          </Button>
        </div>
      )}

      {result && best && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile label="Best model" value={best.label} hint={result.task === "regression" ? "predicts a number" : "predicts a category"} />
            <StatTile label={best.metric} value={result.task === "regression" ? best.score.toFixed(2) : formatPct(best.score * 100, 1)}
              hint={result.task === "regression" ? "1.0 is perfect, 0 is no better than the average" : "share of test rows predicted correctly"} />
            <StatTile label="Trained on" value={formatNumber(result.rows, { compact: false })} hint="rows" />
          </div>
          <Interpretation text={result.interpretation} />

          <div className="grid gap-4 lg:grid-cols-2">
            <ChartCard title="Model leaderboard" subtitle={`Scored on held-out rows · ${best.metric}`}
              table={{ columns: [{ key: "label", label: "Model" }, { key: "score", label: best.metric }], rows: result.leaderboard }}>
              <ul className="flex flex-col gap-2.5">
                {result.leaderboard.map((m, i) => (
                  <li key={m.name} className="flex items-center justify-between gap-3 rounded-lg px-3 py-2 text-sm ring-1 ring-border">
                    <span className="flex items-center gap-2">
                      {i === 0 && <Trophy className="size-4 text-[var(--status-warning)]" aria-label="Best" />}
                      {m.label}
                    </span>
                    <span className="font-medium tabular">{result.task === "regression" ? m.score.toFixed(3) : formatPct(m.score * 100, 1)}</span>
                  </li>
                ))}
              </ul>
            </ChartCard>
            <ChartCard title="What the model relies on" subtitle="Share of predictive power (permutation importance)"
              table={{ columns: [{ key: "feature", label: "Input" }, { key: "importance", label: "Importance %" }], rows: result.importances }}>
              <ul className="flex flex-col gap-2">
                {result.importances.slice(0, 8).map((f) => (
                  <HBar key={f.feature} label={pretty(f.feature)} value={f.importance} max={maxImportance} display={formatPct(f.importance, 0)} />
                ))}
              </ul>
            </ChartCard>
          </div>

          <section className="grid gap-4 rounded-xl bg-card p-5 ring-1 ring-border lg:grid-cols-[1.4fr_1fr]">
            <div className="flex flex-col gap-4">
              <div>
                <h3 className="text-sm font-semibold">What-if simulator</h3>
                <p className="mt-0.5 text-xs text-muted-foreground">Change the most important inputs and watch the prediction update. Other inputs use typical values.</p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                {result.simulator.map((f) => (
                  <FeatureInput key={f.name} f={f} value={inputs[f.name] ?? ""} onChange={(v) => setInputs((s) => ({ ...s, [f.name]: v }))} />
                ))}
              </div>
              <Select className="w-56" label="Model" value={model} onChange={setModel}
                options={result.leaderboard.map((m) => ({ value: m.name, label: m.label }))} />
            </div>
            <div className="flex flex-col justify-center gap-3 rounded-xl bg-muted p-5">
              <p className="text-xs font-medium text-muted-foreground">Predicted {pretty(result.target).toLowerCase()}</p>
              <p className="text-4xl font-semibold tracking-tight tabular" aria-live="polite">
                {prediction ? (typeof prediction.prediction === "number" ? formatNumber(prediction.prediction, { compact: false }) : prediction.prediction) : "—"}
              </p>
              {prediction?.probabilities && (
                <ul className="flex flex-col gap-1.5">
                  {Object.entries(prediction.probabilities)
                    .sort((a, b) => b[1] - a[1])
                    .slice(0, 5)
                    .map(([k, v]) => (
                      <HBar key={k} label={k} value={v} max={1} display={formatPct(v * 100, 0)} />
                    ))}
                </ul>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  );
}

function Regression() {
  const ds = useDataset();
  const [target, setTarget] = useState(ds.profile.roles.default_metric ?? ds.profile.roles.metrics[0] ?? "");
  const [result, setResult] = useState<RegressionResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const run = async () => {
    setBusy(true);
    setError(null);
    try {
      setResult(await api.regression(ds.id, target));
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const fit = result?.final ?? result?.baseline;

  return (
    <div className="flex flex-col gap-6">
      <div className="flex flex-wrap items-end gap-3 rounded-xl bg-card p-4 ring-1 ring-border">
        <Select className="w-64" label="Metric to explain" value={target} onChange={setTarget}
          options={ds.profile.roles.metrics.map((m) => ({ value: m, label: pretty(m) }))} />
        <Button onClick={run} disabled={busy || !target} size="lg">
          {busy ? <Loader2 className="animate-spin" /> : <Sigma />} Run analysis
        </Button>
        <p className="text-xs text-muted-foreground">Linear regression that keeps only statistically significant drivers (p &lt; 0.05).</p>
      </div>
      {error && <ErrorNote message={error} />}
      {result && fit && (
        <>
          <div className="grid gap-3 sm:grid-cols-3">
            <StatTile label="Explained variation (R²)" value={formatPct(fit.r_squared * 100, 0)} hint={`of the ups and downs in ${pretty(result.target).toLowerCase()}`} />
            <StatTile label="Significant drivers" value={String(result.final?.features ?? 0)} hint={`of ${result.baseline.features} tested`} />
            <StatTile label="Rows used" value={formatNumber(result.rows, { compact: false })} />
          </div>
          <Interpretation text={result.interpretation} />
          <ChartCard title={`What moves ${pretty(result.target).toLowerCase()}`}
            subtitle="Change in the metric when an input rises by one typical step (one standard deviation)"
            table={{
              columns: [{ key: "feature", label: "Input" }, { key: "effect_per_std", label: "Effect" }, { key: "coefficient", label: "Coefficient" }, { key: "p_value", label: "p-value" }],
              rows: result.effects,
            }}>
            <DriverBars
              rows={result.effects.slice(0, 10).map((e) => ({ value: e.feature, current: 0, previous: 0, delta: e.effect_per_std, share_of_change: null, pct_change: null }))}
              label={(r) => {
                const e = result.effects.find((x) => x.feature === r.value);
                return `${pretty(r.value)}${e && !e.significant ? " (not significant)" : ""}`;
              }}
            />
          </ChartCard>
          {result.dropped.length > 0 && (
            <p className="text-sm text-muted-foreground">
              <Badge variant="outline" className="mr-2">Dropped</Badge>
              {result.dropped.slice(0, 12).map(pretty).join(", ")}
              {result.dropped.length > 12 ? ` and ${result.dropped.length - 12} more` : ""} — no reliable effect found.
            </p>
          )}
        </>
      )}
    </div>
  );
}

export default function ModelsPage() {
  const [tab, setTab] = useState<"automl" | "regression">("automl");
  return (
    <div className="flex flex-col gap-6">
      <PageHeader title="Models" description="Train predictive models in one click, or find which inputs really drive a metric." />
      <Segmented value={tab} onChange={setTab} options={[
        { value: "automl", label: "Predict", icon: <BrainCircuit /> },
        { value: "regression", label: "What drives it", icon: <Sigma /> },
      ]} />
      {tab === "automl" ? <AutoML /> : <Regression />}
    </div>
  );
}
