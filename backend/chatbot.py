# backend/chatbot.py
# "Ask your data": multi-turn chat that plans with an LLM, runs read-only SQL in a sandbox,
# routes forecast questions to the real forecasting engine, and answers only from results.
import json
import queue
import re
import threading
import traceback
from collections.abc import Callable, Iterator
from datetime import datetime, timezone
from typing import Literal

import duckdb
import pandas as pd
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from pydantic import BaseModel, Field

import analytics
import chats
import config
import llm
import store
from data_utils import is_numeric, json_safe, records
from explore_link import explore_settings
from language import Lang, instruction, say
from profiling import suggest_questions

router = APIRouter()

TABLE = "data"
MAX_ROWS_RETURNED = 500

# Receives (event, data) while an answer is written: "text" adds to the answer, "reset" withdraws it to start over
Emit = Callable[[str, dict], None]


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    content: str
    sql: str | None = None


class ChatRequest(BaseModel):
    question: str = Field(min_length=1, max_length=2000)
    # The saved chat this question continues; without it a new chat is started
    chat_id: str | None = None
    # Earlier turns, for callers that keep the conversation themselves. Ignored with chat_id, where the saved turns are used.
    history: list[ChatTurn] = []


# ---------------------------------------------------------------- safety
def mask_pii(text: str) -> str:
    text = re.sub(r'[\w\.-]+@[\w\.-]+\.\w+', '[REDACTED_EMAIL]', text)
    text = re.sub(r'\b(?:\d[ -]*?){13,16}\b', '[REDACTED_CARD]', text)
    text = re.sub(r'(?<!\d)(?:\+?\d{1,3}[-.\s]?)?\(?\d{3}\)?[-.\s]\d{3}[-.\s]\d{4}(?!\d)', '[REDACTED_PHONE]', text)
    return text


_BLOCKED_KEYWORDS = [
    'DROP', 'DELETE', 'INSERT', 'UPDATE', 'ALTER', 'TRUNCATE', 'GRANT', 'CREATE',
    'COPY', 'EXPORT', 'IMPORT', 'ATTACH', 'DETACH', 'INSTALL', 'LOAD', 'PRAGMA', 'SET', 'RESET',
    'CALL', 'CHECKPOINT', 'VACUUM',
]


def verify_sql_safety(query: str) -> str:
    """Allow only a single read-only SELECT / WITH statement."""
    stripped = query.strip().rstrip(';').strip()
    if ';' in stripped:
        raise ValueError("Only one SQL statement is allowed.")
    if not re.match(r'^(SELECT|WITH)\b', stripped, re.IGNORECASE):
        raise ValueError("Only SELECT queries are allowed.")
    upper = stripped.upper()
    for keyword in _BLOCKED_KEYWORDS:
        if re.search(rf'\b{keyword}\b', upper):
            raise ValueError(f"Blocked SQL operation: {keyword}")
    return stripped


def run_readonly_sql(df: pd.DataFrame, query: str) -> pd.DataFrame:
    """Run SQL against one dataset in a sandbox with no file, network or extension access."""
    safe_query = verify_sql_safety(query)
    con = duckdb.connect(config={"enable_external_access": False})
    try:
        con.register(TABLE, df)
        con.execute("SET lock_configuration = true")
        return con.execute(safe_query).df()
    finally:
        con.close()


def clean_sql(text: str) -> str:
    return (text or "").strip().replace("```sql", "").replace("```", "").strip()


# ---------------------------------------------------------------- prompts
def schema_text(ds: store.Dataset) -> str:
    lines = []
    for c in ds.profile.get("columns", []):
        name, role = c["name"], c["role"]
        dtype = str(ds.df[name].dtype)
        extra = ""
        stats = c.get("stats", {})
        if role == "date":
            extra = f"dates from {stats.get('min')} to {stats.get('max')}"
        elif role in ("metric", "id") and stats.get("min") is not None:
            extra = f"range {stats['min']:.4g} to {stats['max']:.4g}"
        elif role in ("dimension", "text"):
            tops = ", ".join(repr(t["value"]) for t in stats.get("top", [])[:8])
            extra = f"{c['unique']} distinct, e.g. {tops}"
        if c.get("formula"):
            extra += f"; custom metric = {c['formula']} per row"
            if "/" in c["formula"]:
                extra += " (a ratio: for groups or totals compute it from summed parts, not SUM of this column)"
        lines.append(f"- {name} ({dtype}, {role}) {extra}")
    return "\n".join(lines)


