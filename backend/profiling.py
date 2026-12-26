# backend/profiling.py
# Reads an uploaded file, cleans it lightly (without inventing values) and builds a data profile.
import csv
import io
import re

import numpy as np
import pandas as pd
from fastapi import HTTPException

from data_utils import (
    ROLES, column_role, is_numeric, looks_like_date, pick_default_target, sanitize_column_names, to_datetime,
)
from language import quality_note, say


CSV_DELIMITERS = (",", ";", "\t", "|")
DELIMITER_NAMES = {",": "comma", ";": "semicolon", "\t": "tab", "|": "pipe"}
_DECIMAL_COMMA = re.compile(r"^-?\d+(,\d+)?$")


def decode_text(contents: bytes) -> tuple[str, str]:
    """Decode CSV bytes: UTF-8 (with or without BOM) first, then Windows-1252, then Latin-1 (never fails)."""
    for encoding in ("utf-8-sig", "cp1252", "latin-1"):
        try:
            return contents.decode(encoding), ("utf-8" if encoding == "utf-8-sig" else encoding)
        except UnicodeDecodeError:
            continue
    return contents.decode("latin-1", errors="replace"), "latin-1"


def detect_delimiter(text: str) -> str:
    """Pick the delimiter that splits the first lines into the same (largest) number of columns."""
    lines = [line for line in text.splitlines()[:50] if line.strip()]
    if not lines:
        return ","
    best, best_score = ",", (0.0, 0)
    for delim in CSV_DELIMITERS:
        widths = [len(row) for row in csv.reader(lines, delimiter=delim)]
        header = widths[0]
        if header < 2:
            continue
        consistency = sum(w == header for w in widths) / len(widths)
        score = (round(consistency, 2), header)
        if score > best_score:
            best, best_score = delim, score
    return best


def _fix_decimal_commas(df: pd.DataFrame) -> pd.DataFrame:
    """Semicolon files often write numbers as 1,5: convert text columns where every value looks like that."""
    for col in df.columns:
        if pd.api.types.is_numeric_dtype(df[col]) or pd.api.types.is_datetime64_any_dtype(df[col]):
            continue
        values = df[col].dropna().astype(str).str.strip()
        if len(values) and values.str.match(_DECIMAL_COMMA).all() and values.str.contains(",").any():
            df[col] = pd.to_numeric(df[col].astype(str).str.replace(",", ".", regex=False), errors="coerce")
    return df


def excel_sheets(contents: bytes) -> list[str]:
    try:
        return [str(name) for name in pd.ExcelFile(io.BytesIO(contents)).sheet_names]
    except Exception as e:
        raise HTTPException(status_code=400, detail=f"Could not read the Excel file: {e}")


def read_upload(filename: str, contents: bytes, sheet: str | None = None) -> tuple[pd.DataFrame, dict]:
    """Read a CSV or Excel upload. Returns the DataFrame and how it was read (shown on the Data page)."""
    name = filename.lower()
    if name.endswith(".csv"):
        try:
            text, encoding = decode_text(contents)
            delimiter = detect_delimiter(text)
            df = pd.read_csv(io.StringIO(text), sep=delimiter)
            if delimiter == ";":
                df = _fix_decimal_commas(df)
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Could not read the file: {e}")
        return df, {"format": "csv", "encoding": encoding, "delimiter": DELIMITER_NAMES[delimiter]}
    if name.endswith(".xlsx"):
        sheets = excel_sheets(contents)
        if sheet is not None and sheet not in sheets:
            raise HTTPException(status_code=400, detail=f"Sheet '{sheet}' not found. Sheets in this file: {', '.join(sheets)}.")
        chosen = sheet if sheet is not None else sheets[0]
        try:
            df = pd.read_excel(io.BytesIO(contents), sheet_name=chosen)
        except Exception as e:
            raise HTTPException(status_code=400, detail=f"Could not read the file: {e}")
        return df, {"format": "xlsx", "sheet": chosen, "sheets": sheets}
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


def build_profile(df: pd.DataFrame, date_columns: list, duplicates_removed: int, raw_nulls: dict,
                  overrides: dict | None = None, calculated: dict | None = None) -> dict:
    """`calculated` maps custom metric columns to their formulas (shown on the Data page and to the chat)."""
    calculated = calculated or {}
    n_rows = len(df)
    total_cells = int(df.size)
    missing_cells = int(sum(raw_nulls.values()))
    missing_pct = (missing_cells / total_cells * 100) if total_cells else 0.0

    columns, anomalies = [], []
    total_outliers = 0
    for col in df.columns:
        s = df[col]
        role = column_role(df, col, date_columns, overrides)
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
        elif is_numeric(s) and role in ("metric", "id"):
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
                    "message": quality_note("en", "outliers", col, outliers, n_rows),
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
                "message": quality_note("en", "missing", col, nulls, n_rows),
            })
        if col in calculated:
            info["formula"] = calculated[col]
        elif overrides and col in overrides:
            info["overridden"] = True
        columns.append(info)

    metric_cols = [c["name"] for c in columns if c["role"] == "metric"]
    dim_cols = sorted((c for c in columns if c["role"] == "dimension"), key=lambda c: c["unique"])
    dim_cols = [c["name"] for c in dim_cols if c["unique"] >= 2]
    # The main metric stays a column from the file, so adding a custom metric doesn't change the Overview
    default_metric = pick_default_target(df.drop(columns=[c for c in calculated if c in df.columns]), date_columns)
    if default_metric not in metric_cols:  # e.g. the user marked it as an ID
        default_metric = metric_cols[0] if metric_cols else None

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


