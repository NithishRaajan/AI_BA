"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { BarChart3, FileSpreadsheet, MessageSquareText, Search, ShieldCheck, Trash2, TrendingUp } from "lucide-react";

import { LanguageSelect } from "@/components/app/language-select";
import { Logo } from "@/components/app/logo";
import { ThemeToggle } from "@/components/app/theme-toggle";
import { UploadDropzone } from "@/components/app/upload-dropzone";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { api, type DatasetListItem } from "@/lib/api";
import { timeAgo } from "@/lib/format";

const FEATURES = [
  { icon: MessageSquareText, title: "Ask in plain English", body: "Answers come from real queries on your data, with the SQL shown." },
  { icon: Search, title: "See why numbers moved", body: "Breaks every change down by region, product, channel and more." },
  { icon: TrendingUp, title: "Forecast with confidence", body: "Seasonal models with likely ranges, checked against your history." },
  { icon: BarChart3, title: "Dashboards in seconds", body: "An AI-picked dashboard, plus a chart builder for everything else." },
];

export default function Home() {
  const [datasets, setDatasets] = useState<DatasetListItem[] | null>(null);
  const [aiReady, setAiReady] = useState<boolean | null>(null);
  const [serverDown, setServerDown] = useState(false);

  useEffect(() => {
    api.listDatasets().then(setDatasets).catch(() => (setDatasets([]), setServerDown(true)));
    api.health().then((h) => setAiReady(h.ai_configured)).catch(() => setAiReady(null));
  }, []);

  const remove = async (id: string) => {
    if (!confirm("Delete this dataset? This can't be undone.")) return;
    await api.deleteDataset(id).catch(() => null);
    setDatasets((d) => d?.filter((x) => x.id !== id) ?? null);
  };

  return (
    <div className="min-h-dvh">
      <header className="mx-auto flex h-16 max-w-6xl items-center justify-between px-6">
        <Logo />
        <div className="flex items-center gap-2">
          {aiReady === false && <Badge variant="warning">AI key missing — add GROQ_API_KEY to backend/.env</Badge>}
          <LanguageSelect labelHidden className="w-36" />
          <ThemeToggle />
        </div>
      </header>

      <main className="mx-auto grid max-w-6xl gap-12 px-6 pb-20 pt-8 lg:grid-cols-[1.1fr_1fr] lg:pt-16">
        <section className="flex flex-col gap-8">
          <div className="flex flex-col gap-4">
            <Badge variant="accent" className="w-fit">
              <ShieldCheck aria-hidden /> Your data stays on your server
            </Badge>
            <h1 className="text-4xl font-semibold tracking-tight text-balance sm:text-5xl">
              Your AI data analyst.
              <span className="block text-muted-foreground">Answers you can check.</span>
            </h1>
            <p className="max-w-lg text-lg text-muted-foreground text-pretty">
              Upload a spreadsheet. Asyst cleans it, finds what changed and why, forecasts what&apos;s next, and answers your questions with the
              query behind every number.
            </p>
          </div>
          <ul className="grid gap-5 sm:grid-cols-2">
            {FEATURES.map(({ icon: Icon, title, body }) => (
              <li key={title} className="flex gap-3">
                <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-accent text-accent-foreground">
                  <Icon className="size-4" aria-hidden />
                </div>
                <div>
                  <p className="text-sm font-medium">{title}</p>
                  <p className="mt-0.5 text-sm text-muted-foreground">{body}</p>
                </div>
              </li>
            ))}
          </ul>
        </section>

        <section className="flex flex-col gap-6">
          <UploadDropzone />
          {serverDown && (
            <p className="rounded-lg bg-warning/15 px-3 py-2 text-sm">
              Can&apos;t reach the backend. Start it with <code className="font-mono text-xs">uvicorn main:app --port 8000</code> in the backend folder.
            </p>
          )}
          <div className="flex flex-col gap-3">
            <h2 className="text-sm font-medium text-muted-foreground">Recent datasets</h2>
            {datasets === null ? (
              <div className="flex flex-col gap-2">
                <Skeleton className="h-16" />
                <Skeleton className="h-16" />
              </div>
            ) : datasets.length === 0 ? (
              <p className="text-sm text-muted-foreground">Nothing yet. Your uploads will show up here.</p>
            ) : (
              <ul className="flex flex-col gap-2">
                {datasets.slice(0, 8).map((d) => (
                  <li key={d.id} className="group flex items-center gap-3 rounded-xl bg-card p-3 ring-1 ring-border transition-shadow hover:ring-primary/40">
                    <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted text-muted-foreground">
                      <FileSpreadsheet className="size-4" aria-hidden />
                    </div>
                    <Link href={`/d/${d.id}`} className="min-w-0 flex-1 rounded-md outline-none focus-visible:ring-3 focus-visible:ring-ring/40">
                      <p className="truncate text-sm font-medium">{d.name}</p>
                      <p className="text-xs text-muted-foreground tabular">
                        {d.rows?.toLocaleString() ?? "?"} rows · {d.columns ?? "?"} columns · {timeAgo(d.created_at)}
                      </p>
                    </Link>
                    {d.health_score !== null && (
                      <Badge variant={d.health_score >= 80 ? "good" : d.health_score >= 60 ? "warning" : "bad"}>
                        Health {d.health_score}
                      </Badge>
                    )}
                    <Button variant="ghost" size="icon-sm" onClick={() => remove(d.id)} aria-label={`Delete ${d.name}`}
                      className="opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100">
                      <Trash2 />
                    </Button>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </section>
      </main>
    </div>
  );
}
