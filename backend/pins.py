# backend/pins.py
# Charts pinned to the Overview. A pin stores how to draw a chart, not its numbers, so it is recalculated
# from the current rows (and follows the filter bar) every time the Overview opens.
#   explore  -> the settings of the Explore page
#   sql      -> the read-only query behind an Ask AI chart, run in the same sandbox as the chat
#   forecast -> the settings of an Ask AI forecast
import re
import uuid

from fastapi import HTTPException

import analytics
from chatbot import MAX_ROWS_RETURNED, looks_like_time, run_readonly_sql
from data_utils import is_numeric, records

MAX_PINS = 12


def _own(pin: dict) -> dict:
    return {k: v for k, v in pin.items() if k not in ("id", "title")}


def draw(ds, pin: dict, df, filters: dict | None) -> dict:
    """The chart's current data. `df` is already narrowed by the filter bar (`filters`); a pin's own filters come on top."""
    if pin["kind"] == "sql":
        try:
            result = run_readonly_sql(df, pin["sql"])
        except Exception as e:
            print(f"Pinned query failed: {e}")
            raise HTTPException(status_code=400, detail="The query behind this chart no longer works with this dataset's columns.")
        x, y = pin["chart"]["x"], pin["chart"]["y"]
        if any(c not in result.columns for c in (x, *y)):
            raise HTTPException(status_code=400, detail="The query behind this chart doesn't return the columns it needs.")
        return {"columns": list(result.columns), "data": records(result.head(MAX_ROWS_RETURNED)), "row_count": int(len(result)),
                "x_kind": "time" if looks_like_time(result[x]) else "category",
                "numeric": all(is_numeric(result[c]) for c in y)}

    own = pin.get("filters")
    df = analytics.apply_filters(df, ds.date_columns, own)
    date_col = pin["x"] if pin["kind"] == "explore" else pin["date_column"]
    last_date = None
    if date_col in ds.date_columns:
        ends = [analytics.data_end(ds.df, date_col, f) for f in (filters, own)]
        last_date = min((e for e in ends if e is not None), default=None)
    if pin["kind"] == "forecast":
        return {"forecast": analytics.forecast(df, ds.date_columns, date_col, pin["metric"], pin["agg"], pin["horizon"],
                                               pin["grain"], last_date=last_date)}
    return {"result": analytics.aggregate(df, ds.date_columns, pin["x"], pin["y"], pin["agg"], pin["breakdown"] or None, pin["grain"],
                                          pin["chart_type"], max(3, min(pin["limit"], 50)), last_date=last_date)}


def add(ds, spec: dict) -> list:
    """The dataset's pins with this chart added. Pinning the same chart twice keeps one."""
    if any(_own(p) == _own(spec) for p in ds.pins):
        return ds.pins
    if len(ds.pins) >= MAX_PINS:
        raise HTTPException(status_code=400, detail=f"You can pin up to {MAX_PINS} charts. Unpin one on the Overview first.")
    drawn = draw(ds, spec, ds.df, None)  # a chart that can't be drawn isn't pinned
    if not drawn.pop("numeric", True):
        raise HTTPException(status_code=400, detail="Only number columns can be drawn as chart values.")
    return [*ds.pins, {**spec, "id": uuid.uuid4().hex[:8]}]


def draw_all(ds, df, filters: dict | None) -> list:
    """Every pin with its data, or with an `error` when it can't be drawn any more (e.g. a column was deleted)."""
    out = []
    for pin in ds.pins:
        try:
            drawn = draw(ds, pin, df, filters)
            drawn.pop("numeric", None)  # only matters when pinning
            out.append({"id": pin["id"], "error": None, **drawn})
        except HTTPException as e:
            out.append({"id": pin["id"], "error": e.detail})
    return out


def _rename_in_sql(sql: str, old: str, new: str) -> str:
    """Rename a column in a query, leaving 'text values' and functions such as year(...) alone."""
    name = re.compile(rf"\b{re.escape(old)}\b(?!\s*\()", re.IGNORECASE)
    parts = re.split(r"('(?:[^']|'')*')", sql)
    return "".join(p if i % 2 else name.sub(new, p) for i, p in enumerate(parts))


def rename(pins: list, old: str, new: str) -> list:
    """Follow a column rename."""
    def swap(c):
        return new if isinstance(c, str) and c.lower() == old.lower() else c

    out = []
    for pin in pins:
        pin = {**pin}
        for key in ("x", "y", "breakdown", "date_column", "metric"):
            if key in pin:
                pin[key] = swap(pin[key])
        if pin.get("filters"):
            f = pin["filters"]
            pin["filters"] = {**f, "date_column": swap(f.get("date_column")),
                              "categories": {swap(c): v for c, v in (f.get("categories") or {}).items()}}
        if pin["kind"] == "sql":
            pin["sql"] = _rename_in_sql(pin["sql"], old, new)
            pin["chart"] = {**pin["chart"], "x": swap(pin["chart"]["x"]), "y": [swap(c) for c in pin["chart"]["y"]]}
        title = re.sub(rf"\b{re.escape(old.replace('_', ' '))}\b", new.replace("_", " "), pin["title"], flags=re.IGNORECASE)
        pin["title"] = title[:1].upper() + title[1:]
        out.append(pin)
    return out