def suggest_questions(metric: str | None, dims: list, dates: list, lang: str = "en") -> list:
    dims = [d.replace("_", " ") for d in dims]
    if not metric:
        return [say(lang, "ask_rows_per", dimension=dims[0])] if dims else [say(lang, "ask_overview")]
    m = metric.replace("_", " ")
    qs = []
    if dates:
        qs.append(say(lang, "ask_monthly", metric=m))
    if dims:
        qs.append(say(lang, "ask_highest", dimension=dims[0], metric=m))
    if len(dims) > 1:
        qs.append(say(lang, "ask_compare", metric=m, dimension=dims[1]))
    if dates:
        qs.append(say(lang, "ask_forecast", metric=m))
    qs.append(say(lang, "ask_top", metric=m))
    return qs[:4]


# ---------------------------------------------------------------- user column changes (Data page)
_NUMBER_JUNK = re.compile(r"[\s,$€£¥%]")


def _as_text(s: pd.Series) -> pd.Series:
    """Numbers/dates -> clean strings (2024 not 2024.0, 2024-01-05 not a timestamp); missing stays missing."""
    if pd.api.types.is_datetime64_any_dtype(s):
        return s.map(lambda v: None if pd.isna(v) else (v.strftime("%Y-%m-%d") if v == v.normalize() else v.isoformat()))
    if is_numeric(s):
        values = s.dropna()
        whole = bool(len(values)) and bool((values.astype(float) % 1 == 0).all())
        return s.map(lambda v: None if pd.isna(v) else (str(int(v)) if whole else str(v)))
    return s.map(_clean_text)


def _converted_share(original: pd.Series, converted: pd.Series) -> float:
    present = original.notna()
    return float(converted[present].notna().mean()) if present.any() else 1.0


def _as_number(s: pd.Series, col: str) -> pd.Series:
    if is_numeric(s):
        return s
    if pd.api.types.is_bool_dtype(s):
        return s.astype(float)
    if pd.api.types.is_datetime64_any_dtype(s):
        raise HTTPException(status_code=400, detail=f"'{col}' holds dates; it can't be turned into a number.")
    text = s.map(lambda v: None if v is None or (isinstance(v, float) and np.isnan(v)) else _NUMBER_JUNK.sub("", str(v)))
    converted = pd.to_numeric(text, errors="coerce")
    share = _converted_share(s, converted)
    if share < 0.8:
        raise HTTPException(status_code=400, detail=f"Only {share:.0%} of the values in '{col}' look like numbers, so it can't be used as a number.")
    return converted


def _as_date(s: pd.Series, col: str) -> pd.Series:
    if pd.api.types.is_datetime64_any_dtype(s):
        return s
    if is_numeric(s):
        values = s.dropna()
        if len(values) and (values % 1 == 0).all() and values.between(1000, 9999).all():
            return pd.to_datetime(s.map(lambda v: None if pd.isna(v) else str(int(v))), format="%Y", errors="coerce")
        raise HTTPException(status_code=400, detail=f"'{col}' holds numbers that are not years; it can't be turned into a date.")
    converted = to_datetime(s)
    share = _converted_share(s, converted)
    if share < 0.8:
        raise HTTPException(status_code=400, detail=f"Only {share:.0%} of the values in '{col}' look like dates, so it can't be used as a date.")
    return converted


def change_column(df: pd.DataFrame, date_columns: list, overrides: dict, column: str,
                  role: str | None = None, new_name: str | None = None) -> tuple[pd.DataFrame, list, dict, str]:
    """Apply a user's role change and/or rename to one column.

    Returns (df, date_columns, overrides, final column name). Values are converted to fit the new
    role (e.g. text -> numbers); a 400 explains why when most values don't fit. The input frame is not modified.
    """
    if column not in df.columns:
        raise HTTPException(status_code=404, detail=f"Column '{column}' not found.")
    if role is not None and role not in ROLES:
        raise HTTPException(status_code=400, detail=f"Unknown column type '{role}'.")
    df = df.copy()
    dates = list(date_columns)
    overrides = dict(overrides)

    if role is not None:
        s = df[column]
        if role == "date":
            df[column] = _as_date(s, column)
            if column not in dates:
                dates.append(column)
        else:
            if role == "metric":
                df[column] = _as_number(s, column)
            elif role in ("dimension", "text"):
                df[column] = _as_text(s)
            elif role == "id" and pd.api.types.is_datetime64_any_dtype(s):
                df[column] = _as_text(s)
            dates = [c for c in dates if c != column]
        overrides[column] = role

    name = column
    if new_name is not None and new_name.strip():
        name = sanitize_column_names([new_name])[0]
        if name != column:
            if name in df.columns:
                raise HTTPException(status_code=400, detail=f"There is already a column called '{name}'.")
            df = df.rename(columns={column: name})
            dates = [name if c == column else c for c in dates]
            if column in overrides:
                overrides[name] = overrides.pop(column)
    return df, dates, overrides, name
