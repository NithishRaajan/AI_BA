# backend/profiling.py
# Reads an uploaded file, cleans it lightly (without inventing values) and builds a data profile.
import io

import numpy as np
import pandas as pd
from fastapi import HTTPException

from data_utils import (
    column_role, is_numeric, looks_like_date, pick_default_target, sanitize_column_names, to_datetime,
)


def read_upload(filename: str, contents: bytes) -> pd.DataFrame:
    name = filename.lower()
    try:
        if name.endswith(".csv"):
            return pd.read_csv(io.BytesIO(contents), encoding_errors="replace")
        if name.endswith(".xlsx"):
            return pd.read_excel(io.BytesIO(contents))
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not read the file: {e}")
    raise HTTPException(status_code=400, detail="Only CSV or Excel (.xlsx) files are allowed.")


def _clean_text(v):
    if v is None or v is pd.NA or (isinstance(v, float) and np.isnan(v)):
        return None
    s = str(v).strip()
    return s or None


def clean(df: pd.DataFrame):
    """Returns (clean_df, date_columns, duplicates_removed, raw_nulls).

    Missing values are kept as missing: aggregations skip them and models impute
    internally. Filling medians at upload time silently distorts totals.
    """
    if df.empty or len(df.columns) == 0:
        raise HTTPException(status_code=400, detail="The file has no data.")
    df = df.dropna(how="all").dropna(axis=1, how="all")
    raw_len = len(df)
    df = df.drop_duplicates().reset_index(drop=True)
    duplicates_removed = int(raw_len - len(df))
    df.columns = sanitize_column_names(df.columns)

    # Text columns: trimmed plain strings (one type for Parquet/DuckDB); blanks become missing
    for col in df.columns:
        s = df[col]
        if not is_numeric(s) and not pd.api.types.is_bool_dtype(s) and not pd.api.types.is_datetime64_any_dtype(s):
            df[col] = s.map(_clean_text)

    date_columns = [col for col in df.columns if looks_like_date(df[col])]
    for col in date_columns:
        df[col] = to_datetime(df[col])

    raw_nulls = {col: int(df[col].isna().sum()) for col in df.columns}
    return df, date_columns, duplicates_removed, raw_nulls


def build_profile(df: pd.DataFrame, date_columns: list, duplicates_removed: int, raw_nulls: dict) -> dict:
    n_rows = len(df)
    total_cells = int(df.size)
    missing_cells = int(sum(raw_nulls.values()))
    missing_pct = (missing_cells / total_cells * 100) if total_cells else 0.0

    columns, anomalies = [], []
    total_outliers = 0
    for col in df.columns:
        s = df[col]
        role = column_role(df, col, date_columns)
        nulls = raw_nulls.get(col, 0)
        info = {
            "name": col,
            "role": role,
            "completeness": round(100.0 * (1 - nulls / n_rows), 1) if n_rows else 100.0,
            "null_count": nulls,
            "unique": int(s.nunique(dropna=True)),
        }
        if role == "date":
            d = s.dropna()
            info["stats"] = {
                "min": d.min().strftime("%Y-%m-%d") if len(d) else None,
                "max": d.max().strftime("%Y-%m-%d") if len(d) else None,
                "range_days": int((d.max() - d.min()).days) if len(d) else 0,
            }
        elif is_numeric(s):
            v = s.dropna().astype(float)
            outliers = 0
            if len(v) >= 8:
                q1, q3 = v.quantile(0.25), v.quantile(0.75)
                iqr = q3 - q1
                if iqr > 0:
                    outliers = int(((v < q1 - 1.5 * iqr) | (v > q3 + 1.5 * iqr)).sum())
            if role == "metric":
                total_outliers += outliers
            info["stats"] = {
                "min": float(v.min()) if len(v) else None,
                "median": float(v.median()) if len(v) else None,
                "mean": float(v.mean()) if len(v) else None,
                "max": float(v.max()) if len(v) else None,
                "sum": float(v.sum()) if len(v) else None,
                "outliers": outliers,
            }
            pct = 100.0 * outliers / n_rows if n_rows else 0
            if role == "metric" and pct > 1.5:
                anomalies.append({
                    "kind": "outliers",
                    "column": col,
                    "severity": "serious" if pct > 5 else "warning",
                    "message": f"{outliers} unusual values ({pct:.1f}% of rows) in '{col}' fall far outside the typical range.",
                })
        else:
            counts = s.value_counts(dropna=True)
            info["stats"] = {
                "top": [{"value": str(k), "count": int(c)} for k, c in counts.head(5).items()],
            }
        if nulls and n_rows and nulls / n_rows > 0.2:
            anomalies.append({
                "kind": "missing",
                "column": col,
                "severity": "serious" if nulls / n_rows > 0.5 else "warning",
                "message": f"'{col}' is missing in {100 * nulls / n_rows:.0f}% of rows.",
            })
        columns.append(info)

    metric_cols = [c["name"] for c in columns if c["role"] == "metric"]
    dim_cols = sorted((c for c in columns if c["role"] == "dimension"), key=lambda c: c["unique"])
    dim_cols = [c["name"] for c in dim_cols if c["unique"] >= 2]
    default_metric = pick_default_target(df, date_columns)

    outlier_pct = 100.0 * total_outliers / (n_rows * max(len(metric_cols), 1)) if n_rows else 0
    health = int(max(10, min(100, round(100 - missing_pct * 1.5 - outlier_pct * 2 - (5 if duplicates_removed else 0)))))

    kpis = [
        {"label": "Rows", "value": n_rows},
        {"label": "Columns", "value": len(df.columns)},
        {"label": "Missing cells", "value": round(missing_pct, 1), "unit": "%"},
        {"label": "Duplicates removed", "value": duplicates_removed},
    ]

    return {
        "kpis": kpis,
        "health_score": health,
        "missing_percentage": round(missing_pct, 1),
        "duplicates_removed": duplicates_removed,
        "total_outliers": total_outliers,
        "columns": columns,
        "anomalies": anomalies,
        "roles": {
            "metrics": metric_cols,
            "dimensions": dim_cols,
            "dates": list(date_columns),
            "default_metric": default_metric,
        },
        "suggested_questions": suggest_questions(default_metric, dim_cols, list(date_columns)),
    }


def suggest_questions(metric: str | None, dims: list, dates: list) -> list:
    if not metric:
        return [f"How many rows are there per {dims[0]}?"] if dims else ["Give me an overview of this dataset"]
    m = metric.replace("_", " ")
    qs = []
    if dates:
        qs.append(f"How has total {m} changed month over month?")
    if dims:
        qs.append(f"Which {dims[0].replace('_', ' ')} has the highest {m}?")
    if len(dims) > 1:
        qs.append(f"Compare average {m} by {dims[1].replace('_', ' ')}")
    if dates:
        qs.append(f"Forecast {m} for the next 3 months")
    qs.append(f"What are the top 10 rows by {m}?")
    return qs[:4]
