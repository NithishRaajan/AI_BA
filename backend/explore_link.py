# backend/explore_link.py
# "Open in Explore": turn the SQL behind a chat chart into the matching Explore settings.
# The SQL is parsed by DuckDB (never run here) and the settings are only offered when Explore's own
# aggregation gives the same numbers as the answer, so the two charts can't disagree.
import json
import math
import re

import duckdb
import pandas as pd

import analytics

TABLE = "data"
SQL_AGGS = {"sum": "sum", "avg": "mean", "mean": "mean", "median": "median", "min": "min", "max": "max"}
TIME_FORMATS = {"%Y": "year", "%Y-%m": "month", "%Y-%m-%d": "day"}
MAX_GROUPS = 20  # what the Explore page asks for


class _NotSupported(Exception):
    """The query does something Explore has no setting for."""


# ---------------------------------------------------------------- reading the parsed SQL
def _parse(sql: str) -> dict:
    con = duckdb.connect(config={"enable_external_access": False})
    try:
        raw = con.execute("SELECT json_serialize_sql(?, skip_null := true, skip_empty := true, skip_default := true)", [sql]).fetchone()[0]
    finally:
        con.close()
    tree = json.loads(raw)
    if tree.get("error") or len(tree.get("statements", [])) != 1:
        raise _NotSupported("not a single SELECT")
    return tree["statements"][0]["node"]


def _peel(node: dict) -> dict:
    """Drop casts, which don't change what is being grouped or added up."""
    while node.get("class") == "CAST":
        node = node["child"]
    return node


def _column(node: dict) -> str | None:
    node = _peel(node)
    return node["column_names"][-1] if node.get("class") == "COLUMN_REF" else None


def _constant(node: dict):
    node = _peel(node)
    if node.get("class") != "CONSTANT" or node["value"].get("is_null"):
        raise _NotSupported("not a fixed value")
    return node["value"].get("value")


def _call(node: dict) -> tuple[str | None, list]:
    node = _peel(node)
    if node.get("class") != "FUNCTION":
        return None, []
    return node["function_name"].lower(), node.get("children", [])


def _time_group(node: dict, dates: list) -> tuple[str, str] | None:
    """(date column, grain) for a date column or date_trunc / strftime / year() around one."""
    col = _column(node)
    if col:
        return (col, "day") if col in dates else None
    name, args = _call(node)
    if name in ("date_trunc", "datetrunc", "date_part", "datepart") and len(args) == 2:
        grain, inner = str(_constant(args[0])).lower(), _time_group(args[1], dates)
        # Only the year on its own is a point in time; "month 3" mixes all years together
        if inner and grain in analytics.GRAINS and (name.startswith("date_t") or grain == "year"):
            return inner[0], grain
    elif name == "year" and len(args) == 1:
        inner = _time_group(args[0], dates)
        return (inner[0], "year") if inner else None
    elif name == "strftime" and len(args) == 2:
        expr, fmt = (args[1], args[0]) if _peel(args[0]).get("class") == "CONSTANT" else args
        inner, grain = _time_group(expr, dates), TIME_FORMATS.get(_constant(fmt))
        if inner and grain:
            return inner[0], inner[1] if inner[1] != "day" else grain
    return None


def _measure(node: dict) -> tuple[str, str | None, int | None] | None:
    """(agg, column, decimals it was rounded to) for SUM(x), ROUND(AVG(x), 2), COUNT(*)..."""
    node = _peel(node)
    name, args = _call(node)
    if name == "round" and args:
        inner = _measure(args[0])
        return (*inner[:2], int(_constant(args[1])) if len(args) > 1 else 0) if inner else None
    if node.get("distinct") or node.get("filter"):
        raise _NotSupported("distinct or filtered aggregate")
    if name == "count_star" or (name == "count" and not args):
        return "count", None, None
    if name == "count" or name in SQL_AGGS:
        col = _column(args[0]) if len(args) == 1 else None
        if not col:
            raise _NotSupported("aggregate of an expression")
        return SQL_AGGS.get(name, "count"), col, None
    return None


