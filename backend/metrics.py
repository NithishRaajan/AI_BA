# backend/metrics.py
# Custom metrics defined on the Data page, e.g. `margin = profit / sales` or `revenue = units * unit_price`.
# A metric is a formula over number columns, computed per row and stored as a calculated number column,
# so Explore, Forecast, Why it changed and Ask AI can use it like any other metric.
import ast
import re

import numpy as np
import pandas as pd
from fastapi import HTTPException

from data_utils import is_numeric, sanitize_column_names

MAX_FORMULA_LENGTH = 200
_OPS = {ast.Add: "+", ast.Sub: "-", ast.Mult: "*", ast.Div: "/"}


def _parse(formula: str) -> ast.expr:
    text = (formula or "").strip()
    if not text:
        raise HTTPException(status_code=400, detail="Write a formula, for example profit / sales.")
    if len(text) > MAX_FORMULA_LENGTH:
        raise HTTPException(status_code=400, detail=f"The formula is too long (at most {MAX_FORMULA_LENGTH} characters).")
    try:
        return ast.parse(text, mode="eval").body
    except SyntaxError:
        raise HTTPException(status_code=400, detail="The formula can't be read. Use column names, numbers, + - * / and brackets, e.g. (sales - cost) / sales.")


def _resolve(name: str, df: pd.DataFrame) -> str:
    """Formula names may be typed as shown in the UI ('Unit Price') or as stored ('unit_price')."""
    if name in df.columns:
        return name
    candidate = sanitize_column_names([name])[0]
    if candidate in df.columns:
        return candidate
    raise HTTPException(status_code=400, detail=f"There is no column called '{name}'.")


def _check(node: ast.expr, df: pd.DataFrame, used: list) -> None:
    """Allow only numbers, number columns, + - * / and a leading minus sign."""
    if isinstance(node, ast.BinOp) and type(node.op) in _OPS:
        _check(node.left, df, used)
        _check(node.right, df, used)
    elif isinstance(node, ast.UnaryOp) and isinstance(node.op, (ast.USub, ast.UAdd)):
        _check(node.operand, df, used)
    elif isinstance(node, ast.Constant) and isinstance(node.value, (int, float)) and not isinstance(node.value, bool):
        pass
    elif isinstance(node, ast.Name):
        col = _resolve(node.id, df)
        if not is_numeric(df[col]):
            raise HTTPException(status_code=400, detail=f"'{col}' is not a number column, so it can't be used in a formula.")
        node.id = col
        if col not in used:
            used.append(col)
    else:
        raise HTTPException(status_code=400, detail="Only column names, numbers, + - * / and brackets are allowed in a formula.")


def _evaluate(node: ast.expr, df: pd.DataFrame):
    if isinstance(node, ast.BinOp):
        left, right = _evaluate(node.left, df), _evaluate(node.right, df)
        op = type(node.op)
        if op is ast.Add:
            return left + right
        if op is ast.Sub:
            return left - right
        if op is ast.Mult:
            return left * right
        with np.errstate(divide="ignore", invalid="ignore"):
            return left / right
    if isinstance(node, ast.UnaryOp):
        value = _evaluate(node.operand, df)
        return -value if isinstance(node.op, ast.USub) else value
    if isinstance(node, ast.Constant):
        return float(node.value)
    return df[node.id].astype(float)  # ast.Name, resolved by _check


def _display_names(text: str, df: pd.DataFrame) -> str:
    """'Unit Price' (as the UI shows unit_price) -> unit_price, longest names first."""
    for col in sorted((c for c in df.columns if "_" in c), key=len, reverse=True):
        shown = r"\s+".join(re.escape(part) for part in col.split("_") if part)
        text = re.sub(rf"(?<![\w]){shown}(?![\w])", col, text, flags=re.IGNORECASE)
    return text


def compile_formula(formula: str, df: pd.DataFrame) -> tuple[str, list]:
    """Validate a formula. Returns (normalised formula with stored column names, columns used)."""
    tree = _parse(_display_names(formula or "", df))
    used: list = []
    _check(tree, df, used)
    if not used:
        raise HTTPException(status_code=400, detail="The formula must use at least one column.")
    return ast.unparse(tree), used


def compute(formula: str, df: pd.DataFrame) -> pd.Series:
    """Per-row values of a formula. Division by zero and missing inputs give missing values."""
    tree = _parse(formula)
    _check(tree, df, [])
    values = _evaluate(tree, df)
    if not isinstance(values, pd.Series):  # a formula of constants only
        values = pd.Series(values, index=df.index, dtype=float)
    return values.astype(float).replace([np.inf, -np.inf], np.nan)


def is_ratio(formula: str) -> bool:
    """Ratios (anything with a division) should be averaged, not summed."""
    return "/" in formula


def add(df: pd.DataFrame, metrics: list, name: str, formula: str) -> tuple[pd.DataFrame, dict]:
    """Add a calculated metric column. Returns (new DataFrame, metric definition). The input is not modified."""
    clean_name = sanitize_column_names([name or ""])[0] if (name or "").strip() else ""
    if not clean_name:
        raise HTTPException(status_code=400, detail="Give the metric a name, for example margin.")
    if clean_name in df.columns:
        raise HTTPException(status_code=400, detail=f"There is already a column called '{clean_name}'.")
    normalised, used = compile_formula(formula, df)
    df = df.copy()
    df[clean_name] = compute(normalised, df)
    if df[clean_name].notna().sum() == 0:
        raise HTTPException(status_code=400, detail="That formula gives no values for any row (for example, dividing by a column that is always 0).")
    return df, {"name": clean_name, "formula": normalised, "columns": used}


def users_of(metrics: list, column: str) -> list:
    """Names of the metrics whose formula uses `column`."""
    return [m["name"] for m in metrics if column in m.get("columns", [])]


def rename(metrics: list, old: str, new: str) -> list:
    """Follow a column rename in the metric definitions (as a name and inside formulas)."""
    pattern = re.compile(rf"\b{re.escape(old)}\b")
    out = []
    for m in metrics:
        m = dict(m)
        if m["name"] == old:
            m["name"] = new
        if old in m.get("columns", []):
            m["formula"] = pattern.sub(new, m["formula"])
            m["columns"] = [new if c == old else c for c in m["columns"]]
        out.append(m)
    return out


def recompute(df: pd.DataFrame, metrics: list) -> pd.DataFrame:
    """(Re)compute every calculated column, in the order defined, after the underlying data changed."""
    df = df.copy()
    for m in metrics:
        if all(c in df.columns for c in m.get("columns", [])):
            df[m["name"]] = compute(m["formula"], df)
    return df
