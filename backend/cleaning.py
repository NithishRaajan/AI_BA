# backend/cleaning.py
# Cleaning suggestions for the Data page. Nothing is changed until the user approves a fix,
# and an approved fix produces a new DataFrame (the API stores it as a new dataset version).
import re

import pandas as pd
from fastapi import HTTPException

from data_utils import column_role, is_numeric

MAX_DROP_SHARE = 0.2      # only suggest dropping rows when at most 20% of them are affected
UNKNOWN = "Unknown"       # fill value for missing categories
_SPELLING = re.compile(r"[\s_\-.]+")


def _spelling_key(value: str) -> str:
    """'North', 'north ', 'NORTH' and 'north-' all give 'north'."""
    return _SPELLING.sub(" ", value.lower()).strip()


def _spelling_groups(s: pd.Series) -> list[dict]:
    """Groups of category values that differ only in case, spaces or punctuation, most common spelling first."""
    counts = s.dropna().astype(str).value_counts()
    groups: dict[str, list[tuple[str, int]]] = {}
    for value, n in counts.items():
        groups.setdefault(_spelling_key(value), []).append((value, int(n)))
    out = []
    for members in groups.values():
        if len(members) < 2:
            continue
        members.sort(key=lambda m: (-m[1], m[0]))
        out.append({
            "keep": members[0][0],
            "variants": [{"value": v, "count": n} for v, n in members[1:]],
        })
    return sorted(out, key=lambda g: -sum(v["count"] for v in g["variants"]))


def _outlier_fences(s: pd.Series) -> tuple[float, float, int] | None:
    v = s.dropna().astype(float)
    if len(v) < 8:
        return None
    q1, q3 = v.quantile(0.25), v.quantile(0.75)
    iqr = q3 - q1
    if iqr <= 0:
        return None
    low, high = float(q1 - 1.5 * iqr), float(q3 + 1.5 * iqr)
    count = int(((v < low) | (v > high)).sum())
    return (low, high, count) if count else None


def _fmt(x: float) -> str:
    return f"{x:,.0f}" if abs(x) >= 100 else f"{x:,.2f}".rstrip("0").rstrip(".")


def suggest(df: pd.DataFrame, date_columns: list, overrides: dict | None = None) -> list[dict]:
    """Suggested fixes, most useful first. Each has a stable id like 'fill_missing:discount'."""
    n_rows = len(df)
    merges, fills, drops, caps = [], [], [], []
    for col in df.columns:
        s = df[col]
        role = column_role(df, col, date_columns, overrides)
        nulls = int(s.isna().sum())

        if role == "dimension" and not is_numeric(s):
            groups = _spelling_groups(s)
            if groups:
                affected = sum(v["count"] for g in groups for v in g["variants"])
                examples = "; ".join(f"{', '.join(repr(v['value']) for v in g['variants'])} → {g['keep']!r}" for g in groups[:3])
                merges.append({
                    "id": f"merge_categories:{col}", "kind": "merge_categories", "column": col,
                    "title": f"Merge similar spellings in '{col}'",
                    "description": f"{len(groups)} value{'s' if len(groups) > 1 else ''} written in more than one way ({examples}). "
                                   f"Use the most common spelling so they are counted together.",
                    "affected_rows": affected, "groups": groups,
                })

        if nulls and role in ("metric", "dimension"):
            if role == "metric":
                median = float(s.dropna().astype(float).median()) if nulls < n_rows else 0.0
                fill_text, value = f"the median ({_fmt(median)})", median
            else:
                fill_text, value = f"'{UNKNOWN}'", UNKNOWN
            fills.append({
                "id": f"fill_missing:{col}", "kind": "fill_missing", "column": col,
                "title": f"Fill missing '{col}' with {fill_text}",
                "description": f"{nulls} row{'s' if nulls > 1 else ''} ({100 * nulls / n_rows:.0f}%) have no value. "
                               + ("Totals stay the same, but averages move towards the median." if role == "metric"
                                  else f"They will show up as their own '{UNKNOWN}' group in charts."),
                "affected_rows": nulls, "value": value,
            })
        if nulls and nulls < n_rows and nulls / n_rows <= MAX_DROP_SHARE and role != "id":
            drops.append({
                "id": f"drop_missing:{col}", "kind": "drop_missing", "column": col,
                "title": f"Remove rows with no '{col}'",
                "description": f"Removes {nulls} of {n_rows:,} rows ({100 * nulls / n_rows:.1f}%).",
                "affected_rows": nulls,
            })

        if role == "metric" and is_numeric(s):
            fences = _outlier_fences(s)
            if fences:
                low, high, count = fences
                caps.append({
                    "id": f"cap_outliers:{col}", "kind": "cap_outliers", "column": col,
                    "title": f"Cap unusual values in '{col}'",
                    "description": f"{count} value{'s' if count > 1 else ''} fall far outside the typical range. "
                                   f"Values are limited to {_fmt(low)} – {_fmt(high)}; rows are kept.",
                    "affected_rows": count, "low": low, "high": high,
                })
    by_size = lambda items: sorted(items, key=lambda f: -f["affected_rows"])
    return by_size(merges) + by_size(fills) + by_size(caps) + by_size(drops)


def apply(df: pd.DataFrame, date_columns: list, overrides: dict | None, fix_id: str) -> tuple[pd.DataFrame, dict]:
    """Apply one suggested fix. Returns (new DataFrame, the fix that was applied). The input is not modified."""
    fix = next((f for f in suggest(df, date_columns, overrides) if f["id"] == fix_id), None)
    if fix is None:
        raise HTTPException(status_code=404, detail="That fix is no longer suggested for this dataset. Refresh the page.")
    col, kind = fix["column"], fix["kind"]
    df = df.copy()
    if kind == "merge_categories":
        mapping = {v["value"]: g["keep"] for g in fix["groups"] for v in g["variants"]}
        df[col] = df[col].map(lambda v: mapping.get(v, v) if isinstance(v, str) else v)
    elif kind == "fill_missing":
        df[col] = df[col].fillna(fix["value"])
    elif kind == "drop_missing":
        df = df[df[col].notna()].reset_index(drop=True)
    elif kind == "cap_outliers":
        df[col] = df[col].clip(lower=fix["low"], upper=fix["high"])
    return df, fix
