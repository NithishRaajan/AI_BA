# backend/analytics.py
# Deterministic analytics engine: aggregation for charts, time-series forecasting,
# "why did it change" driver analysis and automatic insight cards.
import warnings

import numpy as np
import pandas as pd
from fastapi import HTTPException

from data_utils import is_numeric
from language import say

AGGS = {"sum", "mean", "median", "count", "min", "max"}
GRAINS = {"day": "D", "week": "W", "month": "M", "quarter": "Q", "year": "Y"}
SEASON = {"day": 7, "week": 52, "month": 12, "quarter": 4, "year": None}
AGG_LABEL = {"sum": "Total", "mean": "Average", "median": "Median", "count": "Count", "min": "Min", "max": "Max"}


# ---------------------------------------------------------------- helpers
def _require(df: pd.DataFrame, *cols):
    for c in cols:
        if c and c not in df.columns:
            raise HTTPException(status_code=400, detail=f"Column '{c}' not found.")


def auto_grain(dates: pd.Series) -> str:
    d = dates.dropna()
    if d.empty:
        return "month"
    span = (d.max() - d.min()).days
    if span <= 45:
        return "day"
    if span <= 200:
        return "week"
    if span <= 365 * 5:
        return "month"
    if span <= 365 * 15:
        return "quarter"
    return "year"


def period_label(p: pd.Period, grain: str) -> str:
    if grain == "day" or grain == "week":
        return p.start_time.strftime("%Y-%m-%d")
    if grain == "month":
        return p.start_time.strftime("%Y-%m")
    if grain == "quarter":
        return f"{p.year}-Q{p.quarter}"
    return str(p.year)


def series_label(y: str | None, agg: str) -> str:
    if agg == "count" or not y:
        return "Count of rows"
    return f"{AGG_LABEL.get(agg, agg)} {y.replace('_', ' ')}"


def _agg_values(frame: pd.DataFrame, keys, y: str | None, agg: str) -> pd.Series:
    grouped = frame.groupby(keys, dropna=False, observed=True)
    if agg == "count" or not y:
        return grouped.size().astype(float)
    return grouped[y].agg(agg).astype(float)


def time_series(df: pd.DataFrame, date_col: str, y: str | None, agg: str, grain: str, span=None) -> pd.Series:
    """Metric per period with the full period range filled in. `span` = (first, last) dates widens the range,
    so a segment that started late or stopped early still lines up with the whole dataset."""
    frame = df[df[date_col].notna()]
    if frame.empty:
        raise HTTPException(status_code=400, detail=f"'{date_col}' has no valid dates.")
    periods = frame[date_col].dt.to_period(GRAINS[grain])
    values = _agg_values(frame.assign(_p=periods), "_p", y, agg)
    lo, hi = values.index.min(), values.index.max()
    if span is not None:
        lo = min(lo, pd.Timestamp(span[0]).to_period(GRAINS[grain]))
        hi = max(hi, pd.Timestamp(span[1]).to_period(GRAINS[grain]))
    full = pd.period_range(lo, hi, freq=GRAINS[grain])
    fill = 0.0 if agg in ("sum", "count") else np.nan
    return values.reindex(full, fill_value=fill)


# ---------------------------------------------------------------- anomaly detection
ANOMALY_Z = 4.5       # robust z-score cut-off; stricter than the usual 3.5 so random noise rarely makes a card
ANOMALY_MIN_POINTS = 8
ANOMALY_MAX = 5
ANOMALY_MIN_CHANGE = 0.15


def full_periods_only(values: pd.Series, grain: str, first_date) -> pd.Series:
    """Drop a first period the data only partly covers (e.g. a week starting before the first date),
    which would otherwise always look unusually low. Unfinished last periods are dropped by the callers."""
    if grain != "day" and len(values) and first_date is not None and pd.notna(first_date) \
            and first_date.normalize() > values.index[0].start_time.normalize():
        return values.iloc[1:]
    return values


