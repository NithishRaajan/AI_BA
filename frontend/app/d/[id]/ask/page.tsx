"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUp, BarChart3, ChartArea, CornerDownRight, Code2, Compass, LineChart as LineIcon, RotateCcw, ScatterChart as ScatterIcon, Sparkles, Table2,
} from "lucide-react";

import { useDataset, useFilters } from "@/components/app/dataset-context";
import { ChartCard } from "@/components/charts/chart-card";
import { ForecastChart } from "@/components/charts/forecast-chart";
import { forecastTable } from "@/components/charts/helpers";
import { PinButton } from "@/components/charts/pin-button";
import { QueryChart } from "@/components/charts/query-chart";
import { DataTable } from "@/components/data-table";
import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import { api, type ChartType, type ChatResponse, type ChatTurn, type ExploreSettings } from "@/lib/api";
import { formatNumber, pretty } from "@/lib/format";
import { cn } from "@/lib/utils";

interface Message {
  role: "user" | "assistant";
  content: string;
  response?: ChatResponse;
  error?: boolean;
}

type View = ChartType | "table";

const VIEWS: Record<View, { value: View; label: string; icon: React.ReactNode }> = {
  bar: { value: "bar", label: "Bar", icon: <BarChart3 /> },
  line: { value: "line", label: "Line", icon: <LineIcon /> },
  area: { value: "area", label: "Area", icon: <ChartArea /> },
  scatter: { value: "scatter", label: "Scatter", icon: <ScatterIcon /> },
  table: { value: "table", label: "Table", icon: <Table2 /> },
};

/** Bar, line and table, plus area if that's how the answer came. Two plain numbers only make sense as points. */
function viewsFor(type: ChartType): View[] {
  if (type === "scatter") return ["scatter", "table"];
  return type === "area" ? ["bar", "line", "area", "table"] : ["bar", "line", "table"];
}

function OpenInExplore({ settings, view }: { settings: ExploreSettings; view: View }) {
  const ds = useDataset();
  const router = useRouter();
  const { setFilters } = useFilters();

  const open = () => {
    const q = new URLSearchParams({ type: view === "table" ? settings.chart_type : view, x: settings.x, agg: settings.agg });
    if (settings.y) q.set("y", settings.y);
    if (settings.breakdown) q.set("split", settings.breakdown);
    if (settings.grain) q.set("grain", settings.grain);
    // The answer's own filters replace the filter bar's, otherwise Explore would show different numbers
    setFilters(settings.filters ?? {});
    router.push(`/d/${ds.id}/explore?${q}`);
  };

  return (
    <Button variant="outline" size="sm" onClick={open} title="Opens this chart in Explore and sets the filter bar to match">
      <Compass /> Open in Explore
    </Button>
  );
}