# ---------------------------------------------------------------- WHERE -> global filters
class _Filters:
    def __init__(self, df, dates, dimensions):
        self.df, self.dates, self.dimensions = df, dates, dimensions
        self.date_column, self.start, self.end = None, None, None
        self.categories: dict[str, list] = {}
        self.not_null: list[str] = []

    def _range(self, column, start=None, end=None):
        if self.date_column not in (None, column):
            raise _NotSupported("two date columns")
        self.date_column = column
        if start is not None:
            self.start = max(start, self.start) if self.start is not None else start
        if end is not None:
            self.end = min(end, self.end) if self.end is not None else end

    def _keep(self, column, matches):
        if column not in self.dimensions:
            raise _NotSupported("filter on a column without a category filter")
        present = self.categories.get(column) or sorted(analytics.value_labels(self.df[column]).unique())
        kept = [v for v in present if v != "(blank)" and matches(v)]
        if not kept:
            raise _NotSupported("no matching value")
        self.categories[column] = kept

    def _text_column(self, node):
        """(column, case-insensitive?) for col, lower(col), upper(col), trim(col)."""
        folded = False
        name, args = _call(node)
        while name in ("lower", "upper", "trim") and len(args) == 1:
            folded, node = True, args[0]
            name, args = _call(node)
        return _column(node), folded

    def add(self, node: dict):
        kind = node.get("type")
        if kind == "CONJUNCTION_AND":
            for child in node["children"]:
                self.add(child)
        elif kind == "OPERATOR_IS_NOT_NULL":
            column = _column(node["children"][0])
            if column not in self.df.columns:
                raise _NotSupported("IS NOT NULL on an expression")
            self.not_null.append(column)
        elif kind == "COMPARE_BETWEEN":
            self._compare("COMPARE_GREATERTHANOREQUALTO", node["input"], node["lower"])
            self._compare("COMPARE_LESSTHANOREQUALTO", node["input"], node["upper"])
        elif kind == "COMPARE_IN":
            column, folded = self._text_column(node["children"][0])
            self._in(column, folded, [_constant(c) for c in node["children"][1:]])
        elif node.get("class") == "COMPARISON":
            self._compare(kind, node["left"], node["right"])
        elif node.get("function_name") in ("~~", "~~*"):  # LIKE, ILIKE
            column, folded = self._text_column(node["children"][0])
            pattern = "".join({"%": ".*", "_": "."}.get(ch, re.escape(ch)) for ch in str(_constant(node["children"][1])))
            flags = re.DOTALL | (re.IGNORECASE if folded or node["function_name"] == "~~*" else 0)
            self._keep(column, lambda v: re.fullmatch(pattern, v, flags))
        else:
            raise _NotSupported(f"filter {kind}")

    def _in(self, column, folded, values):
        wanted = {str(v).lower() if folded else str(v) for v in values}
        self._keep(column, lambda v: (v.lower() if folded else v) in wanted)

    def _compare(self, kind, left, right):
        time = _time_group(left, self.dates)
        if not time:
            if kind != "COMPARE_EQUAL":
                raise _NotSupported("comparison on a non-date column")
            column, folded = self._text_column(left)
            return self._in(column, folded, [_constant(right)])
        column, grain = time
        day = pd.Timestamp(str(_constant(right)))
        if kind == "COMPARE_EQUAL":
            period = day.to_period(analytics.GRAINS[grain])
            return self._range(column, period.start_time.normalize(), period.end_time.normalize())
        if grain != "day" or day != day.normalize():
            raise _NotSupported("range on a grouped date")
        one = pd.Timedelta(days=1)
        if kind == "COMPARE_GREATERTHANOREQUALTO":
            self._range(column, start=day)
        elif kind == "COMPARE_GREATERTHAN":
            self._range(column, start=day + one)
        elif kind == "COMPARE_LESSTHANOREQUALTO":
            self._range(column, end=day)
        elif kind == "COMPARE_LESSTHAN":
            self._range(column, end=day - one)
        else:
            raise _NotSupported(f"comparison {kind}")

    def result(self) -> dict | None:
        out = {}
        if self.date_column:
            day = lambda d: None if d is None else d.strftime("%Y-%m-%d")
            out = {"date_column": self.date_column, "start": day(self.start), "end": day(self.end)}
        if self.categories:
            out["categories"] = self.categories
        return out or None


# ---------------------------------------------------------------- checking against the answer
def _label(value, grain: str | None) -> str:
    if value is None or pd.isna(value):
        return "(blank)"
    if grain:
        return analytics.period_label(pd.Timestamp(str(value)).to_period(analytics.GRAINS[grain]), grain)
    return str(value)