def find_anomalies(values: pd.Series, grain: str, max_points: int = ANOMALY_MAX) -> list:
    """Unusual periods in a metric-per-period series (index = Periods).

    Each value is compared with the median of the 3 periods on either side (so a steady trend or a
    slow seasonal swing isn't flagged), and the gaps are scored with a robust z-score
    (0.6745 * (gap - median gap) / MAD). Returns the most extreme points first:
    [{x, value, expected, z, direction}]."""
    s = values.astype(float).dropna()
    if len(s) < ANOMALY_MIN_POINTS:
        return []
    # Median of the 3 periods on each side, leaving the point itself out so a spike can't pull its own baseline
    neighbours = pd.concat([s.shift(i) for i in (-3, -2, -1, 1, 2, 3)], axis=1)
    expected = neighbours.median(axis=1, skipna=True)
    gap = s - expected
    center = gap.median()
    mad = (gap - center).abs().median()
    scale = mad / 0.6745 if mad > 0 else (gap - center).abs().mean() * 1.2533
    if not scale or not np.isfinite(scale):
        return []
    z = (gap - center) / scale
    # Statistically odd is not enough: the value must also be at least 15% away from what was expected
    # (a 5% blip in a very smooth series is not worth a card)
    floor = np.maximum(ANOMALY_MIN_CHANGE * expected.abs(), 0.05 * float(s.abs().median() or s.abs().mean() or 0))
    flagged = z[(z.abs() >= ANOMALY_Z) & (gap.abs() > floor)]
    flagged = flagged.reindex(flagged.abs().sort_values(ascending=False).index)[:max_points]
    return [{
        "x": period_label(p, grain),
        "value": float(s[p]),
        "expected": float(expected[p]),
        "z": round(float(zv), 1),
        "direction": "high" if zv > 0 else "low",
    } for p, zv in flagged.items()]


# ---------------------------------------------------------------- global filters
MAX_FILTER_VALUES = 100


def value_labels(series: pd.Series) -> pd.Series:
    """Category values as the strings shown in the UI ("(blank)" for missing), used for filtering and options."""
    return series.astype(object).where(series.notna(), "(blank)").astype(str)


def _parse_day(value, column: str) -> pd.Timestamp | None:
    if value in (None, ""):
        return None
    try:
        return pd.Timestamp(value).normalize()
    except (ValueError, TypeError):
        raise HTTPException(status_code=400, detail=f"'{value}' is not a valid date for the '{column}' filter.")


def apply_filters(df: pd.DataFrame, date_columns, filters: dict | None) -> pd.DataFrame:
    """Keep the rows matching {date_column, start, end, categories: {column: [values]}}.
    Dates are inclusive whole days; several values in one column mean 'any of them'."""
    if not filters:
        return df
    mask = pd.Series(True, index=df.index)
    date_col = filters.get("date_column")
    start, end = filters.get("start"), filters.get("end")
    if date_col and (start or end):
        if date_col not in date_columns:
            raise HTTPException(status_code=400, detail=f"'{date_col}' is not a date column, so it can't be used as a date filter.")
        dates = df[date_col]
        lo, hi = _parse_day(start, date_col), _parse_day(end, date_col)
        if lo is not None and hi is not None and lo > hi:
            raise HTTPException(status_code=400, detail="The filter's start date is after its end date.")
        if lo is not None:
            mask &= dates >= lo
        if hi is not None:
            mask &= dates < hi + pd.Timedelta(days=1)
    for column, values in (filters.get("categories") or {}).items():
        if not values:
            continue
        _require(df, column)
        mask &= value_labels(df[column]).isin([str(v) for v in values])
    out = df[mask.to_numpy()]
    if out.empty:
        raise HTTPException(status_code=400, detail="No rows match the current filters. Widen the date range or remove a filter.")
    return out


def data_end(df: pd.DataFrame, date_col: str, filters: dict | None):
    """The last day the data covers: the file's last date, or the filter's end date if earlier.
    Used to spot unfinished periods, so filtering to a quiet segment doesn't make the last period look partial."""
    if date_col not in df.columns or not df[date_col].notna().any():
        return None
    end = df[date_col].max()
    if filters and filters.get("date_column") == date_col and filters.get("end"):
        try:
            end = min(end, pd.Timestamp(filters["end"]).normalize())
        except (ValueError, TypeError):
            pass
    return end


def filter_options(df: pd.DataFrame, date_columns, dimensions) -> dict:
    """Date ranges and category values the filter bar can offer."""
    dates = []
    for c in date_columns:
        if c in df.columns and df[c].notna().any():
            dates.append({"column": c, "min": df[c].min().strftime("%Y-%m-%d"), "max": df[c].max().strftime("%Y-%m-%d")})
    categories = []
    for c in dimensions:
        if c not in df.columns:
            continue
        counts = value_labels(df[c]).value_counts()
        categories.append({
            "column": c,
            "values": [{"value": str(k), "count": int(v)} for k, v in counts.head(MAX_FILTER_VALUES).items()],
            "truncated": len(counts) > MAX_FILTER_VALUES,
        })
    return {"dates": dates, "categories": categories}


