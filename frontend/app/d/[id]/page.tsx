"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import {
  AlertTriangle, ArrowRight, Lightbulb, MessageSquareText, Sparkles, TrendingDown, TrendingUp, Users,
} from "lucide-react";

import { useDataset } from "@/components/app/dataset-context";
import { ErrorNote, PageHeader } from "@/components/app/states";
import { ChartCard } from "@/components/charts/chart-card";
import { ChartView } from "@/components/charts/chart-view";
import { aggregateTable, chartSubtitle } from "@/components/charts/helpers";
import { StatTile } from "@/components/stat-tile";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type DashboardChart, type InsightCard } from "@/lib/api";
import { formatNumber } from "@/lib/format";
import { cn } from "@/lib/utils";

const INSIGHT_ICON: Record<InsightCard["kind"], React.ComponentType<{ className?: string }>> = {
  change: TrendingUp,
  driver: Users,
  forecast: Sparkles,
  segment: Lightbulb,
  quality: AlertTriangle,
};

function InsightTile({ card }: { card: InsightCard }) {
  const Icon = card.kind === "change" && card.tone === "bad" ? TrendingDown : INSIGHT_ICON[card.kind];
  return (
    <div className="flex gap-3 rounded-xl bg-card p-4 ring-1 ring-border">
      <div
        className={cn(
          "flex size-8 shrink-0 items-center justify-center rounded-lg",
          card.tone === "good" && "bg-good/12 text-up",
          card.tone === "bad" && "bg-critical/10 text-down",
          card.tone === "warning" && "bg-warning/20 text-foreground",
          card.tone === "neutral" && "bg-accent text-accent-foreground"
        )}
      >
        <Icon className="size-4" aria-hidden />
      </div>
      <div className="min-w-0">
        <p className="text-sm font-medium">{card.title}</p>
        <p className="mt-0.5 text-sm text-muted-foreground">{card.body}</p>
      </div>
    </div>
  );
}

export default function OverviewPage() {
  const ds = useDataset();
  const p = ds.profile;
  const [charts, setCharts] = useState<DashboardChart[] | null>(null);
  const [source, setSource] = useState<"ai" | "rules" | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    api
      .dashboard(ds.id)
      .then((d) => active && (setCharts(d.charts), setSource(d.source)))
      .catch((e: Error) => active && setError(e.message));
    return () => {
      active = false;
    };
  }, [ds.id]);

  const healthTone = p.health_score >= 80 ? "good" : p.health_score >= 60 ? "warning" : "bad";

  return (
    <div className="flex flex-col gap-8">
      <PageHeader
        title="Overview"
        description={`${ds.name} ·${p.roles.metrics.length} metrics, ${p.roles.dimensions.length} categories${p.roles.dates.length ? `, ${p.roles.dates.length} date column` : ""}`}
        actions={
          <Button asChild>
            <Link href={`/d/${ds.id}/ask`}>
              <MessageSquareText /> Ask a question
            </Link>
          </Button>
        }
      />

      <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
        <StatTile label="Rows" value={formatNumber(ds.rows, { compact: false })} hint={p.duplicates_removed ? `${p.duplicates_removed} duplicates removed` : "No duplicates"} />
        <StatTile label="Columns" value={String(ds.columns)} hint={`${p.roles.metrics.length} numeric · ${p.roles.dimensions.length} categories`} />
        <StatTile label="Missing cells" value={`${p.missing_percentage}%`} hint={p.missing_percentage ? "Kept as missing, not guessed" : "Complete"} />
        <div className="flex flex-col gap-1 rounded-xl bg-card p-4 ring-1 ring-border">
          <span className="text-xs font-medium text-muted-foreground">Data health</span>
          <span className="text-2xl font-semibold tracking-tight">{p.health_score}/100</span>
          <Badge variant={healthTone} className="w-fit">
            {healthTone === "good" ? "Good" : healthTone === "warning" ? "Fair" : "Needs attention"}
          </Badge>
        </div>
      </div>

      {(ds.insight || p.insights.length > 0) && (
        <section className="grid gap-4 lg:grid-cols-[1fr_1.4fr]">
          <div className="flex flex-col gap-3 rounded-xl bg-accent/60 p-5 ring-1 ring-primary/15">
            <p className="flex items-center gap-2 text-sm font-semibold text-accent-foreground">
              <Sparkles className="size-4" aria-hidden /> AI summary
            </p>
            <p className="text-sm leading-relaxed">
              {ds.insight ?? "Add a GROQ_API_KEY to backend/.env to get an AI-written summary. The insights next to this are computed directly from your data."}
            </p>
            {p.suggested_questions.length > 0 && (
              <div className="mt-auto flex flex-col gap-1.5 pt-2">
                <p className="text-xs font-medium text-muted-foreground">Try asking</p>
                {p.suggested_questions.slice(0, 3).map((q) => (
                  <Link key={q} href={`/d/${ds.id}/ask?q=${encodeURIComponent(q)}`}
                    className="group flex items-center justify-between gap-2 rounded-lg bg-card px-3 py-2 text-sm ring-1 ring-border transition-colors hover:ring-primary/40">
                    {q}
                    <ArrowRight className="size-3.5 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5" aria-hidden />
                  </Link>
                ))}
              </div>
            )}
          </div>
          <div className="grid content-start gap-3 sm:grid-cols-2">
            {p.insights.map((card, i) => (
              <InsightTile key={i} card={card} />
            ))}
          </div>
        </section>
      )}

      <section className="flex flex-col gap-4">
        <div className="flex items-center justify-between">
          <h2 className="text-base font-semibold">Dashboard</h2>
          {source && (
            <Badge variant="outline">
              <Sparkles aria-hidden /> {source === "ai" ? "Picked by AI" : "Picked automatically"}
            </Badge>
          )}
        </div>
        {error && <ErrorNote message={error} />}
        {!charts && !error && (
          <div className="grid gap-4 lg:grid-cols-2">
            {Array.from({ length: 4 }).map((_, i) => (
              <Skeleton key={i} className="h-80" />
            ))}
          </div>
        )}
        {charts && (
          <div className="grid gap-4 lg:grid-cols-2">
            {charts.map((c, i) => (
              <ChartCard key={i} title={c.title} subtitle={chartSubtitle(c)} table={aggregateTable(c)}>
                <ChartView type={c.chart_type} data={c.data} series={c.series} xKind={c.x_kind}
                  stacked={!!c.breakdown && c.chart_type === "bar" && (c.agg === "sum" || c.agg === "count")} xLabel={pretty(c.x)} height={260} />
              </ChartCard>
            ))}
          </div>
        )}
      </section>

      {p.anomalies.length > 0 && (
        <section className="flex flex-col gap-3">
          <h2 className="text-base font-semibold">Data quality notes</h2>
          <ul className="flex flex-col divide-y rounded-xl bg-card ring-1 ring-border">
            {p.anomalies.map((a, i) => (
              <li key={i} className="flex items-start gap-3 px-4 py-3 text-sm">
                <Badge variant={a.severity === "serious" ? "bad" : "warning"}>
                  <AlertTriangle aria-hidden /> {a.severity === "serious" ? "Serious" : "Warning"}
                </Badge>
                <span>{a.message}</span>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function pretty(s: string) {
  return s.replace(/_/g, " ");
}
