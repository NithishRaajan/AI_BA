# Unit tests for the deterministic analytics engine (no API, no LLM).
# Run from the repo root:  venv/Scripts/python -m pytest backend/tests
import numpy as np
import pandas as pd
import pytest
from fastapi import HTTPException

import analytics


# ---------------------------------------------------------------- aggregate
def test_aggregate_category_sum_sorted_desc():
    df = pd.DataFrame({"region": ["North", "South", "North", "East"], "sales": [10.0, 50.0, 15.0, 5.0]})
    out = analytics.aggregate(df, [], "region", "sales", "sum")
    assert out["x_kind"] == "category"
    assert [d["x"] for d in out["data"]] == ["South", "North", "East"]
    assert [d["s0"] for d in out["data"]] == [50.0, 25.0, 5.0]
    assert out["series"] == [{"key": "s0", "name": "Total sales"}]
    assert out["truncated"] is None


def test_aggregate_count_needs_no_value_column():
    df = pd.DataFrame({"region": ["A", "A", "B"]})
    out = analytics.aggregate(df, [], "region", None, "count")
    assert {d["x"]: d["s0"] for d in out["data"]} == {"A": 2.0, "B": 1.0}
    assert out["series"][0]["name"] == "Count of rows"


def test_aggregate_missing_category_becomes_blank():
    df = pd.DataFrame({"region": ["A", None, None], "sales": [1.0, 2.0, 3.0]})
    out = analytics.aggregate(df, [], "region", "sales", "sum")
    assert {d["x"]: d["s0"] for d in out["data"]} == {"(blank)": 5.0, "A": 1.0}


def test_aggregate_time_fills_empty_months_with_zero():
    dates = pd.to_datetime(["2025-01-31", "2025-01-15", "2025-03-31"])
    df = pd.DataFrame({"day": dates, "sales": [1.0, 2.0, 4.0]})
    out = analytics.aggregate(df, ["day"], "day", "sales", "sum", grain="month")
    assert out["x_kind"] == "time" and out["grain"] == "month"
    assert [(d["x"], d["s0"]) for d in out["data"]] == [("2025-01", 3.0), ("2025-02", 0.0), ("2025-03", 4.0)]
    assert out["partial_last"] is None


def test_aggregate_time_mean_leaves_gaps_empty():
    dates = pd.to_datetime(["2025-01-31", "2025-03-31"])
    df = pd.DataFrame({"day": dates, "sales": [2.0, 4.0]})
    out = analytics.aggregate(df, ["day"], "day", "sales", "mean", grain="month")
    assert [d["s0"] for d in out["data"]] == [2.0, None, 4.0]


def test_aggregate_flags_partial_last_period():
    dates = pd.to_datetime(["2025-01-31", "2025-02-28", "2025-03-05"])
    df = pd.DataFrame({"day": dates, "sales": [1.0, 1.0, 1.0]})
    out = analytics.aggregate(df, ["day"], "day", "sales", "sum", grain="month")
    assert out["partial_last"] == "2025-03"


def test_aggregate_breakdown_folds_small_groups_into_other():
    groups = [f"g{i}" for i in range(8)]
    df = pd.DataFrame({"cat": ["x"] * 8, "grp": groups, "sales": [100.0 - i for i in range(8)]})
    out = analytics.aggregate(df, [], "cat", "sales", "sum", breakdown="grp")
    names = [s["name"] for s in out["series"]]
    assert names == ["g0", "g1", "g2", "g3", "g4", "g5", "Other"]
    row = out["data"][0]
    assert row["s6"] == 94.0 + 93.0  # g6 + g7 folded together


def test_aggregate_truncates_long_category_lists():
    df = pd.DataFrame({"name": [f"n{i:02d}" for i in range(25)], "sales": [float(i) for i in range(25)]})
    out = analytics.aggregate(df, [], "name", "sales", "sum", limit=20)
    assert out["truncated"] == {"shown": 20, "total": 25}
    assert len(out["data"]) == 21 and out["data"][-1] == {"x": "Other", "s0": 0.0 + 1 + 2 + 3 + 4}


def test_aggregate_rejects_text_value_column():
    df = pd.DataFrame({"region": ["A", "B"], "note": ["x", "y"]})
    with pytest.raises(HTTPException) as e:
        analytics.aggregate(df, [], "region", "note", "sum")
    assert e.value.status_code == 400


def test_aggregate_rejects_unknown_column():
    df = pd.DataFrame({"region": ["A"], "sales": [1.0]})
    with pytest.raises(HTTPException):
        analytics.aggregate(df, [], "nope", "sales", "sum")


def test_auto_grain_by_span():
    def span(days):
        start = pd.Timestamp("2020-01-01")
        return pd.Series([start, start + pd.Timedelta(days=days)])
    assert analytics.auto_grain(span(30)) == "day"
    assert analytics.auto_grain(span(150)) == "week"
    assert analytics.auto_grain(span(700)) == "month"
    assert analytics.auto_grain(span(3000)) == "quarter"
    assert analytics.auto_grain(span(8000)) == "year"
    assert analytics.auto_grain(pd.Series([pd.NaT, pd.NaT])) == "month"


# ---------------------------------------------------------------- forecast
def _monthly(n=36, start="2022-01-31"):
    dates = pd.date_range(start, periods=n, freq="ME")
    t = np.arange(n)
    sales = 100 + 2 * t + 15 * np.sin(2 * np.pi * t / 12)
    return pd.DataFrame({"day": dates, "sales": sales})


