# backend/main.py
# Asyst API: per-dataset upload, profiling, charts, AI dashboard, forecasting,
# change analysis, chat and modelling.
import hashlib
import json
import os
import re
import sys
import threading
from collections import defaultdict

sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from typing import Annotated, Literal

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

import analytics
import chats
import cleaning
import config
import llm
import metrics as custom_metrics
import pins as pinned
import store
from chatbot import router as chatbot_router
from data_utils import json_safe, records
from language import Lang, quality_note
from profiling import build_profile, change_column, clean, excel_sheets, read_upload, suggest_questions
from studio import router as studio_router

app = FastAPI(title="Asyst API", version="2.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=config.CORS_ORIGINS,
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(chatbot_router)
app.include_router(chats.router)
app.include_router(studio_router)

ChartType = Literal["bar", "line", "area", "scatter"]
Agg = Literal["sum", "mean", "median", "count", "min", "max"]
Grain = Literal["day", "week", "month", "quarter", "year"]


@app.get("/api/health")
def health():
    return {"status": "ok", "ai_configured": bool(config.GROQ_API_KEY)}


# ---------------------------------------------------------------- datasets
def dataset_payload(ds: store.Dataset, lang: str = "en") -> dict:
    profile, insight = localized(ds, lang)
    return json_safe({**ds.summary(), "profile": profile, "insight": insight})


# One translation per dataset and language at a time, so a page that loads twice doesn't ask the AI twice
_text_locks: defaultdict[tuple, threading.Lock] = defaultdict(threading.Lock)


def localized(ds: store.Dataset, lang: str) -> tuple[dict, str | None]:
    """The profile and AI summary with their texts in the chosen language.

    The stored ones are in English. Other languages are made the first time they are needed and saved with the dataset;
    `made_from` tells when the English texts have changed since. Without the AI the summary stays in English for now.
    """
    if lang == "en":
        return ds.profile, ds.insight
    roles, rows = ds.profile.get("roles", {}), len(ds.df)
    columns = {c["name"]: c for c in ds.profile.get("columns", [])}
    notes = []
    for a in ds.profile.get("anomalies", []):
        c = columns[a["column"]]
        n = c["stats"].get("outliers", 0) if a["kind"] == "outliers" else c["null_count"]
        notes.append({**a, "message": quality_note(lang, a["kind"], a["column"], n, rows)})
    profile = {**ds.profile, "anomalies": notes,
               "suggested_questions": suggest_questions(roles.get("default_metric"), roles.get("dimensions", []), roles.get("dates", []), lang)}

    english = json.dumps(json_safe([ds.insight, ds.profile.get("insights", [])]), sort_keys=True)
    made_from = hashlib.sha256(english.encode()).hexdigest()
    with _text_locks[ds.id, lang]:
        texts = ds.texts.get(lang, {})
        if texts.get("made_from") != made_from:
            texts = {"made_from": made_from, "insights": analytics.auto_insights(ds.df, profile, lang), "insight": None}
        profile["insights"] = texts["insights"]
        if texts["insight"] is None:
            texts = {**texts, "insight": summarize(ds.name, profile, lang)}
            store.get(ds.id)  # 404 if it was deleted meanwhile, so saving doesn't bring it back
            ds.texts = {**ds.texts, lang: texts}
            store.save(ds, rows=False)
    return profile, texts["insight"] or ds.insight


def summarize(name: str, profile: dict, lang: str = "en") -> str | None:
    facts = {
        "file": name,
        "kpis": profile["kpis"],
        "health_score": profile["health_score"],
        "roles": profile["roles"],
        "insights": [f"{c['title']}: {c['body']}" for c in profile.get("insights", [])],
        "anomalies": [a["message"] for a in profile.get("anomalies", [])[:3]],
    }
    return llm.ask(
        "You are a senior BI analyst. Write a 3-sentence executive summary of this dataset for a business user: "
        "what it contains, the most important finding, and one recommended next analysis. "
        f"Use only these computed facts, do not invent numbers: {facts}",
        fallback=None, lang=lang,
    )


async def _read_file(file: UploadFile) -> tuple[str, bytes]:
    filename = file.filename or "data.csv"
    if not filename.lower().endswith((".csv", ".xlsx")):
        raise HTTPException(status_code=400, detail="Only CSV or Excel (.xlsx) files are allowed.")
    contents = await file.read()
    if len(contents) > config.MAX_UPLOAD_MB * 1024 * 1024:
        raise HTTPException(status_code=413, detail=f"File is larger than {config.MAX_UPLOAD_MB} MB.")
    return filename, contents


@app.post("/api/datasets/sheets")
async def list_sheets(file: UploadFile = File(...)):
    """Sheet names of an Excel file, so the user can pick one before uploading. CSV files have none."""
    filename, contents = await _read_file(file)
    return {"sheets": excel_sheets(contents) if filename.lower().endswith(".xlsx") else []}


@app.post("/api/datasets")
async def upload_dataset(lang: Lang, file: UploadFile = File(...), sheet: str | None = Form(None)):
    filename, contents = await _read_file(file)
    raw, source = read_upload(filename, contents, sheet=sheet or None)
    df, date_columns, duplicates, raw_nulls = clean(raw)
    profile = build_profile(df, date_columns, duplicates, raw_nulls)
    profile["source"] = source
    profile["insights"] = analytics.auto_insights(df, profile)
    name = f"{filename} ({source['sheet']})" if len(source.get("sheets", [])) > 1 else filename
    insight = summarize(name, profile)
    ds = store.create(name, df, date_columns, profile, insight)
    return dataset_payload(ds, lang)


@app.get("/api/datasets")
def list_datasets():
    return store.list_all()


@app.get("/api/datasets/{dataset_id}")
def get_dataset(dataset_id: str, lang: Lang):
    return dataset_payload(store.get(dataset_id), lang)


@app.delete("/api/datasets/{dataset_id}")
def delete_dataset(dataset_id: str):
    store.delete(dataset_id)
    chats.delete_all(dataset_id)
    return {"deleted": dataset_id}


ColumnRole = Literal["date", "id", "metric", "dimension", "text"]


def refresh(ds: store.Dataset, df, date_columns: list, overrides: dict) -> dict:
    """Profile + insight cards for changed data, keeping how the file was read and the custom metric formulas."""
    raw_nulls = {c: int(df[c].isna().sum()) for c in df.columns}
    calculated = {m["name"]: m["formula"] for m in ds.metrics}
    profile = build_profile(df, date_columns, ds.profile.get("duplicates_removed", 0), raw_nulls, overrides, calculated)
    if "source" in ds.profile:
        profile["source"] = ds.profile["source"]
    profile["insights"] = analytics.auto_insights(df, profile)
    return profile


def without_calculated(ds: store.Dataset):
    """The rows as uploaded (no custom metric columns): cleaning works on these, metrics are computed after."""
    return ds.df.drop(columns=[m["name"] for m in ds.metrics if m["name"] in ds.df.columns])


class ColumnChange(BaseModel):
    role: ColumnRole | None = None
    name: str | None = None


@app.patch("/api/datasets/{dataset_id}/columns/{column}")
def update_column(dataset_id: str, column: str, req: ColumnChange, lang: Lang):
    """Change a column's type and/or rename it; profile, insights and summary are rebuilt."""
    ds = store.get(dataset_id)
    if req.role is None and not (req.name and req.name.strip()):
        raise HTTPException(status_code=400, detail="Send a new type (role) or a new name.")
    if req.role not in (None, "metric"):
        if any(m["name"] == column for m in ds.metrics):
            raise HTTPException(status_code=400, detail=f"'{column}' is a custom metric, so it stays a number. Delete it instead if you don't need it.")
        users = custom_metrics.users_of(ds.metrics, column)
        if users:
            raise HTTPException(status_code=400, detail=f"'{column}' is used by the custom metric {', '.join(repr(u) for u in users)}. Delete that metric first.")
    df, dates, overrides, name = change_column(ds.df, ds.date_columns, ds.role_overrides, column, req.role, req.name)
    if name != column:
        ds.metrics = custom_metrics.rename(ds.metrics, column, name)
        ds.pins = pinned.rename(ds.pins, column, name)
    df = custom_metrics.recompute(df, ds.metrics)  # e.g. text that became numbers
    profile = refresh(ds, df, dates, overrides)
    ds.df, ds.date_columns, ds.role_overrides, ds.profile = df, dates, overrides, profile
    ds.insight = summarize(ds.name, profile)
    ds.ml = {}  # trained models used the old columns
    store.save(ds)
    return dataset_payload(ds, lang)


# ---------------------------------------------------------------- cleaning suggestions (Data page)
@app.get("/api/datasets/{dataset_id}/fixes")
def list_fixes(dataset_id: str):
    """Suggested cleaning fixes. Nothing changes until one is applied."""
    ds = store.get(dataset_id)
    return json_safe({"fixes": cleaning.suggest(without_calculated(ds), ds.date_columns, ds.role_overrides)})


class FixRequest(BaseModel):
    fix_id: str


@app.post("/api/datasets/{dataset_id}/fixes")
def apply_fix(dataset_id: str, req: FixRequest, lang: Lang):
    """Apply one fix as a NEW dataset version; the dataset it was made from stays unchanged."""
    ds = store.get(dataset_id)
    df, fix = cleaning.apply(without_calculated(ds), ds.date_columns, ds.role_overrides, req.fix_id)
    df = custom_metrics.recompute(df, ds.metrics)
    profile = refresh(ds, df, ds.date_columns, ds.role_overrides)
    version = ds.version + 1
    base_name = re.sub(r" \(v\d+\)$", "", ds.name)
    name = f"{base_name} (v{version})"
    new = store.create(name, df, ds.date_columns, profile, summarize(name, profile),
                       role_overrides=dict(ds.role_overrides), parent_id=ds.id, version=version,
                       metrics=[dict(m) for m in ds.metrics], pins=[dict(p) for p in ds.pins],
                       fixes=[*ds.fixes, {"id": fix["id"], "title": fix["title"], "affected_rows": fix["affected_rows"]}])
    return dataset_payload(new, lang)


# ---------------------------------------------------------------- custom metrics (Data page)
class MetricRequest(BaseModel):
    name: str
    formula: str


@app.post("/api/datasets/{dataset_id}/metrics")
def add_metric(dataset_id: str, req: MetricRequest, lang: Lang):
    """Define a metric like margin = profit / sales once; it becomes a number column everywhere."""
    ds = store.get(dataset_id)
    df, metric = custom_metrics.add(ds.df, ds.metrics, req.name, req.formula)
    ds.metrics = [*ds.metrics, metric]
    overrides = {**ds.role_overrides, metric["name"]: "metric"}
    ds.profile = refresh(ds, df, ds.date_columns, overrides)
    ds.df, ds.role_overrides, ds.ml = df, overrides, {}
    store.save(ds)
    return dataset_payload(ds, lang)


@app.delete("/api/datasets/{dataset_id}/metrics/{name}")
def delete_metric(dataset_id: str, name: str, lang: Lang):
    ds = store.get(dataset_id)
    if not any(m["name"] == name for m in ds.metrics):
        raise HTTPException(status_code=404, detail=f"There is no custom metric called '{name}'.")
    users = custom_metrics.users_of(ds.metrics, name)
    if users:
        raise HTTPException(status_code=400, detail=f"'{name}' is used by the custom metric {', '.join(repr(u) for u in users)}. Delete that one first.")
    ds.metrics = [m for m in ds.metrics if m["name"] != name]
    overrides = {k: v for k, v in ds.role_overrides.items() if k != name}
    df = ds.df.drop(columns=[name])
    ds.profile = refresh(ds, df, ds.date_columns, overrides)
    ds.df, ds.role_overrides, ds.ml = df, overrides, {}
    store.save(ds)
    return dataset_payload(ds, lang)


@app.get("/api/datasets/{dataset_id}/correlations")
def get_correlations(dataset_id: str):
    """Correlation matrix of the number columns and the strongest pairs in plain words (Data page)."""
    ds = store.get(dataset_id)
    return json_safe(analytics.correlations(ds.df, ds.profile.get("roles", {}).get("metrics", []), ds.metrics))


@app.get("/api/datasets/{dataset_id}/rows")
def get_rows(dataset_id: str, offset: int = 0, limit: int = 100, sort: str | None = None, desc: bool = False):
    ds = store.get(dataset_id)
    df = ds.df
    if sort and sort in df.columns:
        df = df.sort_values(sort, ascending=not desc, na_position="last")
    limit = max(1, min(limit, 1000))
    offset = max(0, offset)
    return {"total": int(len(df)), "columns": list(df.columns), "rows": records(df.iloc[offset:offset + limit])}


# ---------------------------------------------------------------- global filters
class Filters(BaseModel):
    """Shared by Overview, Explore, Why it changed and Forecast: a date range and category values."""
    date_column: str | None = None
    start: str | None = None  # YYYY-MM-DD, inclusive
    end: str | None = None    # YYYY-MM-DD, inclusive
    categories: dict[str, list[str]] = {}


def parse_filters(text: str | None) -> Filters | None:
    """Filters sent as a JSON query parameter."""
    try:
        return Filters.model_validate_json(text) if text else None
    except ValueError:
        raise HTTPException(status_code=400, detail="The filters parameter is not valid JSON.")


def filtered(ds: store.Dataset, filters: Filters | None):
    return analytics.apply_filters(ds.df, ds.date_columns, filters.model_dump() if filters else None)


def data_end(ds: store.Dataset, filters: Filters | None, date_col: str | None):
    if not date_col or date_col not in ds.date_columns:
        return None
    return analytics.data_end(ds.df, date_col, filters.model_dump() if filters else None)


@app.get("/api/datasets/{dataset_id}/filters")
def filter_options(dataset_id: str):
    ds = store.get(dataset_id)
    return analytics.filter_options(ds.df, ds.date_columns, ds.profile.get("roles", {}).get("dimensions", []))


@app.post("/api/datasets/{dataset_id}/filters/count")
def filter_count(dataset_id: str, filters: Filters):
    ds = store.get(dataset_id)
    return {"rows": int(len(filtered(ds, filters))), "total": int(len(ds.df))}


# ---------------------------------------------------------------- charts
class AggregateRequest(BaseModel):
    x: str
    y: str | None = None
    agg: Agg = "sum"
    breakdown: str | None = None
    grain: Grain | None = None
    chart_type: ChartType = "bar"
    limit: int = 20
    filters: Filters | None = None


@app.post("/api/datasets/{dataset_id}/aggregate")
def aggregate(dataset_id: str, req: AggregateRequest):
    ds = store.get(dataset_id)
    return json_safe(analytics.aggregate(filtered(ds, req.filters), ds.date_columns, req.x, req.y, req.agg, req.breakdown or None,
                                         req.grain, req.chart_type, max(3, min(req.limit, 50)),
                                         last_date=data_end(ds, req.filters, req.x)))


def _heuristic_charts(roles: dict, metrics: list) -> list:
    metric, dims, dates = roles.get("default_metric"), roles.get("dimensions", []), roles.get("dates", [])
    pretty = lambda c: c.replace("_", " ")
    charts = []
    if metric:
        if dates:
            charts.append({"title": f"{pretty(metric).capitalize()} over time", "chart_type": "line", "x": dates[0], "y": metric, "agg": "sum"})
        if dims:
            charts.append({"title": f"{pretty(metric).capitalize()} by {pretty(dims[0])}", "chart_type": "bar", "x": dims[0], "y": metric, "agg": "sum"})
        if dates and dims:
            charts.append({"title": f"{pretty(metric).capitalize()} by {pretty(dims[0])} over time", "chart_type": "line", "x": dates[0], "y": metric, "agg": "sum", "breakdown": dims[0]})
        if len(dims) > 1:
            charts.append({"title": f"Average {pretty(metric)} by {pretty(dims[1])}", "chart_type": "bar", "x": dims[1], "y": metric, "agg": "mean"})
        others = [m for m in metrics if m != metric]
        if others:
            charts.append({"title": f"{pretty(others[0]).capitalize()} vs {pretty(metric)}", "chart_type": "scatter", "x": others[0], "y": metric, "agg": "sum"})
    for d in dims[:2]:
        charts.append({"title": f"Rows by {pretty(d)}", "chart_type": "bar", "x": d, "y": None, "agg": "count"})
    return charts


def _valid_chart(spec: dict, roles: dict, metrics: list, columns: dict) -> bool:
    t, x, y, agg, b = spec.get("chart_type"), spec.get("x"), spec.get("y"), spec.get("agg"), spec.get("breakdown")
    dims, dates = roles.get("dimensions", []), roles.get("dates", [])
    if t not in ("bar", "line", "area", "scatter") or agg not in analytics.AGGS:
        return False
    if agg != "count" and y not in metrics:
        return False
    if t in ("line", "area") and x not in dates:
        return False
    if t == "bar" and x not in dims:
        return False
    if t == "scatter" and not (x in metrics and y in metrics and x != y):
        return False
    if b and (b not in dims or columns.get(b, {}).get("unique", 99) > 8 or b == x):
        return False
    return True


# Chart choices per dataset and column roles, so changing a filter doesn't ask the AI again
_dashboard_specs: dict[tuple, tuple[list, str]] = {}


def _dashboard_specs_for(ds: store.Dataset) -> tuple[list, str]:
    key = (ds.id, json.dumps(ds.profile.get("roles", {}), sort_keys=True, default=str))
    if key not in _dashboard_specs:
        _dashboard_specs[key] = _propose_charts(ds)
    return _dashboard_specs[key]


def _propose_charts(ds: store.Dataset) -> tuple[list, str]:
    roles = ds.profile.get("roles", {})
    metrics = roles.get("metrics", [])
    columns = {c["name"]: c for c in ds.profile.get("columns", [])}
    specs, source = [], "rules"

    try:
        proposal = llm.complete_json([{"role": "user", "content": (
            "You design BI dashboards. Propose the 4 most insightful, non-redundant charts for this dataset.\n"
            f"Metrics (numeric): {metrics}\nDimensions (categories): {roles.get('dimensions')}\nDate columns: {roles.get('dates')}\n"
            'Return JSON: {"charts": [{"title": str, "chart_type": "bar"|"line"|"area"|"scatter", "x": column, '
            '"y": metric column or null, "agg": "sum"|"mean"|"count", "breakdown": dimension or ""}]}\n'
            "Rules: line/area need a date column as x; bar needs a dimension as x; scatter needs two different metrics; "
            "breakdown only with a dimension that has few values; use count when no metric fits."
        )}])
        for spec in proposal.get("charts", []):
            if isinstance(spec, dict) and _valid_chart(spec, roles, metrics, columns):
                specs.append(spec)
        if specs:
            source = "ai"
    except llm.LLMUnavailable:
        pass

    seen = {(s["chart_type"], s["x"], s.get("y"), s.get("breakdown") or None) for s in specs}
    for spec in _heuristic_charts(roles, metrics):
        key = (spec["chart_type"], spec["x"], spec.get("y"), spec.get("breakdown"))
        if len(specs) >= 4:
            break
        if key not in seen:
            specs.append(spec)
            seen.add(key)
    return specs[:4], source


@app.get("/api/datasets/{dataset_id}/dashboard")
def dashboard(dataset_id: str, filters: str | None = None):
    """`filters` is an optional JSON-encoded Filters object."""
    ds = store.get(dataset_id)
    parsed = parse_filters(filters)
    df = filtered(ds, parsed)
    specs, source = _dashboard_specs_for(ds)

    charts = []
    for spec in specs:
        try:
            data = analytics.aggregate(df, ds.date_columns, spec["x"], spec.get("y"), spec.get("agg", "sum"),
                                       spec.get("breakdown") or None, None, spec["chart_type"], 12,
                                       last_date=data_end(ds, parsed, spec["x"]))
            charts.append({"title": spec.get("title") or "Chart", "chart_type": spec["chart_type"], **data})
        except HTTPException:
            continue
    return json_safe({"source": source, "charts": charts, "rows": int(len(df))})


# ---------------------------------------------------------------- forecasting & change analysis
class ForecastRequest(BaseModel):
    date_column: str
    metric: str | None = None
    agg: Literal["sum", "mean", "count"] = "sum"
    grain: Grain | None = None
    horizon: int | None = None
    filters: Filters | None = None


@app.post("/api/datasets/{dataset_id}/forecast")
def forecast(dataset_id: str, req: ForecastRequest):
    ds = store.get(dataset_id)
    return json_safe(analytics.forecast(filtered(ds, req.filters), ds.date_columns, req.date_column, req.metric, req.agg, req.horizon, req.grain,
                                        last_date=data_end(ds, req.filters, req.date_column)))


class SegmentForecastRequest(ForecastRequest):
    segment_by: str
    limit: int = 6


@app.post("/api/datasets/{dataset_id}/forecast/segments")
def forecast_segments(dataset_id: str, req: SegmentForecastRequest):
    """Forecast by segment: one forecast per value of a category, for small-multiple charts."""
    ds = store.get(dataset_id)
    return json_safe(analytics.forecast_segments(filtered(ds, req.filters), ds.date_columns, req.date_column, req.metric,
                                                 req.segment_by, req.agg, req.horizon, req.grain,
                                                 last_date=data_end(ds, req.filters, req.date_column), limit=req.limit))


# ---------------------------------------------------------------- charts pinned to the Overview
PinTitle = Annotated[str, Field(min_length=1, max_length=200)]


class ExplorePin(AggregateRequest):
    kind: Literal["explore"]
    title: PinTitle


class ForecastPin(ForecastRequest):
    kind: Literal["forecast"]
    title: PinTitle


class SqlPinChart(BaseModel):
    type: ChartType
    x: str
    y: list[str] = Field(min_length=1, max_length=4)


class SqlPin(BaseModel):
    kind: Literal["sql"]
    title: PinTitle
    sql: str = Field(min_length=1, max_length=10_000)
    chart: SqlPinChart


@app.get("/api/datasets/{dataset_id}/pins")
def get_pins(dataset_id: str, filters: str | None = None):
    """Data for every pinned chart. `filters` is an optional JSON-encoded Filters object."""
    ds = store.get(dataset_id)
    parsed = parse_filters(filters)
    return json_safe({"charts": pinned.draw_all(ds, filtered(ds, parsed), parsed.model_dump() if parsed else None)})


@app.post("/api/datasets/{dataset_id}/pins")
def add_pin(dataset_id: str, req: Annotated[ExplorePin | ForecastPin | SqlPin, Field(discriminator="kind")], lang: Lang):
    ds = store.get(dataset_id)
    ds.pins = pinned.add(ds, req.model_dump())
    store.save(ds, rows=False)
    return dataset_payload(ds, lang)


@app.delete("/api/datasets/{dataset_id}/pins/{pin_id}")
def delete_pin(dataset_id: str, pin_id: str, lang: Lang):
    ds = store.get(dataset_id)
    if not any(p["id"] == pin_id for p in ds.pins):
        raise HTTPException(status_code=404, detail="That chart is not pinned.")
    ds.pins = [p for p in ds.pins if p["id"] != pin_id]
    store.save(ds, rows=False)
    return dataset_payload(ds, lang)


class DriversRequest(BaseModel):
    date_column: str
    metric: str | None = None
    agg: Literal["sum", "count"] = "sum"
    grain: Grain | None = None
    dimensions: list[str] | None = None
    filters: Filters | None = None


@app.post("/api/datasets/{dataset_id}/drivers")
def drivers(dataset_id: str, req: DriversRequest, lang: Lang):
    ds = store.get(dataset_id)
    dims = req.dimensions or ds.profile.get("roles", {}).get("dimensions", [])
    result = analytics.drivers(filtered(ds, req.filters), ds.date_columns, dims, req.metric, req.date_column, req.agg, req.grain,
                                last_date=data_end(ds, req.filters, req.date_column))
    facts = {
        "metric": result["series_label"], "current": result["current"], "previous": result["previous"],
        "change": result["change"], "change_pct": result["change_pct"],
        "top_drivers": [{k: d[k] for k in ("dimension", "value", "delta", "share_of_change")} for d in result["top_drivers"]],
    }
    result["narrative"] = llm.ask(
        "Explain in 2-3 sentences, for a business user, why this metric changed between the two periods. "
        "Name the biggest contributors. Each dimension (e.g. region, category) is a separate breakdown of the SAME total, "
        "so never add or combine changes or shares from different dimensions. "
        f"Use only these facts: {facts}",
        fallback=None, lang=lang,
    )
    return json_safe(result)
