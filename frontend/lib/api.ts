// Typed client for the Asyst FastAPI backend.
import { getLanguage } from "@/lib/language";

export const API_URL = (process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000").replace(/\/$/, "");

export type Role = "date" | "id" | "metric" | "dimension" | "text";
export type Agg = "sum" | "mean" | "median" | "count" | "min" | "max";
export type Grain = "day" | "week" | "month" | "quarter" | "year";
export type ChartType = "bar" | "line" | "area" | "scatter";
export type Tone = "good" | "bad" | "neutral" | "warning";

export interface ColumnProfile {
  name: string;
  role: Role;
  completeness: number;
  null_count: number;
  unique: number;
  /** True when the user picked this column's type on the Data page. */
  overridden?: boolean;
  /** Set on custom metrics: the formula they are calculated with, per row (e.g. "profit / sales"). */
  formula?: string;
  stats: {
    min?: number | string | null;
    max?: number | string | null;
    median?: number | null;
    mean?: number | null;
    sum?: number | null;
    outliers?: number;
    range_days?: number;
    top?: { value: string; count: number }[];
  };
}

export interface Anomaly {
  kind: "outliers" | "missing";
  column: string;
  severity: "warning" | "serious";
  message: string;
}

export interface InsightCard {
  kind: "change" | "driver" | "forecast" | "segment" | "quality" | "anomaly";
  tone: Tone;
  title: string;
  body: string;
  /** For "anomaly" cards: the unusual period and its grain. */
  x?: string;
  grain?: Grain;
}

/** A period whose value is far from the periods around it (robust z-score). */
export interface UnusualPoint {
  x: string;
  value: number;
  /** Median of the 3 periods on either side. */
  expected: number;
  z: number;
  direction: "high" | "low";
}

export interface Profile {
  kpis: { label: string; value: number; unit?: string }[];
  health_score: number;
  missing_percentage: number;
  duplicates_removed: number;
  total_outliers: number;
  columns: ColumnProfile[];
  anomalies: Anomaly[];
  roles: { metrics: string[]; dimensions: string[]; dates: string[]; default_metric: string | null };
  suggested_questions: string[];
  insights: InsightCard[];
  /** How the uploaded file was read (missing on datasets uploaded before this was recorded). */
  source?: FileSource;
}

export interface FileSource {
  format: "csv" | "xlsx";
  encoding?: string;
  delimiter?: "comma" | "semicolon" | "tab" | "pipe";
  sheet?: string;
  sheets?: string[];
}

export interface Dataset {
  id: string;
  name: string;
  created_at: string;
  rows: number;
  columns: number;
  profile: Profile;
  insight: string | null;
  /** Set on versions made by applying a cleaning fix: the dataset this one was made from. */
  parent_id?: string | null;
  version?: number;
  /** Fixes applied so far, oldest first. */
  fixes?: AppliedFix[];
  /** Custom metrics defined on the Data page, in the order they were added. */
  metrics?: CustomMetric[];
  /** Charts pinned to the Overview, oldest first. */
  pins?: Pin[];
}

export interface CustomMetric {
  name: string;
  formula: string;
  /** Columns the formula uses. */
  columns: string[];
}

export interface AppliedFix {
  id: string;
  title: string;
  affected_rows: number;
}

export interface CorrelationPair {
  a: string;
  b: string;
  /** Pearson r, rounded to 2 decimals. */
  r: number;
  /** Rows where both values exist. */
  n: number;
  strength: "weak" | "moderate" | "strong" | "very strong";
  direction: "positive" | "negative";
  /** One column is a custom metric calculated from the other, so the link is expected. */
  derived: boolean;
  sentence: string;
}

export interface CorrelationResult {
  columns: string[];
  /** r for each pair of columns; null on the diagonal or with too few rows. */
  matrix: (number | null)[][];
  pairs: CorrelationPair[];
  rows: number;
  /** Number columns left out because every value is the same. */
  skipped: string[];
  truncated: { shown: number; total: number } | null;
  message: string | null;
}

export interface CleaningFix extends AppliedFix {
  kind: "merge_categories" | "fill_missing" | "drop_missing" | "cap_outliers";
  column: string;
  description: string;
}

export interface DatasetListItem {
  id: string;
  name: string;
  created_at: string;
  rows: number | null;
  columns: number | null;
  health_score: number | null;
}

/** Global filters shared by Overview, Explore, Why it changed and Forecast. Dates are YYYY-MM-DD, inclusive. */
export interface Filters {
  date_column?: string | null;
  start?: string | null;
  end?: string | null;
  /** Column -> values to keep (any of them). */
  categories?: Record<string, string[]>;
}

export interface FilterOptions {
  dates: { column: string; min: string; max: string }[];
  categories: { column: string; values: { value: string; count: number }[]; truncated: boolean }[];
}

export interface Series {
  key: string;
  name: string;
}

export interface AggregateResult {
  x: string;
  y: string | null;
  agg: Agg | null;
  grain: Grain | null;
  x_kind: "time" | "category" | "numeric";
  breakdown?: string | null;
  series: Series[];
  data: Record<string, string | number | null>[];
  truncated: { shown: number; total: number } | null;
  partial_last?: string | null;
  /** Unusual periods (time charts without a breakdown only). */
  anomalies?: UnusualPoint[];
}

export interface DashboardChart extends AggregateResult {
  title: string;
  chart_type: ChartType;
}

export interface ForecastResult {
  date_column: string;
  metric: string | null;
  agg: string;
  grain: Grain;
  horizon: number;
  method: string;
  series_label: string;
  rows: { x: string; actual?: number; forecast?: number; band?: [number, number] }[];
  forecast: { x: string; value: number; lower: number; upper: number }[];
  backtest: { holdout: number; mape: number | null; baseline_mape: number | null } | null;
  partial_period_dropped: string | null;
  anomalies?: UnusualPoint[];
  summary: { next_total: number; previous_total: number; change_pct: number | null; aggregate_over_horizon: boolean; compare_label: string };
}

/** Forecast by segment: one forecast per value of a category, on a shared period grid. */
export interface SegmentForecast {
  date_column: string;
  metric: string | null;
  agg: string;
  grain: Grain;
  horizon: number;
  segment_by: string;
  series_label: string;
  segments: (ForecastResult & { value: string; share: number | null })[];
  skipped: { value: string; reason: string }[];
  total_segments: number;
  other_segments: number;
}

export interface DriverRow {
  value: string;
  current: number;
  previous: number;
  delta: number;
  share_of_change: number | null;
  pct_change: number | null;
}

export interface DriversResult {
  metric: string | null;
  agg: "sum" | "count";
  date_column: string;
  grain: Grain;
  series_label: string;
  current: { label: string; value: number };
  previous: { label: string; value: number };
  change: number;
  change_pct: number | null;
  skipped_partial_period: string | null;
  top_drivers: (DriverRow & { dimension: string })[];
  breakdowns: { dimension: string; rows: DriverRow[]; concentration: number }[];
  narrative: string | null;
}

export interface ChatChart {
  type: "bar" | "line" | "area" | "scatter" | "none" | "forecast";
  x?: string;
  y?: string[];
}

/** Explore settings that redraw a chat chart with the same numbers. */
export interface ExploreSettings {
  chart_type: ChartType;
  x: string;
  y: string | null;
  agg: Agg;
  breakdown: string | null;
  grain: Grain | null;
  filters: Filters | null;
}

export interface ChatResponse {
  intent: "query" | "forecast" | "chat" | "clarify";
  answer: string;
  sql: string | null;
  error?: string;
  columns: string[];
  data: Record<string, string | number | null>[];
  row_count: number;
  chart: ChatChart;
  /** Missing or null when Explore can't show the same thing (e.g. a ratio or a filter on a number). */
  explore?: ExploreSettings | null;
  followups: string[];
  forecast?: ForecastResult;
  /** The saved chat this answer is in; null if it couldn't be saved. Not set on answers read back from a saved chat. */
  chat_id?: string | null;
}

/** A saved Ask AI conversation. */
export interface ChatSummary {
  id: string;
  title: string;
  created_at: string;
  updated_at: string;
  questions: number;
}

export interface SavedChat extends ChatSummary {
  messages: { role: "user" | "assistant"; content: string; response?: ChatResponse }[];
}

/** How to redraw a pinned chart: Explore settings, the query behind a chat chart, or forecast settings. */
export type PinSpec = { title: string } & (
  | { kind: "explore"; chart_type: ChartType; x: string; y?: string | null; agg: Agg; breakdown?: string | null; grain?: Grain | null; filters?: Filters | null }
  | { kind: "sql"; sql: string; chart: { type: ChartType; x: string; y: string[] } }
  | { kind: "forecast"; date_column: string; metric: string | null; agg: string; grain?: Grain | null; horizon?: number | null; filters?: Filters | null }
);

export type Pin = PinSpec & { id: string };

/** Current data of one pin; `error` says why it can't be drawn (e.g. its column was deleted). */
export interface PinData {
  id: string;
  error: string | null;
  /** Explore pins. */
  result?: AggregateResult;
  /** Forecast pins. */
  forecast?: ForecastResult;
  /** Pins of chat queries. */
  columns?: string[];
  data?: Record<string, string | number | null>[];
  row_count?: number;
  x_kind?: "time" | "category";
}

export interface ChatTurn {
  role: "user" | "assistant";
  content: string;
  sql?: string | null;
}

export interface RegressionResult {
  target: string;
  rows: number;
  correlations: { feature: string; r: number }[];
  baseline: { r_squared: number; adj_r_squared: number; features: number };
  final: { r_squared: number; adj_r_squared: number; features: number } | null;
  effects: { feature: string; coefficient: number; p_value: number; effect_per_std: number; significant: boolean }[];
  dropped: string[];
  interpretation: string | null;
}

export interface SimulatorFeature {
  name: string;
  type: "numeric" | "categorical";
  min?: number;
  max?: number;
  median?: number;
  mean?: number;
  categories?: string[];
  mode?: string;
}

export interface TrainResult {
  task: "regression" | "classification";
  target: string;
  rows: number;
  leaderboard: { name: string; label: string; score: number; metric: string; metrics: Record<string, number> }[];
  best: string;
  importances: { feature: string; importance: number }[];
  simulator: SimulatorFeature[];
  classes: string[] | null;
  targets: string[];
  features: string[];
  excluded: string[];
  leakage_warning: { feature: string; importance: number } | null;
  interpretation: string | null;
}

export interface PredictResult {
  model: string;
  prediction: number | string;
  probabilities?: Record<string, number>;
}

export class ApiError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  let res: Response;
  const headers = new Headers(init?.headers);
  const language = getLanguage();
  if (language !== "en") headers.set("X-Answer-Language", language);
  try {
    res = await fetch(`${API_URL}${path}`, { ...init, headers });
  } catch {
    throw new ApiError(`Can't reach the analysis server at ${API_URL}. Is the backend running?`, 0);
  }
  if (!res.ok) {
    const body = await res.json().catch(() => null);
    const detail = body?.detail;
    const message = typeof detail === "string" ? detail : Array.isArray(detail) ? detail.map((d) => d.msg).join(", ") : `Request failed (${res.status})`;
    throw new ApiError(message, res.status);
  }
  return res;
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await send(path, init);
  return (await res.json().catch(() => null)) as T;
}