def _same_numbers(result: pd.DataFrame, x: int, y: int, by: int | None, explore: dict, decimals, limited: bool) -> bool:
    """Every number in the answer is in Explore's result and, unless the query had a LIMIT, the other way round."""
    names = {s["key"]: s["name"] for s in explore["series"]}
    theirs = {(str(row["x"]), names[key] if by is not None else ""): row[key]
              for row in explore["data"] for key in names if row.get(key) is not None}
    folded = bool(explore["truncated"]) or (by is not None and "Other" in names.values())
    tolerance = 1e-4 + (0.5 * 10 ** -decimals if decimals is not None else 0)
    seen = set()
    for row in result.itertuples(index=False, name=None):
        if row[y] is None or pd.isna(row[y]):
            continue
        key = (_label(row[x], explore["grain"]), _label(row[by], None) if by is not None else "")
        if key in seen:
            return False
        seen.add(key)
        if key not in theirs:
            # Explore shows the largest groups and folds the rest into "Other"
            if folded and not limited:
                continue
            return False
        if not math.isclose(theirs[key], float(row[y]), rel_tol=1e-6, abs_tol=tolerance):
            return False
    extra = [k for k, v in theirs.items() if k not in seen and "Other" not in k and v]
    return bool(seen) and (not extra or (limited and explore["x_kind"] != "time"))


# ---------------------------------------------------------------- entry point
def _settings(ds, sql: str, result: pd.DataFrame, chart: dict) -> dict:
    if chart.get("type") not in ("bar", "line", "area", "scatter") or len(chart.get("y") or []) != 1:
        raise _NotSupported("not a chart of one value")
    roles = ds.profile.get("roles", {})
    metrics, dimensions, dates = roles.get("metrics", []), roles.get("dimensions", []), ds.date_columns

    node = _parse(sql)
    source = node.get("from_table", {})
    modifiers = {m["type"] for m in node.get("modifiers", [])}
    if node.get("type") != "SELECT_NODE" or source.get("type") != "BASE_TABLE" or source.get("table_name", "").lower() != TABLE \
            or any(node.get(k) for k in ("having", "qualify", "sample")) or (node.get("cte_map") or {}).get("map") \
            or not modifiers <= {"ORDER_MODIFIER", "LIMIT_MODIFIER"}:
        raise _NotSupported("not a plain SELECT")
    items, columns = node["select_list"], list(result.columns)
    if len(items) != len(columns):
        raise _NotSupported("SELECT *")
    xi, yi = columns.index(chart["x"]), columns.index(chart["y"][0])

    where = _Filters(ds.df, dates, dimensions)
    if node.get("where_clause"):
        where.add(node["where_clause"])
    filters = where.result()
    limited = "LIMIT_MODIFIER" in modifiers
    found = {"chart_type": chart["type"], "agg": "sum", "breakdown": None, "grain": None, "filters": filters}

    if chart["type"] == "scatter":
        x, y = _column(items[xi]), _column(items[yi])
        if node.get("group_expressions") or x not in metrics or y not in metrics or (limited and "ORDER_MODIFIER" in modifiers) \
                or any(c not in (x, y) and ds.df[c].isna().any() for c in where.not_null):
            raise _NotSupported("not raw points")
        return {**found, "x": x, "y": y}

    measure = _measure(items[yi])
    if not measure:
        raise _NotSupported("value is not an aggregate")
    agg, y, decimals = measure
    if agg == "count":
        if y and (y not in ds.df.columns or ds.df[y].isna().any()):
            raise _NotSupported("counts only filled-in values")
        y = None
    elif y not in metrics:
        raise _NotSupported("value is not a metric")

    time = _time_group(items[xi], dates)
    x, grain = time if time else (_column(items[xi]), None)
    if not time and x not in dimensions:
        raise _NotSupported("x is not a date or category")
    groups = [i for i, item in enumerate(items) if i not in (xi, yi) and not _measure(item)]
    breakdown = _column(items[groups[0]]) if groups else None
    if len(groups) > 1 or (groups and breakdown not in dimensions):
        raise _NotSupported("too many groupings")

    explore = analytics.aggregate(analytics.apply_filters(ds.df, dates, filters), dates, x, y, agg, breakdown, grain,
                                  chart["type"], MAX_GROUPS)
    if not _same_numbers(result, xi, yi, groups[0] if groups else None, explore, decimals, limited):
        raise _NotSupported("Explore's numbers differ")
    return {**found, "x": x, "y": y, "agg": agg, "breakdown": breakdown, "grain": grain}


def explore_settings(ds, sql: str, result: pd.DataFrame, chart: dict) -> dict | None:
    """Explore settings {chart_type, x, y, agg, breakdown, grain, filters} that redraw this chat chart, or None.

    It's an extra on top of the answer, so nothing that goes wrong here may break the chat."""
    try:
        return _settings(ds, sql, result, chart)
    except _NotSupported:
        return None
    except Exception as e:
        print(f"Explore settings skipped: {type(e).__name__}: {e}")
        return None