# ---------------------------------------------------------------- aggregation
def aggregate(df, date_columns, x, y=None, agg="sum", breakdown=None, grain=None, chart_type="bar", limit=20, last_date=None):
    """Chart-ready aggregation. Returns {series:[{key,name}], data:[{x, s0, s1..}], ...}."""
    agg = agg if agg in AGGS else "sum"
    if agg != "count" and not y:
        raise HTTPException(status_code=400, detail="Pick a value column, or use the 'count' aggregation.")
    _require(df, x, y, breakdown)
    if y and agg != "count" and not is_numeric(df[y]):
        raise HTTPException(status_code=400, detail=f"'{y}' is not numeric. Use the 'count' aggregation instead.")
    if breakdown == x:
        breakdown = None

    # Scatter: raw points, not aggregates
    if chart_type == "scatter":
        if not (is_numeric(df[x]) and y and is_numeric(df[y])):
            raise HTTPException(status_code=400, detail="Scatter plots need two numeric columns.")
        pts = df[[x, y] + ([breakdown] if breakdown else [])].dropna(subset=[x, y])
        sample = pts.sample(n=min(len(pts), 2000), random_state=0) if len(pts) > 2000 else pts
        return {
            "x": x, "y": y, "agg": None, "grain": None, "x_kind": "numeric",
            "series": [{"key": "y", "name": y.replace("_", " ")}],
            "data": [{"x": float(r[x]), "y": float(r[y]), **({"group": r[breakdown]} if breakdown else {})}
                     for _, r in sample.iterrows()],
            "truncated": {"shown": len(sample), "total": len(pts)} if len(sample) < len(pts) else None,
        }

    work = df.copy()
    truncated = None

    # Breakdown: keep the 6 largest groups, fold the rest into "Other"
    if breakdown:
        work[breakdown] = work[breakdown].astype(object).where(work[breakdown].notna(), "(blank)").astype(str)
        totals = _agg_values(work, breakdown, y, "sum" if agg in ("sum", "count") else "count").abs()
        top = list(totals.sort_values(ascending=False).index[:6])
        if len(totals) > 6:
            work[breakdown] = work[breakdown].where(work[breakdown].isin(top), "Other")
            top.append("Other")

    if x in date_columns:
        grain = grain if grain in GRAINS else auto_grain(work[x])
        work = work[work[x].notna()]
        work["_x"] = work[x].dt.to_period(GRAINS[grain])
        x_kind = "time"
    else:
        grain = None
        work["_x"] = work[x].astype(object).where(work[x].notna(), "(blank)")
        x_kind = "numeric" if is_numeric(df[x]) else "category"

    keys = ["_x"] + ([breakdown] if breakdown else [])
    values = _agg_values(work, keys, y, agg)
    table = values.unstack(breakdown) if breakdown else values.to_frame("__single__")

    if x_kind == "time":
        full = pd.period_range(table.index.min(), table.index.max(), freq=GRAINS[grain])
        table = table.reindex(full)
        if agg in ("sum", "count"):
            table = table.fillna(0.0)
    elif x_kind == "numeric":
        table = table.sort_index()
        if len(table) > 200:
            raise HTTPException(status_code=400, detail=f"'{x}' has too many distinct values to group by. Try a scatter plot.")
    else:
        order = table.sum(axis=1).sort_values(ascending=False)
        if len(order) > limit:
            truncated = {"shown": limit, "total": int(len(order))}
            keep = list(order.index[:limit])
            rest = table.loc[~table.index.isin(keep)]
            table = table.loc[keep]
            if agg in ("sum", "count"):
                table.loc["Other"] = rest.sum()
        else:
            table = table.loc[order.index]

    if breakdown:
        cols = [c for c in (top if breakdown else []) if c in table.columns]
        series = [{"key": f"s{i}", "name": str(c)} for i, c in enumerate(cols)]
    else:
        cols = ["__single__"]
        series = [{"key": "s0", "name": series_label(y, agg)}]

    data = []
    for idx, row in table.iterrows():
        label = period_label(idx, grain) if x_kind == "time" else (idx if not isinstance(idx, float) else float(idx))
        item = {"x": label}
        for s, c in zip(series, cols):
            v = row.get(c)
            item[s["key"]] = None if v is None or pd.isna(v) else round(float(v), 4)
        data.append(item)

    partial = None
    if x_kind == "time" and grain != "day" and len(table.index):
        last_period = table.index[-1]
        end = last_date if last_date is not None else df[x].max()
        if end.normalize() < last_period.end_time.normalize():
            partial = period_label(last_period, grain)

    # Unusual periods on a single time series (an unfinished last period would always look low)
    anomalies = []
    if x_kind == "time" and not breakdown:
        single = table["__single__"]
        anomalies = find_anomalies(full_periods_only(single.iloc[:-1] if partial else single, grain, work[x].min()), grain)

    return {"x": x, "y": y, "agg": agg, "grain": grain, "x_kind": x_kind, "breakdown": breakdown,
            "series": series, "data": data, "truncated": truncated, "partial_last": partial, "anomalies": anomalies}