def test_forecast_shape_and_interval():
    out = analytics.forecast(_monthly(), ["day"], "day", "sales")
    assert out["grain"] == "month" and out["horizon"] == 6
    assert len(out["forecast"]) == 6
    assert len(out["rows"]) == 36 + 6
    assert out["forecast"][0]["x"] == "2025-01"
    for f in out["forecast"]:
        assert f["lower"] <= f["value"] <= f["upper"]
        assert np.isfinite(f["value"])
    assert out["backtest"] is not None and out["backtest"]["holdout"] >= 1
    assert out["partial_period_dropped"] is None
    # last history row also carries the forecast so the two lines connect
    assert out["rows"][35]["forecast"] == out["rows"][35]["actual"]


def test_forecast_follows_an_upward_trend():
    out = analytics.forecast(_monthly(), ["day"], "day", "sales", horizon=12)
    assert out["summary"]["next_total"] > out["summary"]["previous_total"]
    assert out["summary"]["compare_label"] == "same period last year"


def test_forecast_drops_partial_last_period():
    df = _monthly()
    df = pd.concat([df, pd.DataFrame({"day": [pd.Timestamp("2025-01-05")], "sales": [1.0]})], ignore_index=True)
    out = analytics.forecast(df, ["day"], "day", "sales")
    assert out["partial_period_dropped"] == "2025-01"
    assert out["forecast"][0]["x"] == "2025-01"


def test_forecast_never_negative_for_non_negative_data():
    df = _monthly()
    df["sales"] = np.linspace(50, 0, len(df))  # heading to zero
    out = analytics.forecast(df, ["day"], "day", "sales", horizon=12)
    assert all(f["lower"] >= 0 and f["value"] >= 0 for f in out["forecast"])


def test_forecast_needs_enough_history():
    with pytest.raises(HTTPException) as e:
        analytics.forecast(_monthly(n=4), ["day"], "day", "sales", grain="month")
    assert "at least 6" in e.value.detail


def test_forecast_rejects_non_date_column():
    with pytest.raises(HTTPException):
        analytics.forecast(_monthly(), [], "day", "sales")


# ---------------------------------------------------------------- drivers
def _two_months():
    return pd.DataFrame({
        "day": pd.to_datetime(["2025-01-31", "2025-01-31", "2025-02-28", "2025-02-28"]),
        "region": ["North", "South", "North", "South"],
        "sales": [100.0, 200.0, 110.0, 100.0],
    })


def test_drivers_finds_the_segment_that_moved():
    out = analytics.drivers(_two_months(), ["day"], ["region"], "sales", "day", grain="month")
    assert out["current"] == {"label": "2025-02", "value": 210.0}
    assert out["previous"] == {"label": "2025-01", "value": 300.0}
    assert out["change"] == -90.0
    assert out["change_pct"] == pytest.approx(-30.0)
    top = out["top_drivers"][0]
    assert (top["dimension"], top["value"], top["delta"]) == ("region", "South", -100.0)
    assert top["share_of_change"] == pytest.approx(100 / 90)
    assert out["skipped_partial_period"] is None


def test_drivers_count_mode():
    out = analytics.drivers(_two_months(), ["day"], ["region"], None, "day", agg="count", grain="month")
    assert out["change"] == 0.0 and out["metric"] is None


def test_drivers_skips_partial_latest_period():
    df = pd.concat([_two_months(), pd.DataFrame({"day": [pd.Timestamp("2025-03-05")], "region": ["North"],
                                                  "sales": [5.0]})], ignore_index=True)
    out = analytics.drivers(df, ["day"], ["region"], "sales", "day", grain="month")
    assert out["current"]["label"] == "2025-02"
    assert out["skipped_partial_period"] == "2025-03"


def test_drivers_needs_a_previous_period():
    df = _two_months().iloc[2:]
    with pytest.raises(HTTPException) as e:
        analytics.drivers(df, ["day"], ["region"], "sales", "day", grain="month")
    assert "Not enough history" in e.value.detail


def test_drivers_rejects_mean():
    with pytest.raises(HTTPException):
        analytics.drivers(_two_months(), ["day"], ["region"], "sales", "day", agg="mean")


# ---------------------------------------------------------------- anomalies
def _daily(values):
    return pd.Series(values, index=pd.period_range("2025-01-01", periods=len(values), freq="D"), dtype=float)


def test_find_anomalies_flags_spike_and_dip_on_a_trend():
    rng = np.random.default_rng(0)
    v = 100 + np.arange(60) * 2 + rng.normal(0, 5, 60)
    v[30], v[45] = 400, 10
    found = analytics.find_anomalies(_daily(v), "day")
    assert [(a["x"], a["direction"]) for a in found] == [("2025-01-31", "high"), ("2025-02-15", "low")]
    assert found[0]["expected"] == pytest.approx(160, rel=0.1)


def test_find_anomalies_ignores_smooth_trend_flat_series_and_short_history():
    assert analytics.find_anomalies(_daily(np.arange(60) ** 2 + 50.0), "day") == []
    assert analytics.find_anomalies(_daily([100.0] * 59 + [101.0]), "day") == []
    assert analytics.find_anomalies(_daily([1, 1, 1, 50, 1, 1, 1]), "day") == []


def test_aggregate_marks_anomalies_only_without_breakdown():
    days = pd.date_range("2025-01-01", periods=40, freq="D")
    df = pd.DataFrame({"d": days, "sales": [100.0] * 20 + [900.0] + [100.0] * 19, "g": ["a", "b"] * 20})
    df.loc[::3, "sales"] += 7  # a little noise
    out = analytics.aggregate(df, ["d"], "d", "sales", "sum", grain="day", chart_type="line")
    assert [a["x"] for a in out["anomalies"]] == ["2025-01-21"]
    assert analytics.aggregate(df, ["d"], "d", "sales", "sum", breakdown="g", grain="day")["anomalies"] == []