def planner_system_prompt(ds: store.Dataset, lang: str = "en") -> str:
    roles = ds.profile.get("roles", {})
    now_utc = datetime.now(timezone.utc)
    now_local = datetime.now().astimezone()
    return f"""You are a senior data analyst. You answer questions about ONE DuckDB table named "{TABLE}" ({len(ds.df)} rows).
Right now it is {now_utc:%Y-%m-%d %H:%M} UTC ({now_local:%Y-%m-%d %H:%M} server local time, UTC{now_local:%z}).
For date or time questions, work out the answer from this and write it as plain text; you cannot run code.

Columns:
{schema_text(ds)}

Decide what the user needs and reply with a JSON object:
{{
  "intent": "query" | "forecast" | "chat" | "clarify",
  "sql": "<DuckDB SELECT query when intent is query, else empty>",
  "forecast": {{"metric": "<numeric column or null>", "agg": "sum" | "mean" | "count", "date_column": "<date column>", "grain": "day" | "week" | "month" | "quarter" | "year" | null, "horizon": <int or null>}},
  "reply": "<short answer when intent is chat, or ONE short clarifying question when intent is clarify, else empty>",
  "suggestions": ["<when intent is clarify: 3 concrete questions about this data the user may have meant, else empty>"]
}}

Rules:
- intent "forecast" for any question about the future (forecast, predict, next month, projection). Date columns: {roles.get('dates') or 'none'}.
- intent "clarify" when the message is too vague to answer (e.g. one unclear word, a typo, "data", "numbers") and the
  previous turns don't make it clear. Ask one short question and suggest 3 concrete questions using real column names.
- intent "chat" only for greetings or questions unrelated to this data. Keep "reply" short, plain text.
- Every JSON value must be a literal: never code, expressions or string concatenation.
- Otherwise intent "query" with ONE read-only SELECT (or WITH) statement on "{TABLE}".
- Use exact column names from the list. Quote names with double quotes if needed.
- Date columns are TIMESTAMP: use date_trunc('month', col), strftime(col, '%Y-%m') etc. Order time series chronologically.
- Text comparisons on category values should be case-insensitive (ILIKE or lower()).
- Always alias aggregates with readable snake_case names (e.g. total_sales).
- Limit row-level listings to 100 rows. Never invent columns.
- Follow-up questions refer to the previous turns (e.g. "now only for East").{instruction(lang, '"reply" and "suggestions" (nothing else in the JSON)')}"""


NARRATOR_PROMPT = """You are a concise business analyst. The user asked: "{question}"

The SQL query below was run and returned {row_count} rows.
SQL: {sql}
Result columns: {columns}
Computed facts (exact; use these for any max / min / total you mention): {facts}
First rows: {sample}

Reply with a JSON object:
{{
  "answer": "<2-4 sentences answering the question. Use ONLY numbers that appear in the result, rounded for reading (e.g. 4,907,524 or 4.91M; at most 2 decimals); say so if the result is empty>",
  "chart": {{"type": "bar" | "line" | "area" | "scatter" | "none", "x": "<result column>", "y": ["<numeric result column>", ...]}},
  "followups": ["<3 short natural follow-up questions>"]
}}
Chart rules: line/area for values over time, bar for comparing categories, scatter for two numeric columns, none for a single value or a plain listing."""


# ---------------------------------------------------------------- helpers
def _history_messages(history: list[ChatTurn]) -> list:
    msgs = []
    for turn in history[-6:]:
        content = turn.content[:1500]
        if turn.role == "assistant" and turn.sql:
            content += f"\n[SQL used: {turn.sql}]"
        msgs.append({"role": turn.role, "content": content})
    return msgs


def looks_like_time(series: pd.Series) -> bool:
    if pd.api.types.is_datetime64_any_dtype(series):
        return True
    sample = series.dropna().astype(str).head(20)
    return len(sample) > 0 and bool(sample.str.match(r"^\d{4}(-\d{2})?(-\d{2})?|^\d{4}-?Q\d").mean() > 0.8)