function AnswerVisual({ r }: { r: ChatResponse }) {
  const [picked, setPicked] = useState<View | null>(null);
  const [showData, setShowData] = useState(false);
  const [showSql, setShowSql] = useState(false);

  if (r.chart.type === "forecast" && r.forecast) {
    const { series_label, method, date_column, metric, agg, grain, horizon } = r.forecast;
    const title = `${series_label} forecast`;
    return (
      <div className="flex flex-col gap-3">
        <ChartCard title={title} subtitle={`${method} · per ${grain}`} table={forecastTable(r.forecast)}>
          <ForecastChart result={r.forecast} height={260} />
        </ChartCard>
        <div className="flex flex-wrap items-center gap-1.5">
          <PinButton spec={{ kind: "forecast", title, date_column, metric, agg, grain, horizon }} />
        </div>
      </div>
    );
  }

  const columns = r.columns.map((c) => ({ key: c, label: pretty(c) }));
  const single = r.row_count === 1 && r.columns.length <= 2 && r.data[0];
  const numericCol = single ? r.columns.find((c) => typeof r.data[0][c] === "number") : undefined;
  const labelCol = single ? r.columns.find((c) => c !== numericCol && r.data[0][c] !== null) : undefined;
  const chartType = r.chart.type !== "none" && r.chart.type !== "forecast" && r.chart.x && r.chart.y?.length ? r.chart.type : null;
  const view = picked ?? chartType;
  const overTime = chartType === "line" || chartType === "area";

  return (
    <div className="flex flex-col gap-3">
      {single && numericCol && (
        <div className="w-fit rounded-xl bg-card px-5 py-4 ring-1 ring-border">
          <p className="text-xs text-muted-foreground">
            {pretty(numericCol)}
            {labelCol && <> · <span className="font-medium text-foreground">{String(r.data[0][labelCol])}</span></>}
          </p>
          <p className="text-3xl font-semibold tracking-tight tabular">{formatNumber(Number(r.data[0][numericCol]), { compact: false })}</p>
        </div>
      )}
      {chartType && view && (
        <ChartCard title={r.chart.y!.map(pretty).join(", ")} subtitle={`by ${pretty(r.chart.x).toLowerCase()}${view === "table" ? ` · ${r.data.length > 200 ? "first 200 of " : ""}${r.row_count.toLocaleString()} rows` : ""}`} table={{ columns, rows: r.data }} tableToggle={false}>
          {view === "table" ? (
            <DataTable columns={columns} rows={r.data.slice(0, 200)} maxHeight={320} />
          ) : (
            <QueryChart type={view} data={r.data} x={r.chart.x!} y={r.chart.y!} overTime={overTime} />
          )}
        </ChartCard>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        {chartType && view && (
          <Segmented label="Show answer as" labelHidden value={view} onChange={setPicked} options={viewsFor(chartType).map((v) => VIEWS[v])} />
        )}
        {chartType && view && r.explore && <OpenInExplore settings={r.explore} view={view} />}
        {chartType && view && r.sql && (
          <PinButton spec={{
            kind: "sql",
            title: `${r.chart.y!.map(pretty).join(", ")} by ${pretty(r.chart.x).toLowerCase()}`.slice(0, 200),
            sql: r.sql,
            chart: { type: view === "table" ? chartType : view, x: r.chart.x!, y: r.chart.y! },
          }} />
        )}
        {r.data.length > 0 && !single && !chartType && (
          <Button variant="outline" size="sm" onClick={() => setShowData((v) => !v)} aria-expanded={showData}>
            <Table2 /> {showData ? "Hide" : "Show"} data ({r.row_count.toLocaleString()} rows)
          </Button>
        )}
        {r.sql && (
          <Button variant="outline" size="sm" onClick={() => setShowSql((v) => !v)} aria-expanded={showSql}>
            <Code2 /> {showSql ? "Hide" : "Show"} SQL
          </Button>
        )}
      </div>
      {showData && <DataTable columns={columns} rows={r.data.slice(0, 200)} maxHeight={320} />}
      {showSql && r.sql && (
        <pre className="overflow-x-auto rounded-lg bg-muted p-3 font-mono text-xs leading-relaxed">{r.sql}</pre>
      )}
    </div>
  );
}

function Chat() {
  const ds = useDataset();
  const searchParams = useSearchParams();
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);
  const sentInitial = useRef(false);

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy) return;
    const history: ChatTurn[] = messages
      .filter((m) => !m.error)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content, sql: m.response?.sql ?? null }));
    setMessages((m) => [...m, { role: "user", content: question }]);
    setInput("");
    setBusy(true);
    try {
      const response = await api.chat(ds.id, question, history);
      setMessages((m) => [...m, { role: "assistant", content: response.answer, response }]);
    } catch (e) {
      setMessages((m) => [...m, { role: "assistant", content: (e as Error).message, error: true }]);
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    const q = searchParams.get("q");
    if (q && !sentInitial.current) {
      sentInitial.current = true;
      send(q);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchParams]);

  useEffect(() => {
    // Scroll to the very bottom so the sticky input never covers the newest answer
    if (messages.length) window.scrollTo({ top: document.documentElement.scrollHeight, behavior: "smooth" });
  }, [messages, busy]);

  const lastResponse = [...messages].reverse().find((m) => m.response)?.response;
  const lastFollowups = lastResponse && lastResponse.intent !== "clarify" ? lastResponse.followups : [];
  const suggestions = messages.length === 0 ? ds.profile.suggested_questions : lastFollowups;

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-8rem)] max-w-3xl flex-col">
      <div className="flex items-center justify-between pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Ask AI</h1>
          <p className="mt-1 text-sm text-muted-foreground">Answers are computed from your data. Open the SQL under any answer to check it.</p>
        </div>
        {messages.length > 0 && (
          <Button variant="ghost" size="sm" onClick={() => setMessages([])} disabled={busy}>
            <RotateCcw /> New chat
          </Button>
        )}
      </div>

      <div className="flex flex-1 flex-col gap-6 py-2" aria-live="polite">
        {messages.length === 0 && (
          <div className="flex flex-1 flex-col items-center justify-center gap-3 py-16 text-center">
            <div className="flex size-11 items-center justify-center rounded-xl bg-accent text-accent-foreground">
              <Sparkles className="size-5" aria-hidden />
            </div>
            <p className="font-medium">What would you like to know about {ds.name}?</p>
            <p className="max-w-md text-sm text-muted-foreground">
              Ask for totals, comparisons, trends, top lists or forecasts. Follow-ups like &ldquo;now only for East&rdquo; remember the context.
            </p>
          </div>
        )}
        {messages.map((m, i) =>
          m.role === "user" ? (
            <div key={i} className="ml-auto max-w-[85%] rounded-2xl rounded-br-md bg-primary px-4 py-2.5 text-sm text-primary-foreground">
              {m.content}
            </div>
          ) : (
            <div key={i} className="flex flex-col gap-3">
              <div className={cn("answer max-w-[95%] text-sm leading-relaxed", m.error && "text-down")}>
                {m.content.split(/\n\n+/).map((para, j) => (
                  <p key={j}>{para}</p>
                ))}
              </div>
              {m.response?.intent === "clarify" ? (
                <ul className="flex flex-col gap-1.5" aria-label="Suggested questions">
                  {m.response.followups.map((s) => (
                    <li key={s}>
                      <button type="button" onClick={() => send(s)} disabled={busy}
                        className="flex w-full items-center gap-2 rounded-lg bg-card px-3 py-2 text-left text-sm ring-1 ring-border transition-colors hover:ring-primary/40 disabled:opacity-50">
                        <CornerDownRight className="size-3.5 shrink-0 text-muted-foreground" aria-hidden />
                        {s}
                      </button>
                    </li>
                  ))}
                </ul>
              ) : (
                m.response && <AnswerVisual r={m.response} />
              )}
            </div>
          )
        )}
        {busy && (
          <div className="flex items-center gap-1 text-muted-foreground" aria-label="Thinking">
            <span className="typing-dot size-1.5 rounded-full bg-current" />
            <span className="typing-dot size-1.5 rounded-full bg-current" />
            <span className="typing-dot size-1.5 rounded-full bg-current" />
          </div>
        )}
        <div ref={bottomRef} />
      </div>

      <div className="sticky bottom-0 flex flex-col gap-2 bg-gradient-to-t from-background via-background to-background/0 pb-4 pt-6">
        {suggestions.length > 0 && !busy && (
          <div className="flex flex-wrap gap-1.5">
            {suggestions.slice(0, 4).map((s) => (
              <button key={s} type="button" onClick={() => send(s)}
                className="rounded-full bg-card px-3 py-1.5 text-xs text-muted-foreground ring-1 ring-border transition-colors hover:text-foreground hover:ring-primary/40">
                {s}
              </button>
            ))}
          </div>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
          className="flex items-end gap-2 rounded-2xl bg-card p-2 ring-1 ring-border focus-within:ring-2 focus-within:ring-ring/50"
        >
          <label htmlFor="question" className="sr-only">
            Your question
          </label>
          <textarea
            id="question"
            rows={1}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey) {
                e.preventDefault();
                send(input);
              }
            }}
            placeholder="e.g. Which region had the highest sales last quarter?"
            className="max-h-40 min-h-9 flex-1 resize-none bg-transparent px-2 py-2 text-sm outline-none placeholder:text-muted-foreground"
          />
          <Button type="submit" size="icon" disabled={!input.trim() || busy} aria-label="Send">
            <ArrowUp />
          </Button>
        </form>
      </div>
    </div>
  );
}

export default function AskPage() {
  return (
    <Suspense>
      <Chat />
    </Suspense>
  );
}