# ---------------------------------------------------------------- forecasting
def _ets_configs(n: int, season: int | None) -> list:
    configs = [(None, False, None), ("add", False, None), ("add", True, None)]
    if season and n >= season + max(4, season // 2):
        configs += [(None, False, "add"), ("add", True, "add")]
    return configs


def _describe(cfg, season) -> str:
    trend, damped, seasonal = cfg
    parts = ["damped trend" if damped else ("trend" if trend else "level only")]
    if seasonal:
        parts.append(f"{season}-period seasonality")
    return "Exponential smoothing (ETS): " + ", ".join(parts)


def _fit_ets(values: np.ndarray, cfg, season):
    from statsmodels.tsa.exponential_smoothing.ets import ETSModel
    trend, damped, seasonal = cfg
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            # statsmodels needs a pandas Series (not a bare array) for prediction intervals
            model = ETSModel(pd.Series(values, dtype=float), error="add", trend=trend, damped_trend=damped,
                             seasonal=seasonal, seasonal_periods=season if seasonal else None)
            return model.fit(disp=False, maxiter=300)
    except Exception:
        return None


def _predict(method: str, values: np.ndarray, horizon: int, season, cfg=None):
    """Returns (mean, lower, upper) with an 80% interval."""
    if method == "ets":
        fit = _fit_ets(values, cfg, season)
        if fit is None:
            return None
        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            frame = fit.get_prediction(start=len(values), end=len(values) + horizon - 1).summary_frame(alpha=0.2)
        mean = frame["mean"].to_numpy()
        if not np.isfinite(mean).all():
            return None
        return mean, frame["pi_lower"].to_numpy(), frame["pi_upper"].to_numpy()
    # Seasonal naive: repeat the last full season; interval from historical seasonal differences
    reps = int(np.ceil(horizon / season))
    mean = np.tile(values[-season:], reps)[:horizon]
    diffs = values[season:] - values[:-season]
    spread = diffs.std(ddof=1) if len(diffs) > 1 else 0.0
    k = np.arange(1, horizon + 1)
    width = 1.28 * spread * np.sqrt(np.ceil(k / season))
    return mean, mean - width, mean + width


def _mae(actual, predicted):
    return float(np.mean(np.abs(np.asarray(actual, float) - np.asarray(predicted, float))))


def _mape(actual, predicted):
    actual, predicted = np.asarray(actual, float), np.asarray(predicted, float)
    mask = actual != 0
    if not mask.any():
        return None
    return float(np.mean(np.abs((actual[mask] - predicted[mask]) / actual[mask])) * 100)


def _select_and_forecast(values: np.ndarray, season, horizon: int):
    """Choose the model with the lowest error on held-out recent periods, then refit on everything."""
    n = len(values)
    holdout = max(1, min(horizon, n // 5))
    train, actual = values[:-holdout], values[-holdout:]
    candidates = [("ets", cfg, _describe(cfg, season)) for cfg in _ets_configs(len(train), season)]
    if season and len(train) >= season + 2:
        candidates.append(("seasonal_naive", None, f"Seasonal naive (repeats the last {season} periods)"))

    scored = []
    for method, cfg, desc in candidates:
        pred = _predict(method, train, holdout, season, cfg)
        if pred is not None:
            scored.append((_mae(actual, pred[0]), method, cfg, desc, pred[0]))
    # Baseline everyone has to beat: last value carried forward (or same period last season)
    if season and len(train) >= season:
        baseline = np.tile(train[-season:], int(np.ceil(holdout / season)))[:holdout]
    else:
        baseline = np.full(holdout, train[-1])

    if scored:
        scored.sort(key=lambda s: s[0])
        for _, method, cfg, desc, bt_pred in scored:
            result = _predict(method, values, horizon, season, cfg)
            if result is not None:
                backtest = {"holdout": holdout, "mape": _mape(actual, bt_pred), "baseline_mape": _mape(actual, baseline)}
                return (*result, desc, backtest)

    recent = values[-min(n, 6):]
    mean = np.full(horizon, recent.mean())
    spread = recent.std(ddof=1) if len(recent) > 1 else 0.0
    return mean, mean - 1.28 * spread, mean + 1.28 * spread, "Recent average (no model fitted)", None


def forecast(df, date_columns, date_col, metric, agg="sum", horizon=None, grain=None, last_date=None, span=None):
    if date_col not in date_columns:
        raise HTTPException(status_code=400, detail=f"'{date_col}' is not a date column.")
    _require(df, metric)
    if agg != "count" and (not metric or not is_numeric(df[metric])):
        raise HTTPException(status_code=400, detail=f"'{metric}' must be numeric to forecast.")
    grain = grain if grain in GRAINS else auto_grain(df[date_col])
    ts = time_series(df, date_col, metric, agg, grain, span)

    # Drop a trailing partial period (e.g. a month with only 5 days of data so far)
    partial = None
    last_date = last_date if last_date is not None else df[date_col].max()
    if grain != "day" and len(ts) > 3 and last_date.normalize() < ts.index[-1].end_time.normalize():
        partial = period_label(ts.index[-1], grain)
        ts = ts.iloc[:-1]

    anomalies = find_anomalies(full_periods_only(ts, grain, span[0] if span is not None else df[date_col].min()), grain)
    ts = ts.interpolate(limit_direction="both")
    if len(ts) < 6:
        raise HTTPException(status_code=400, detail=f"Need at least 6 {grain}s of history to forecast; found {len(ts)}. Try a smaller grain.")
    season = SEASON[grain]
    horizon = int(horizon) if horizon else {"day": 14, "week": 8, "month": 6, "quarter": 4, "year": 3}[grain]
    horizon = max(1, min(horizon, 60))
    values = ts.to_numpy(dtype=float)

    mean, lower, upper, method, backtest = _select_and_forecast(values, season, horizon)
    if (values >= 0).all():
        mean, lower, upper = np.clip(mean, 0, None), np.clip(lower, 0, None), np.clip(upper, 0, None)

    last_p = ts.index[-1]
    history = [{"x": period_label(p, grain), "actual": float(v)} for p, v in zip(ts.index, values)]
    future = [last_p + i for i in range(1, horizon + 1)]
    rows = [dict(h) for h in history]
    rows[-1]["forecast"] = rows[-1]["actual"]  # connect the two lines
    for p, m, lo, hi in zip(future, mean, lower, upper):
        rows.append({"x": period_label(p, grain), "forecast": float(m), "band": [float(lo), float(hi)]})

    # Compare with the same periods last season when seasonal (avoids high vs low season), else the last periods
    next_total = float(mean.sum())
    if season and len(values) >= season and horizon <= season:
        prev_total = float(values[-season:-season + horizon].sum() if horizon < season else values[-season:].sum())
        compare_label = "same period last year"
    else:
        recent = values[-horizon:] if len(values) >= horizon else values
        prev_total = float(recent.sum())
        compare_label = f"previous {horizon} {grain}s"
    return {
        "date_column": date_col, "metric": metric, "agg": agg, "grain": grain, "horizon": horizon,
        "method": method, "series_label": series_label(metric, agg),
        "rows": rows,
        "forecast": [{"x": period_label(p, grain), "value": float(m), "lower": float(lo), "upper": float(hi)}
                     for p, m, lo, hi in zip(future, mean, lower, upper)],
        "backtest": backtest,
        "partial_period_dropped": partial,
        "anomalies": anomalies,
        "summary": {
            "next_total": next_total,
            "previous_total": prev_total,
            "change_pct": (next_total - prev_total) / abs(prev_total) * 100 if prev_total else None,
            "aggregate_over_horizon": agg in ("sum", "count"),
            "compare_label": compare_label,
        },
    }


SEGMENT_MAX = 12


def forecast_segments(df, date_columns, date_col, metric, segment_by, agg="sum", horizon=None, grain=None,
                      last_date=None, limit=6):
    """Forecast each of the largest values of a category (e.g. per region) on a shared period grid,
    so the small multiples line up. Segments with too little history are listed in `skipped`."""
    if date_col not in date_columns:
        raise HTTPException(status_code=400, detail=f"'{date_col}' is not a date column.")
    _require(df, metric, segment_by)
    if segment_by in date_columns or (is_numeric(df[segment_by]) and df[segment_by].nunique() > 50):
        raise HTTPException(status_code=400, detail=f"'{segment_by}' is not a category to split by.")
    if agg != "count" and (not metric or not is_numeric(df[metric])):
        raise HTTPException(status_code=400, detail=f"'{metric}' must be numeric to forecast.")
    dated = df[df[date_col].notna()]
    if dated.empty:
        raise HTTPException(status_code=400, detail=f"'{date_col}' has no valid dates.")
    grain = grain if grain in GRAINS else auto_grain(dated[date_col])
    horizon = int(horizon) if horizon else {"day": 14, "week": 8, "month": 6, "quarter": 4, "year": 3}[grain]
    horizon = max(1, min(horizon, 60))
    last_date = last_date if last_date is not None else dated[date_col].max()
    span = (dated[date_col].min(), last_date)
    limit = max(1, min(int(limit or 6), SEGMENT_MAX))

    # Largest segments first: by total metric when summing, else by number of rows
    labels = value_labels(dated[segment_by])
    if agg == "sum":
        size = dated[metric].groupby(labels).sum()
    else:
        size = labels.value_counts().astype(float)
    size = size.sort_values(ascending=False)
    total = float(size.abs().sum())

    segments, skipped = [], []
    for value in size.index[:limit]:
        part = dated[labels == value]
        try:
            result = forecast(part, date_columns, date_col, metric, agg, horizon, grain, last_date=last_date, span=span)
        except HTTPException as e:
            skipped.append({"value": str(value), "reason": str(e.detail)})
            continue
        segments.append({"value": str(value), "share": abs(float(size[value])) / total if total else None, **result})
    return {"date_column": date_col, "metric": metric, "agg": agg, "grain": grain, "horizon": horizon,
            "segment_by": segment_by, "series_label": series_label(metric, agg),
            "segments": segments, "skipped": skipped,
            "total_segments": int(len(size)), "other_segments": int(max(0, len(size) - limit))}


# ---------------------------------------------------------------- drivers
def drivers(df, date_columns, dimensions, metric, date_col, agg="sum", grain=None, last_date=None):
    """Explain the change between the latest complete period and the one before it."""
    if agg not in ("sum", "count"):
        raise HTTPException(status_code=400, detail="Change analysis supports 'sum' or 'count'.")
    if date_col not in date_columns:
        raise HTTPException(status_code=400, detail="Change analysis needs a date column.")
    if agg == "sum":
        _require(df, metric)
        if not is_numeric(df[metric]):
            raise HTTPException(status_code=400, detail=f"'{metric}' must be numeric.")
    grain = grain if grain in GRAINS else auto_grain(df[date_col])
    frame = df[df[date_col].notna()]
    periods = frame[date_col].dt.to_period(GRAINS[grain])
    last = periods.max()
    end = last_date if last_date is not None else frame[date_col].max()
    partial = end.normalize() < last.end_time.normalize() and grain != "day"
    current = last - 1 if partial and (periods < last).any() else last
    previous = current - 1
    cur, prev = frame[periods == current], frame[periods == previous]
    if prev.empty:
        raise HTTPException(status_code=400, detail=f"Not enough history: no data for the {grain} before {period_label(current, grain)}.")

    def total(part):
        return float(len(part)) if agg == "count" else float(part[metric].sum())

    def by(part, dim):
        keyed = part.assign(_k=part[dim].astype(object).where(part[dim].notna(), "(blank)").astype(str))
        return keyed.groupby("_k").size().astype(float) if agg == "count" else keyed.groupby("_k")[metric].sum()

    cur_total, prev_total = total(cur), total(prev)
    delta = cur_total - prev_total
    breakdowns, candidates = [], []
    for dim in dimensions[:8]:
        if dim not in df.columns:
            continue
        table = pd.concat([by(cur, dim).rename("current"), by(prev, dim).rename("previous")], axis=1).fillna(0.0)
        table["delta"] = table["current"] - table["previous"]
        table = table.reindex(table["delta"].abs().sort_values(ascending=False).index)
        rows = [{
            "value": str(k), "current": float(r.current), "previous": float(r.previous), "delta": float(r.delta),
            "share_of_change": float(r.delta / delta) if delta else None,
            "pct_change": float(r.delta / r.previous * 100) if r.previous else None,
        } for k, r in table.head(10).iterrows()]
        abs_total = table["delta"].abs().sum()
        concentration = float(table["delta"].abs().head(2).sum() / abs_total) if abs_total else 0.0
        breakdowns.append({"dimension": dim, "rows": rows, "concentration": concentration})
        for row in rows[:2]:
            candidates.append({"dimension": dim, **row})

    breakdowns.sort(key=lambda b: (b["rows"][0]["delta"] if b["rows"] else 0) ** 2, reverse=True)
    # Largest movers in either direction: what pushed the total up and what pulled it down
    top = sorted(candidates, key=lambda c: abs(c["delta"]), reverse=True)[:6]

    return {
        "metric": metric if agg == "sum" else None, "agg": agg, "date_column": date_col, "grain": grain,
        "series_label": series_label(metric, agg),
        "current": {"label": period_label(current, grain), "value": cur_total},
        "previous": {"label": period_label(previous, grain), "value": prev_total},
        "change": delta,
        "change_pct": delta / abs(prev_total) * 100 if prev_total else None,
        "skipped_partial_period": period_label(last, grain) if current != last else None,
        "top_drivers": top,
        "breakdowns": breakdowns,
    }


# ---------------------------------------------------------------- insight cards
def _fmt(v: float) -> str:
    a = abs(v)
    if a >= 1e9:
        return f"{v / 1e9:.1f}B"
    if a >= 1e6:
        return f"{v / 1e6:.1f}M"
    if a >= 1e3:
        return f"{v / 1e3:.1f}K"
    return f"{v:,.0f}" if a >= 100 else f"{v:,.2f}"


def anomaly_grain(dates: pd.Series) -> str:
    """Days or weeks where there are enough of them; months only for long histories."""
    d = dates.dropna()
    span = (d.max() - d.min()).days if not d.empty else 0
    return "day" if span <= 90 else "week" if span <= 365 * 3 else "month"


def anomaly_card(df, date_col: str, metric: str, lang: str = "en") -> dict | None:
    """Insight card for the most unusual day/week/month of the main metric (None when nothing stands out)."""
    if date_col not in df.columns or not df[date_col].notna().any():
        return None
    grain = anomaly_grain(df[date_col])
    try:
        ts = time_series(df, date_col, metric, "sum", grain)
    except HTTPException:
        return None
    if grain != "day" and len(ts) and df[date_col].max().normalize() < ts.index[-1].end_time.normalize():
        ts = ts.iloc[:-1]  # unfinished last period
    found = find_anomalies(full_periods_only(ts, grain, df[date_col].min()), grain)
    if not found:
        return None
    a = found[0]
    label = say(lang, "total", metric=metric.replace("_", " "))
    diff = (a["value"] - a["expected"]) / abs(a["expected"]) * 100 if a["expected"] else None
    how = "unusual_above" if a["direction"] == "high" else "unusual_below"
    body = say(lang, how if diff is not None else f"{how}_zero", label=label, value=_fmt(a["value"]), expected=_fmt(a["expected"]),
               pct=f"{abs(diff or 0):.0f}")
    more = len(found) - 1
    if more:
        body += say(lang, "unusual_more" if more > 1 else "unusual_one_more", n=more, grain=grain)
    return {
        "kind": "anomaly", "tone": "warning",
        "title": say(lang, "unusual", grain=grain, period=a["x"]),
        "body": body,
        "x": a["x"], "grain": grain,
    }


def auto_insights(df, profile, lang: str = "en") -> list:
    """Statistical facts worth showing on the overview (no LLM involved)."""
    roles = profile.get("roles", {})
    metric, dims, dates = roles.get("default_metric"), roles.get("dimensions", []), roles.get("dates", [])
    cards = []
    if metric and dates:
        try:
            d = drivers(df, dates, dims, metric, dates[0], "sum")
            if d["change_pct"] is not None:
                up = d["change"] >= 0
                cards.append({
                    "kind": "change", "tone": "good" if up else "bad",
                    "title": say(lang, "change_up" if up else "change_down", label=say(lang, "total", metric=metric.replace("_", " ")), pct=f"{abs(d['change_pct']):.1f}"),
                    "body": say(lang, "change_body", current=d["current"]["label"], value=_fmt(d["current"]["value"]),
                                previous=d["previous"]["label"], before=_fmt(d["previous"]["value"])),
                })
            if d["top_drivers"]:
                t = d["top_drivers"][0]
                share = t["share_of_change"]
                cards.append({
                    "kind": "driver", "tone": "neutral",
                    "title": say(lang, "driver", dimension=t["dimension"].replace("_", " "), value=t["value"]),
                    "body": say(lang, "driver_body", delta=_fmt(t["delta"])) if share is None
                    else say(lang, "driver_body_share", delta=_fmt(t["delta"]), share=f"{abs(share) * 100:.0f}"),
                })
        except HTTPException:
            pass
        try:
            f = forecast(df, dates, dates[0], metric, "sum")
            nxt = f["forecast"][0]
            cards.append({
                "kind": "forecast", "tone": "neutral",
                "title": say(lang, "forecast", grain=f["grain"], value=_fmt(nxt["value"])),
                "body": say(lang, "forecast_body", lower=_fmt(nxt["lower"]), upper=_fmt(nxt["upper"]), period=nxt["x"]),
            })
        except HTTPException:
            pass
        card = anomaly_card(df, dates[0], metric, lang)
        if card:
            cards.append(card)
    if metric and dims:
        dim = dims[0]
        sums = df.groupby(dim)[metric].sum().sort_values(ascending=False)
        total = sums.sum()
        if len(sums) > 1 and total:
            cards.append({
                "kind": "segment", "tone": "neutral",
                "title": say(lang, "segment", value=sums.index[0], dimension=dim.replace("_", " ")),
                "body": say(lang, "segment_body", pct=f"{sums.iloc[0] / total * 100:.0f}", metric=metric.replace("_", " "), value=_fmt(sums.iloc[0])),
            })
    for a in profile.get("anomalies", [])[:1]:
        cards.append({"kind": "quality", "tone": "warning", "title": say(lang, "quality"), "body": a["message"]})
    return cards


# ---------------------------------------------------------------- correlation view (Data page)
CORR_MAX_COLUMNS = 12
CORR_MIN_ROWS = 10


def _strength(r: float) -> str:
    a = abs(r)
    return "very strong" if a >= 0.9 else "strong" if a >= 0.7 else "moderate" if a >= 0.5 else "weak" if a >= 0.3 else "no clear"


def _derived_from(metrics: list) -> dict:
    """Custom metric -> every column it is calculated from (also through other metrics)."""
    direct = {m["name"]: set(m.get("columns", [])) for m in metrics}
    out = {}
    for name in direct:
        seen, todo = set(), list(direct[name])
        while todo:
            c = todo.pop()
            if c not in seen:
                seen.add(c)
                todo.extend(direct.get(c, ()))
        out[name] = seen
    return out


def correlations(df: pd.DataFrame, numeric_columns: list, metrics: list | None = None, top: int = 5) -> dict:
    """Pearson correlation of the number columns plus the strongest pairs in plain words."""
    cols = [c for c in numeric_columns if c in df.columns and is_numeric(df[c])]
    skipped = [c for c in cols if df[c].nunique(dropna=True) < 2]  # constant: no correlation defined
    cols = [c for c in cols if c not in skipped]
    shown = cols[:CORR_MAX_COLUMNS]
    result = {"columns": shown, "matrix": [], "pairs": [], "rows": int(len(df)), "skipped": skipped,
              "truncated": {"shown": len(shown), "total": len(cols)} if len(cols) > len(shown) else None, "message": None}
    if len(shown) < 2:
        result["message"] = ("A correlation needs at least two number columns that vary. "
                             + ("This dataset has only one." if len(shown) == 1 else "This dataset has none."))
        return result
    data = df[shown].astype(float)
    corr = data.corr(method="pearson", min_periods=CORR_MIN_ROWS)
    present = data.notna().astype(int)
    counts = present.T @ present  # rows where both values exist, per pair
    result["matrix"] = [[None if i == j or pd.isna(corr.iat[i, j]) else round(float(corr.iat[i, j]), 3)
                         for j in range(len(shown))] for i in range(len(shown))]
    derived = _derived_from(metrics or [])
    pairs = []
    for i in range(len(shown)):
        for j in range(i + 1, len(shown)):
            r = corr.iat[i, j]
            if pd.isna(r):
                continue
            r = round(float(r), 2)  # the label matches the number shown
            if abs(r) < 0.3:
                continue
            a, b = shown[i], shown[j]
            source = a if b in derived.get(a, ()) else b if a in derived.get(b, ()) else None
            na, nb = a.replace("_", " "), b.replace("_", " ")
            sentence = (f"{na.capitalize()} and {nb} have a {_strength(r)} {'positive' if r > 0 else 'negative'} link (r = {r:.2f}): "
                        f"when {na} is higher, {nb} tends to be {'higher' if r > 0 else 'lower'} too."
                        if r > 0 else
                        f"{na.capitalize()} and {nb} have a {_strength(r)} negative link (r = {r:.2f}): "
                        f"when {na} is higher, {nb} tends to be lower.")
            if source:
                other = (b if source == a else a).replace("_", " ")
                sentence += f" Expected, since {source.replace('_', ' ')} is calculated from {other}."
            pairs.append({"a": a, "b": b, "r": r, "n": int(counts.iat[i, j]), "strength": _strength(r),
                          "direction": "positive" if r > 0 else "negative", "derived": bool(source), "sentence": sentence})
    # Real findings first: links that only exist because one column is calculated from the other go last.
    pairs.sort(key=lambda p: (p["derived"], -abs(p["r"])))
    result["pairs"] = pairs[:top]
    if not pairs:
        result["message"] = "No pair of number columns moves together noticeably (every |r| is below 0.3)."
    return result