def auto_chart(result: pd.DataFrame) -> dict:
    if len(result) < 2 or len(result.columns) < 2:
        return {"type": "none"}
    numeric = [c for c in result.columns if is_numeric(result[c])]
    labels = [c for c in result.columns if c not in numeric]
    if labels and numeric:
        x = labels[0]
        kind = "line" if looks_like_time(result[x]) else ("bar" if len(result) <= 40 else "none")
        return {"type": kind, "x": x, "y": numeric[:4]} if kind != "none" else {"type": "none"}
    if len(numeric) >= 2:
        return {"type": "scatter", "x": numeric[0], "y": [numeric[1]]}
    return {"type": "none"}


def validate_chart(chart: dict, result: pd.DataFrame) -> dict:
    kind = chart.get("type") if isinstance(chart, dict) else None
    if kind == "none":
        return {"type": "none"}
    if kind not in ("bar", "line", "area", "scatter"):
        return auto_chart(result)
    x = chart.get("x")
    y = chart.get("y") or []
    y = [y] if isinstance(y, str) else y
    y = [c for c in y if c in result.columns and c != x and is_numeric(result[c])][:4]
    if x not in result.columns or not y or len(result) < 2:
        return auto_chart(result)
    return {"type": kind, "x": x, "y": y}


def result_facts(result: pd.DataFrame) -> dict:
    """Exact extremes and totals so the narrator never has to eyeball the rows."""
    labels = [c for c in result.columns if not is_numeric(result[c])]
    label_col = labels[0] if labels else None
    facts = {}
    for col in [c for c in result.columns if is_numeric(result[c])][:4]:
        s = result[col].dropna()
        if s.empty:
            continue
        def at(idx):
            return str(result.loc[idx, label_col]) if label_col else f"row {idx + 1}"
        facts[col] = {
            "max": float(s.max()), "max_at": at(s.idxmax()),
            "min": float(s.min()), "min_at": at(s.idxmin()),
            "total": float(s.sum()), "first": float(s.iloc[0]), "last": float(s.iloc[-1]),
        }
    return json_safe(facts)


def _forecast_answer(question: str, fc: dict, emit: Emit | None = None, lang: str = "en") -> str:
    s = fc["summary"]
    first, last = fc["forecast"][0], fc["forecast"][-1]
    facts = (f"Forecast of {fc['series_label']} per {fc['grain']} for {fc['horizon']} periods using {fc['method']}. "
             f"First period {first['x']}: {first['value']:,.2f} (80% range {first['lower']:,.2f} to {first['upper']:,.2f}). "
             f"Last period {last['x']}: {last['value']:,.2f}.")
    if s["aggregate_over_horizon"] and s["change_pct"] is not None:
        facts += f" Total over the horizon {s['next_total']:,.2f}, {s['change_pct']:+.1f}% vs the previous {fc['horizon']} periods."
    if fc.get("backtest") and fc["backtest"].get("mape") is not None:
        facts += f" Backtest error (MAPE) {fc['backtest']['mape']:.1f}%."
    text = llm.ask(
        f'The user asked: "{question}". Explain this forecast in 2-3 plain sentences for a business user, '
        f"using only these facts: {facts}",
        fallback=None,
        on_text=(lambda text: emit("text", {"text": text})) if emit else None,
        lang=lang,
    )
    return text or facts


def _friendly_error(raw: str) -> str:
    """Short, user-facing message instead of the provider's raw error payload."""
    text = raw.lower()
    if "api_key" in text or "groq_api_key" in text or "401" in text or "invalid api key" in text:
        return "The AI key is missing or invalid. Check GROQ_API_KEY in backend/.env."
    if "429" in text or "rate limit" in text:
        return "The AI service is busy (rate limit reached). Please wait a moment and try again."
    if "model_not_found" in text or "does not exist" in text:
        return "The configured AI model isn't available. Set SQL_MODEL / FAST_MODEL in backend/.env."
    return "The AI service couldn't answer right now. Please try again."


_GREETINGS = {"hi", "hey", "hello", "yo", "hii", "hiya", "thanks", "thx", "ok", "okay", "bye", "help"}


