# backend/data_utils.py
# Shared helpers for column cleaning, type detection, target selection and JSON-safe output.
import datetime
import math
import re

import numpy as np
import pandas as pd

# Words that suggest a column is a business metric worth predicting/analysing.
_TARGET_KEYWORDS = ("revenue", "sales", "profit", "amount", "total", "price", "income", "value", "spend", "cost")


def sanitize_column_names(columns) -> list:
    """Lowercase snake_case names that are safe to use in SQL, de-duplicated."""
    seen = {}
    result = []
    for i, col in enumerate(columns):
        name = re.sub(r"[^0-9a-zA-Z]+", "_", str(col).strip().lower()).strip("_")
        if not name:
            name = f"column_{i + 1}"
        if name[0].isdigit():
            name = f"col_{name}"
        if name in seen:
            seen[name] += 1
            name = f"{name}_{seen[name]}"
        else:
            seen[name] = 1
        result.append(name)
    return result


def is_numeric(series: pd.Series) -> bool:
    return pd.api.types.is_numeric_dtype(series) and not pd.api.types.is_bool_dtype(series)


def looks_like_date(series: pd.Series, threshold: float = 0.9) -> bool:
    """Detect date columns from their values, not their names."""
    if pd.api.types.is_datetime64_any_dtype(series):
        return True
    if is_numeric(series) or pd.api.types.is_bool_dtype(series):
        return False
    sample = series.dropna().astype(str).str.strip()
    sample = sample[sample != ""].head(200)
    if len(sample) == 0:
        return False
    # Real dates contain digits and a separator (2024-01-05, 05/01/2024, 5 Jan 2024)
    if sample.str.contains(r"\d").mean() < threshold or sample.str.contains(r"[-/:. ]").mean() < threshold:
        return False
    parsed = pd.to_datetime(sample, errors="coerce", format="mixed")
    return parsed.notna().mean() >= threshold


def to_datetime(series: pd.Series) -> pd.Series:
    return pd.to_datetime(series, errors="coerce", format="mixed")


def is_id_like(df: pd.DataFrame, col: str) -> bool:
    """Primary keys / row identifiers: carry no analytical signal."""
    name = col.lower()
    if name in ("id", "index", "uuid", "row", "row_id", "row_number") or name.endswith("_id"):
        return True
    series = df[col].dropna()
    if len(series) < 15:
        return False
    if series.nunique() < 0.95 * len(series):
        return False
    if is_numeric(series):
        # Consecutive integers (1, 2, 3, ...) are almost always a row id
        if pd.api.types.is_integer_dtype(series):
            s = series.sort_values()
            return bool((s.diff().dropna() == 1).mean() > 0.95)
        return False
    return True  # unique text per row -> name/email/id


def pick_default_target(df: pd.DataFrame, date_columns=()) -> str | None:
    """Best guess at the metric a business user wants to model."""
    candidates = [
        c for c in df.columns
        if c not in date_columns and is_numeric(df[c]) and not is_id_like(df, c) and df[c].nunique() > 10
    ]
    for keyword in _TARGET_KEYWORDS:
        for c in candidates:
            if keyword in c.lower():
                return c
    if candidates:
        return candidates[0]
    numeric = [c for c in df.columns if is_numeric(df[c]) and not is_id_like(df, c)]
    return numeric[0] if numeric else None


def usable_feature_columns(df: pd.DataFrame, target: str, date_columns=(), max_categories: int = 15) -> list:
    """Columns that can be safely used as model inputs (no ids, dates, constants or huge category lists)."""
    features = []
    for col in df.columns:
        if col == target or col in date_columns or is_id_like(df, col):
            continue
        series = df[col]
        nunique = series.nunique(dropna=True)
        if nunique <= 1:
            continue
        if not is_numeric(series) and nunique > max_categories:
            continue
        features.append(col)
    return features


ROLES = ("date", "id", "metric", "dimension", "text")


def column_role(df: pd.DataFrame, col: str, date_columns=(), overrides=None) -> str:
    """Semantic role used by the UI and the analytics engine.

    date      -> time axis
    id        -> identifier, never aggregated or used as a feature
    metric    -> numeric measure you sum / average
    dimension -> low-cardinality category you group by
    text      -> free text / high-cardinality labels

    `overrides` holds roles the user picked on the Data page; they win over detection.
    """
    if overrides and overrides.get(col) in ROLES:
        return overrides[col]
    if col in date_columns:
        return "date"
    if is_id_like(df, col):
        return "id"
    if is_numeric(df[col]):
        return "metric"
    if df[col].nunique(dropna=True) <= 50:
        return "dimension"
    return "text"


def json_safe(obj):
    """Recursively convert numpy/pandas values to plain JSON types; NaN/inf/NaT become None."""
    if isinstance(obj, dict):
        return {str(k): json_safe(v) for k, v in obj.items()}
    if isinstance(obj, (list, tuple, set)):
        return [json_safe(v) for v in obj]
    if isinstance(obj, np.ndarray):
        return [json_safe(v) for v in obj.tolist()]
    if isinstance(obj, (np.bool_, bool)):
        return bool(obj)
    if isinstance(obj, (np.integer,)):
        return int(obj)
    if isinstance(obj, (float, np.floating)):
        value = float(obj)
        return value if math.isfinite(value) else None
    if isinstance(obj, (pd.Timestamp, datetime.datetime)):
        if pd.isna(obj):
            return None
        if obj.hour == 0 and obj.minute == 0 and obj.second == 0 and obj.microsecond == 0:
            return obj.strftime("%Y-%m-%d")
        return obj.isoformat()
    if isinstance(obj, datetime.date):
        return obj.isoformat()
    if isinstance(obj, pd.Period):
        return str(obj)
    if obj is None or obj is pd.NaT:
        return None
    try:
        if pd.isna(obj):
            return None
    except (TypeError, ValueError):
        pass
    return obj


def records(df: pd.DataFrame) -> list:
    """DataFrame -> list of JSON-safe row dicts."""
    return json_safe(df.to_dict(orient="records"))
