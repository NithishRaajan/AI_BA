"use client";

import { Suspense, useEffect, useRef, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import {
  ArrowUp, BarChart3, ChartArea, CornerDownRight, Code2, Compass, History, LineChart as LineIcon, RotateCcw, ScatterChart as ScatterIcon, Sparkles, Table2, Trash2,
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
import { Skeleton } from "@/components/ui/skeleton";
import { api, ApiError, type ChartType, type ChatResponse, type ChatSummary, type ChatTurn, type ExploreSettings } from "@/lib/api";
import { formatNumber, pretty, timeAgo } from "@/lib/format";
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

function AnswerText({ text, error }: { text: string; error?: boolean }) {
  return (
    <div className={cn("answer max-w-[95%] text-sm leading-relaxed", error && "text-down")}>
      {text.split(/\n\n+/).map((para, i) => (
        <p key={i}>{para}</p>
      ))}
    </div>
  );
}

function PastChats({ chats, error, current, onOpen, onDelete }: {
  chats: ChatSummary[] | null;
  error: string | null;
  current: string | null;
  onOpen: (id: string) => void;
  onDelete: (chat: ChatSummary) => void;
}) {
  return (
    <section id="past-chats" aria-label="Past chats" className="mb-4 rounded-xl bg-card p-2 ring-1 ring-border">
      {error && <p role="alert" className="px-2 py-1.5 text-sm text-down">{error}</p>}
      {!chats && !error && <Skeleton className="h-9" />}
      {chats?.length === 0 && <p className="px-2 py-1.5 text-sm text-muted-foreground">No past chats yet. Your questions and answers are saved here.</p>}
      {chats && chats.length > 0 && (
        <ul className="flex max-h-72 flex-col gap-0.5 overflow-y-auto">
          {chats.map((c) => (
            <li key={c.id} className={cn("flex items-center gap-1 rounded-lg pr-1 transition-colors hover:bg-muted", c.id === current && "bg-muted")}>
              <button type="button" onClick={() => onOpen(c.id)} aria-current={c.id === current || undefined}
                className="flex min-w-0 flex-1 items-baseline gap-3 rounded-lg px-2 py-2 text-left text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring/50">
                <span className={cn("min-w-0 flex-1 truncate", c.id === current && "font-medium")}>{c.title}</span>
                <span className="shrink-0 text-xs text-muted-foreground">
                  {c.questions} {c.questions === 1 ? "question" : "questions"} · {timeAgo(c.updated_at)}
                </span>
              </button>
              <Button variant="ghost" size="icon-sm" onClick={() => onDelete(c)} aria-label={`Delete chat: ${c.title}`}>
                <Trash2 />
              </Button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Chat() {
  const ds = useDataset();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  // The open chat is in the address (?chat=...), so refresh, Back and links all lead to it
  const chatParam = searchParams.get("chat");
  const [chats, setChats] = useState<ChatSummary[] | null>(null);
  const [chatsError, setChatsError] = useState<string | null>(null);
  const [showChats, setShowChats] = useState(false);
  const [loading, setLoading] = useState(false);
  const [messages, setMessages] = useState<Message[]>([]);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  // The answer being written, as far as it has arrived
  const [draft, setDraft] = useState("");
  const bottomRef = useRef<HTMLDivElement>(null);
  const sentInitial = useRef(false);
  const openChat = useRef<string | null>(null);
  // Goes up whenever another chat is shown, so a late answer doesn't land in the wrong one
  const view = useRef(0);

  const refreshChats = () =>
    api.chats(ds.id).then(
      (r) => {
        setChats(r.chats);
        setChatsError(null);
      },
      (e: Error) => setChatsError(e.message)
    );

  const send = async (text: string) => {
    const question = text.trim();
    if (!question || busy || loading) return;
    const sentFrom = view.current;
    const history: ChatTurn[] = messages
      .filter((m) => !m.error)
      .slice(-6)
      .map((m) => ({ role: m.role, content: m.content, sql: m.response?.sql ?? null }));
    setMessages((m) => [...m, { role: "user", content: question }]);
    setInput("");
    setBusy(true);
    try {
      const response = await api.chat(ds.id, question, history, openChat.current, (text) => {
        if (view.current === sentFrom) setDraft(text);
      });
      refreshChats();
      if (view.current !== sentFrom) return; // it's in Past chats
      if (response.chat_id && response.chat_id !== openChat.current) {
        openChat.current = response.chat_id;
        window.history.replaceState(null, "", `${pathname}?chat=${response.chat_id}`);
      }
      setMessages((m) => [...m, { role: "assistant", content: response.answer, response }]);
    } catch (e) {
      if (view.current !== sentFrom) return;
      setMessages((m) => [...m, { role: "assistant", content: (e as Error).message, error: true }]);
    } finally {
      if (view.current === sentFrom) {
        setBusy(false);
        setDraft("");
      }
    }
  };

  const show = (id: string | null) => {
    const shown = ++view.current;
    openChat.current = id;
    setMessages([]);
    setBusy(false);
    setDraft("");
    setLoading(!!id);
    if (!id) return;
    api
      .getChat(ds.id, id)
      .then((chat) => {
        if (view.current === shown) setMessages(chat.messages);
      })
      .catch((e: Error) => {
        if (view.current !== shown) return;
        if (e instanceof ApiError && e.status === 404) {
          // It was deleted, so the next question starts a new chat
          openChat.current = null;
          window.history.replaceState(null, "", pathname);
        }
        setMessages([{ role: "assistant", content: e.message, error: true }]);
      })
      .finally(() => {
        if (view.current === shown) setLoading(false);
      });
  };

  const goTo = (id: string | null) => {
    setShowChats(false);
    if (id !== null && id === openChat.current) return;
    show(id);
    window.history.pushState(null, "", id ? `${pathname}?chat=${id}` : pathname);
  };

  const removeChat = async (chat: ChatSummary) => {
    if (!confirm(`Delete the chat "${chat.title}"? This can't be undone.`)) return;
    try {
      await api.deleteChat(ds.id, chat.id);
    } catch (e) {
      setChatsError((e as Error).message);
      return;
    }
    if (chat.id === openChat.current) {
      show(null);
      window.history.replaceState(null, "", pathname);
    }
    refreshChats();
  };

  useEffect(() => {
    refreshChats();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ds.id]);

  // Opened from a link, or with Back and Forward
  useEffect(() => {
    if (chatParam !== openChat.current) show(chatParam);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [chatParam]);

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

  useEffect(() => {
    // Keep up with the answer as it grows, unless the reader has scrolled up
    const page = document.documentElement;
    if (draft && page.scrollHeight - window.scrollY - window.innerHeight < 120) window.scrollTo({ top: page.scrollHeight });
  }, [draft]);

  const lastResponse = [...messages].reverse().find((m) => m.response)?.response;
  const lastFollowups = lastResponse && lastResponse.intent !== "clarify" ? lastResponse.followups : [];
  const suggestions = messages.length === 0 ? ds.profile.suggested_questions : lastFollowups;

  return (
    <div className="mx-auto flex min-h-[calc(100dvh-8rem)] max-w-3xl flex-col">
      <div className="flex items-start justify-between gap-3 pb-4">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Ask AI</h1>
          <p className="mt-1 text-sm text-muted-foreground">Answers are computed from your data. Open the SQL under any answer to check it.</p>
        </div>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {(messages.length > 0 || loading) && (
            <Button variant="ghost" size="sm" onClick={() => goTo(null)}>
              <RotateCcw /> New chat
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => setShowChats((v) => !v)} aria-expanded={showChats} aria-controls={showChats ? "past-chats" : undefined}>
            <History /> Past chats{chats && chats.length > 0 ? ` (${chats.length})` : ""}
          </Button>
        </div>
      </div>
      {showChats && <PastChats chats={chats} error={chatsError} current={chatParam} onOpen={goTo} onDelete={removeChat} />}

      <div className="flex flex-1 flex-col gap-6 py-2" aria-live="polite" aria-busy={busy}>
        {loading && (
          <div className="flex flex-col gap-4" aria-label="Loading chat">
            <Skeleton className="ml-auto h-10 w-1/2" />
            <Skeleton className="h-40" />
          </div>
        )}
        {messages.length === 0 && !loading && (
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
              <AnswerText text={m.content} error={m.error} />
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
        {busy && draft && <AnswerText text={draft} />}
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
        {suggestions.length > 0 && !busy && !loading && (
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
          <Button type="submit" size="icon" disabled={!input.trim() || busy || loading} aria-label="Send">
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