def is_vague(question: str, ds: store.Dataset, has_history: bool) -> bool:
    """Cheap pre-check for input that can't be a data question (e.g. "ist", "??", "x").

    Only for the first message: in a conversation a short reply like "why" or "East" can be a real follow-up.
    """
    if has_history:
        return False
    text = question.strip().lower()
    words = re.findall(r"[^\W_]+", text)
    if not words:
        return True  # only punctuation / symbols
    if len(words) > 1 or len(words[0]) > 3 or words[0] in _GREETINGS or words[0].isdigit():
        return False
    word = words[0]
    known = {str(c).lower() for c in ds.df.columns}
    for c in ds.profile.get("columns", []):
        known.update(str(t["value"]).lower() for t in c.get("stats", {}).get("top", []))
    return word not in known


def _suggested(ds: store.Dataset, lang: str) -> list:
    if lang == "en":
        return ds.profile.get("suggested_questions", [])
    roles = ds.profile.get("roles", {})
    return suggest_questions(roles.get("default_metric"), roles.get("dimensions", []), roles.get("dates", []), lang)


def _clarify(ds: store.Dataset, question: str, reply: str | None = None, suggestions=None, lang: str = "en") -> dict:
    picked = [s.strip() for s in (suggestions or []) if isinstance(s, str) and s.strip()]
    for s in _suggested(ds, lang):
        if len(picked) >= 3:
            break
        if s not in picked:
            picked.append(s)
    text = (reply or "").strip() if isinstance(reply, str) else ""
    text = text or say(lang, "clarify", question=question.strip()[:60])
    return _empty("clarify", text, followups=picked[:3])


def _empty(intent: str, answer: str, **extra) -> dict:
    return {"intent": intent, "answer": answer, "sql": None, "columns": [], "data": [], "row_count": 0,
            "chart": {"type": "none"}, "followups": [], **extra}


# ---------------------------------------------------------------- endpoints
def _prepare(dataset_id: str, req: ChatRequest) -> tuple[store.Dataset, str, list[ChatTurn]]:
    ds = store.get(dataset_id)
    question = mask_pii(req.question)
    history = req.history
    if req.chat_id:
        saved = chats.load(dataset_id, req.chat_id)["messages"]
        history = [ChatTurn(role=m["role"], content=m["content"], sql=m.get("response", {}).get("sql")) for m in saved[-6:]]
    return ds, question, history


def _answer_and_save(ds: store.Dataset, chat_id: str | None, question: str, history: list[ChatTurn], emit: Emit | None = None,
                     lang: str = "en") -> dict:
    response = answer(ds, question, history, emit, lang)
    return {**response, "chat_id": chats.append(ds.id, chat_id, question, response)}


@router.post("/api/datasets/{dataset_id}/chat")
def chat(dataset_id: str, req: ChatRequest, lang: Lang):
    ds, question, history = _prepare(dataset_id, req)
    return _answer_and_save(ds, req.chat_id, question, history, lang=lang)