/** Reads a chat answer sent as Server-Sent Events. `onText` gets all the text written so far. */
async function readAnswer(res: Response, onText: (text: string) => void): Promise<ChatResponse> {
  const lost = () => new ApiError("The connection was lost before the answer was complete. If it was finished, you'll find it in Past chats.", 0);
  if (!res.body) throw lost();
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let text = "";
  while (true) {
    const { done, value } = await reader.read().catch(() => {
      throw lost();
    });
    if (done) throw lost();
    buffer += decoder.decode(value, { stream: true });
    const blocks = buffer.split("\n\n");
    buffer = blocks.pop() ?? "";
    for (const block of blocks) {
      const lines = block.split("\n");
      const event = lines.find((l) => l.startsWith("event: "))?.slice(7);
      const data = JSON.parse(lines.find((l) => l.startsWith("data: "))?.slice(6) ?? "{}");
      if (event === "done") return data as ChatResponse;
      if (event === "error") throw new ApiError(data.detail, data.status);
      if (event === "text") text += data.text;
      if (event === "reset") text = "";
    }
    onText(text);
  }
}

const json = (body: unknown): RequestInit => ({
  method: "POST",
  headers: { "Content-Type": "application/json" },
  body: JSON.stringify(body),
});

export const api = {
  health: () => request<{ status: string; ai_configured: boolean }>("/api/health"),
  listDatasets: () => request<DatasetListItem[]>("/api/datasets"),
  getDataset: (id: string) => request<Dataset>(`/api/datasets/${id}`),
  deleteDataset: (id: string) => request<{ deleted: string }>(`/api/datasets/${id}`, { method: "DELETE" }),
  sheets: (file: File) => {
    const form = new FormData();
    form.append("file", file);
    return request<{ sheets: string[] }>("/api/datasets/sheets", { method: "POST", body: form });
  },
  upload: (file: File, sheet?: string) => {
    const form = new FormData();
    form.append("file", file);
    if (sheet) form.append("sheet", sheet);
    return request<Dataset>("/api/datasets", { method: "POST", body: form });
  },
  updateColumn: (id: string, column: string, change: { role?: Role; name?: string }) =>
    request<Dataset>(`/api/datasets/${id}/columns/${encodeURIComponent(column)}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(change),
    }),
  fixes: (id: string) => request<{ fixes: CleaningFix[] }>(`/api/datasets/${id}/fixes`),
  applyFix: (id: string, fixId: string) => request<Dataset>(`/api/datasets/${id}/fixes`, json({ fix_id: fixId })),
  correlations: (id: string) => request<CorrelationResult>(`/api/datasets/${id}/correlations`),
  addMetric: (id: string, name: string, formula: string) => request<Dataset>(`/api/datasets/${id}/metrics`, json({ name, formula })),
  deleteMetric: (id: string, name: string) =>
    request<Dataset>(`/api/datasets/${id}/metrics/${encodeURIComponent(name)}`, { method: "DELETE" }),
  rows: (id: string, params: { offset?: number; limit?: number; sort?: string; desc?: boolean }) => {
    const q = new URLSearchParams();
    Object.entries(params).forEach(([k, v]) => v !== undefined && v !== "" && q.set(k, String(v)));
    return request<{ total: number; columns: string[]; rows: Record<string, string | number | null>[] }>(`/api/datasets/${id}/rows?${q}`);
  },
  filterOptions: (id: string) => request<FilterOptions>(`/api/datasets/${id}/filters`),
  filterCount: (id: string, filters: Filters) => request<{ rows: number; total: number }>(`/api/datasets/${id}/filters/count`, json(filters)),
  aggregate: (id: string, body: { x: string; y?: string | null; agg: Agg; breakdown?: string | null; grain?: Grain | null; chart_type: ChartType; limit?: number; filters?: Filters | null }) =>
    request<AggregateResult>(`/api/datasets/${id}/aggregate`, json(body)),
  dashboard: (id: string, filters?: Filters | null) =>
    request<{ source: "ai" | "rules"; charts: DashboardChart[]; rows: number }>(
      `/api/datasets/${id}/dashboard${filters ? `?filters=${encodeURIComponent(JSON.stringify(filters))}` : ""}`
    ),
  pins: (id: string, filters?: Filters | null) =>
    request<{ charts: PinData[] }>(`/api/datasets/${id}/pins${filters ? `?filters=${encodeURIComponent(JSON.stringify(filters))}` : ""}`),
  pin: (id: string, spec: PinSpec) => request<Dataset>(`/api/datasets/${id}/pins`, json(spec)),
  unpin: (id: string, pinId: string) => request<Dataset>(`/api/datasets/${id}/pins/${pinId}`, { method: "DELETE" }),
  forecast: (id: string, body: { date_column: string; metric: string | null; agg: "sum" | "mean" | "count"; grain?: Grain | null; horizon?: number | null; filters?: Filters | null }) =>
    request<ForecastResult>(`/api/datasets/${id}/forecast`, json(body)),
  forecastSegments: (id: string, body: { date_column: string; metric: string | null; agg: "sum" | "mean" | "count"; segment_by: string; limit?: number; grain?: Grain | null; horizon?: number | null; filters?: Filters | null }) =>
    request<SegmentForecast>(`/api/datasets/${id}/forecast/segments`, json(body)),
  drivers: (id: string, body: { date_column: string; metric: string | null; agg: "sum" | "count"; grain?: Grain | null; filters?: Filters | null }) =>
    request<DriversResult>(`/api/datasets/${id}/drivers`, json(body)),
  /**
   * Continues the saved chat `chatId`; without one, `history` gives the context and a new chat is saved.
   * `onText` gets the answer so far while it is written.
   */
  chat: async (id: string, question: string, history: ChatTurn[], chatId: string | null, onText: (text: string) => void) =>
    readAnswer(await send(`/api/datasets/${id}/chat/stream`, json({ question, history, chat_id: chatId })), onText),
  chats: (id: string) => request<{ chats: ChatSummary[] }>(`/api/datasets/${id}/chats`),
  getChat: (id: string, chatId: string) => request<SavedChat>(`/api/datasets/${id}/chats/${chatId}`),
  deleteChat: (id: string, chatId: string) => request<{ deleted: string }>(`/api/datasets/${id}/chats/${chatId}`, { method: "DELETE" }),
  regression: (id: string, target?: string | null) => request<RegressionResult>(`/api/datasets/${id}/regression`, json({ target: target || null })),
  train: (id: string, target?: string | null, exclude: string[] = []) =>
    request<TrainResult>(`/api/datasets/${id}/ml/train`, json({ target: target || null, exclude })),
  predict: (id: string, inputs: Record<string, string | number>, model_name?: string) =>
    request<PredictResult>(`/api/datasets/${id}/ml/predict`, json({ inputs, model_name })),
};
