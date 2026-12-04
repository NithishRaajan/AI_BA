# Unit tests for upload cleaning and column-role detection (no API, no LLM).
import numpy as np
import pandas as pd
import pytest
from fastapi import HTTPException

import profiling
from data_utils import column_role, is_id_like, looks_like_date


def test_clean_sanitizes_names_and_detects_dates():
    raw = pd.DataFrame({
        "Order Date": ["05/01/2024", "06/01/2024", "07/01/2024"],
        "Sales ($)": [1.0, 2.0, 3.0],
        "Region": ["North", "South", "East"],
    })
    df, dates, dups, _ = profiling.clean(raw)
    assert list(df.columns) == ["order_date", "sales", "region"]
    assert dates == ["order_date"]
    assert pd.api.types.is_datetime64_any_dtype(df["order_date"])
    assert dups == 0


def test_numbers_and_codes_are_not_dates():
    assert not looks_like_date(pd.Series([20240101, 20240102, 20240103]))
    assert not looks_like_date(pd.Series(["A-1", "B-2", "C-3"]))
    assert looks_like_date(pd.Series(["2024-01-05", "5 Jan 2024", "2024/01/07"]))


def test_clean_keeps_missing_values_missing():
    raw = pd.DataFrame({"sales": [1.0, np.nan, 3.0, 4.0], "region": ["North", "  ", None, "South "]})
    df, _, _, nulls = profiling.clean(raw)
    assert df["sales"].isna().sum() == 1  # not filled with a median or zero
    assert df["sales"].sum() == 8.0
    assert list(df["region"].isna()) == [False, True, True, False]  # blank text -> missing
    assert df["region"].dropna().tolist() == ["North", "South"]     # text trimmed
    assert nulls == {"sales": 1, "region": 2}


def test_clean_drops_empty_rows_columns_and_duplicates():
    raw = pd.DataFrame({
        "a": [1, 1, np.nan, 2],
        "b": ["x", "x", np.nan, "y"],
        "empty": [np.nan] * 4,
    })
    df, _, dups, _ = profiling.clean(raw)
    assert list(df.columns) == ["a", "b"]
    assert len(df) == 2 and dups == 1


def test_clean_rejects_empty_file():
    with pytest.raises(HTTPException):
        profiling.clean(pd.DataFrame())


def test_id_detection():
    n = 30
    df = pd.DataFrame({
        "order_id": [f"O{i}" for i in range(n)],
        "seq": list(range(1, n + 1)),
        "email": [f"user{i}@x.com" for i in range(n)],
        "units": [i % 7 for i in range(n)],
        "price": np.linspace(1.5, 99.5, n),
        "region": ["North", "South", "East"] * 10,
    })
    assert is_id_like(df, "order_id")       # by name
    assert is_id_like(df, "seq")            # consecutive integers
    assert is_id_like(df, "email")          # unique text per row
    assert not is_id_like(df, "units")
    assert not is_id_like(df, "price")      # unique floats are measurements, not ids
    assert column_role(df, "region") == "dimension"
    assert column_role(df, "price") == "metric"


def test_profile_roles_exclude_ids():
    n = 40
    raw = pd.DataFrame({
        "Order ID": [f"O{i}" for i in range(n)],
        "Date": pd.date_range("2025-01-01", periods=n, freq="D").strftime("%Y-%m-%d"),
        "Region": ["North", "South"] * 20,
        "Sales": np.linspace(10, 400, n),
    })
    df, dates, dups, nulls = profiling.clean(raw)
    profile = profiling.build_profile(df, dates, dups, nulls)
    roles = {c["name"]: c["role"] for c in profile["columns"]}
    assert roles == {"order_id": "id", "date": "date", "region": "dimension", "sales": "metric"}
    assert profile["roles"]["default_metric"] == "sales"
    assert profile["roles"]["metrics"] == ["sales"]