@router.post("/api/datasets/{dataset_id}/chat/stream")
def chat_stream(dataset_id: str, req: ChatRequest, lang: Lang):
    """The same answer as Server-Sent Events: "text" / "reset" while it is written, then "done" (the full response) or "error"."""
    ds, question, history = _prepare(dataset_id, req)  # an unknown dataset or chat is still a plain 404
    events: queue.Queue[tuple[str, dict]] = queue.Queue()

    def work():
        try:
            events.put(("done", _answer_and_save(ds, req.chat_id, question, history, lambda event, data: events.put((event, data)), lang)))
        except HTTPException as e:
            events.put(("error", {"detail": e.detail, "status": e.status_code}))
        except Exception:
            traceback.print_exc()
            events.put(("error", {"detail": "Something went wrong while answering. Please try again.", "status": 500}))

    def send() -> Iterator[str]:
        event = ""
        while event not in ("done", "error"):
            event, data = events.get()
            yield f"event: {event}\ndata: {json.dumps(json_safe(data))}\n\n"

    # In its own thread, so the answer is finished and saved even if the page is closed meanwhile
    threading.Thread(target=work, daemon=True).start()
    return StreamingResponse(send(), media_type="text/event-stream", headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


def answer(ds: store.Dataset, question: str, history: list[ChatTurn], emit: Emit | None = None, lang: str = "en") -> dict:
    if is_vague(question, ds, bool(history)):
        return _clarify(ds, question, lang=lang)
    messages = [{"role": "system", "content": planner_system_prompt(ds, lang)}, *_history_messages(history),
                {"role": "user", "content": question}]
    try:
        plan = llm.complete_json(messages, model=config.SQL_MODEL, temperature=0)
    except llm.BadModelOutput:
        return _empty("chat", say(lang, "not_understood"))
    except llm.LLMUnavailable as e:
        print(f"LLM error: {e}")
        raise HTTPException(status_code=503, detail=_friendly_error(str(e)))

    intent = plan.get("intent", "query")

    if intent == "clarify":
        return _clarify(ds, question, plan.get("reply"), plan.get("suggestions"), lang)

    if intent == "chat":
        return _empty("chat", plan.get("reply") or say(lang, "ask_me"),
                      followups=_suggested(ds, lang)[:3])

    if intent == "forecast":
        spec = plan.get("forecast") or {}
        dates = ds.date_columns
        date_col = spec.get("date_column") if spec.get("date_column") in dates else (dates[0] if dates else None)
        if not date_col:
            return _empty("forecast", say(lang, "no_dates"))
        metric = spec.get("metric") if spec.get("metric") in ds.df.columns else ds.profile.get("roles", {}).get("default_metric")
        agg = spec.get("agg") if spec.get("agg") in ("sum", "mean", "count") else "sum"
        try:
            fc = analytics.forecast(ds.df, ds.date_columns, date_col, metric, agg, spec.get("horizon"), spec.get("grain"))
        except HTTPException as e:
            return _empty("forecast", say(lang, "no_forecast", reason=e.detail))
        metric_name = (fc["metric"] or "").replace("_", " ")
        label = say(lang, "total", metric=metric_name) if metric_name and agg == "sum" else fc["series_label"]
        return json_safe({
            **_empty("forecast", _forecast_answer(question, fc, emit, lang)),
            "forecast": fc,
            "row_count": len(fc["rows"]),
            "chart": {"type": "forecast"},
            "followups": [say(lang, "ask_why", label=label.lower(), grain=fc["grain"]),
                          say(lang, "ask_series", label=label.lower(), grain=fc["grain"])],
        })

    # intent == "query": run SQL, give the model one chance to fix its own error
    sql = clean_sql(plan.get("sql", ""))
    result, error = None, None
    for attempt in range(2):
        try:
            result = run_readonly_sql(ds.df, sql)
            break
        except Exception as e:
            error = str(e)
            print(f"SQL error (attempt {attempt + 1}): {error}")
            if attempt == 0:
                messages += [{"role": "assistant", "content": f'{{"intent": "query", "sql": {sql!r}}}'},
                             {"role": "user", "content": f"That SQL failed: {error}\nReturn the same JSON with a corrected query."}]
                try:
                    sql = clean_sql(llm.complete_json(messages, model=config.SQL_MODEL, temperature=0).get("sql", ""))
                except llm.LLMUnavailable:
                    break
    if result is None:
        return {**_empty("query", say(lang, "no_query")),
                "sql": sql, "error": error}

    rows = records(result.head(MAX_ROWS_RETURNED))
    prompt = [{"role": "user", "content": NARRATOR_PROMPT.format(
        question=question, row_count=len(result), sql=sql, columns=list(result.columns),
        facts=result_facts(result.reset_index(drop=True)), sample=rows[:30]) + instruction(lang, '"answer" and "followups" (nothing else in the JSON)')}]
    try:
        if emit:
            narration = llm.stream_json(prompt, "answer", lambda text: emit("text", {"text": text}), lambda: emit("reset", {}),
                                        model=config.FAST_MODEL, temperature=0.2)
        else:
            narration = llm.complete_json(prompt, model=config.FAST_MODEL, temperature=0.2)
    except llm.LLMUnavailable:
        narration = {}

    chart = validate_chart(narration.get("chart") or {}, result)
    followups = [f for f in narration.get("followups", []) if isinstance(f, str)][:3]
    return json_safe({
        "intent": "query",
        "answer": narration.get("answer") or say(lang, "row_count", n=len(result)),
        "sql": sql,
        "columns": list(result.columns),
        "data": rows,
        "row_count": int(len(result)),
        "chart": chart,
        "explore": explore_settings(ds, sql, result, chart),
        "followups": followups,
    })
