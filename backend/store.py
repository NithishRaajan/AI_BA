# backend/store.py
# Per-upload dataset registry. Each upload gets its own id and is persisted as
# Parquet + a small JSON metadata file, so restarts and multiple users don't
# overwrite each other's data.
import json
import os
import threading
import uuid
from dataclasses import dataclass, field
from datetime import datetime, timezone

import pandas as pd
from fastapi import HTTPException

import config
from data_utils import json_safe


@dataclass
class Dataset:
    id: str
    name: str
    df: pd.DataFrame
    date_columns: list
    created_at: str
    profile: dict
    insight: str | None = None
    # Column roles the user picked on the Data page: {column: role}
    role_overrides: dict = field(default_factory=dict)
    # Versions made by cleaning fixes: the dataset they came from, a version number and the fixes applied so far
    parent_id: str | None = None
    version: int = 1
    fixes: list = field(default_factory=list)
    # Custom metrics (calculated columns): [{"name", "formula", "columns"}], in the order they were defined
    metrics: list = field(default_factory=list)
    # Charts pinned to the Overview (see pins.py), oldest first
    pins: list = field(default_factory=list)
    # Overview texts in other languages than English (see main.localized): {language: {"made_from", "insights", "insight"}}
    texts: dict = field(default_factory=dict)
    # Trained AutoML state (not persisted)
    ml: dict = field(default_factory=dict)

    def summary(self) -> dict:
        return {
            "id": self.id,
            "name": self.name,
            "created_at": self.created_at,
            "rows": int(len(self.df)),
            "columns": int(len(self.df.columns)),
            "parent_id": self.parent_id,
            "version": self.version,
            "fixes": self.fixes,
            "metrics": self.metrics,
            "pins": self.pins,
        }


_lock = threading.Lock()
_cache: dict[str, Dataset] = {}


def _paths(dataset_id: str):
    return (
        os.path.join(config.DATA_DIR, f"{dataset_id}.parquet"),
        os.path.join(config.DATA_DIR, f"{dataset_id}.json"),
    )


def _valid_id(dataset_id: str) -> bool:
    return len(dataset_id) == 12 and all(c in "0123456789abcdef" for c in dataset_id)


def create(name: str, df: pd.DataFrame, date_columns: list, profile: dict, insight: str | None, **extra) -> Dataset:
    ds = Dataset(
        id=uuid.uuid4().hex[:12],
        name=name,
        df=df,
        date_columns=list(date_columns),
        created_at=datetime.now(timezone.utc).isoformat(timespec="seconds"),
        profile=profile,
        insight=insight,
        **extra,
    )
    save(ds)
    return ds


def save(ds: Dataset, rows: bool = True) -> None:
    """Write the dataset to disk and refresh the cache. `rows=False` writes only the metadata, when no value changed."""
    os.makedirs(config.DATA_DIR, exist_ok=True)
    parquet_path, meta_path = _paths(ds.id)
    if rows:
        ds.df.to_parquet(parquet_path, index=False)
    with open(meta_path, "w", encoding="utf-8") as f:
        json.dump(json_safe({
            "name": ds.name,
            "date_columns": ds.date_columns,
            "created_at": ds.created_at,
            "profile": ds.profile,
            "insight": ds.insight,
            "role_overrides": ds.role_overrides,
            "parent_id": ds.parent_id,
            "version": ds.version,
            "fixes": ds.fixes,
            "metrics": ds.metrics,
            "pins": ds.pins,
            "texts": ds.texts,
        }), f)
    with _lock:
        _cache[ds.id] = ds


def get(dataset_id: str) -> Dataset:
    if not _valid_id(dataset_id):
        raise HTTPException(status_code=404, detail="Dataset not found.")
    with _lock:
        if dataset_id in _cache:
            return _cache[dataset_id]
    parquet_path, meta_path = _paths(dataset_id)
    if not (os.path.exists(parquet_path) and os.path.exists(meta_path)):
        raise HTTPException(status_code=404, detail="Dataset not found. Please upload it again.")
    with open(meta_path, encoding="utf-8") as f:
        meta = json.load(f)
    df = pd.read_parquet(parquet_path)
    ds = Dataset(
        id=dataset_id,
        name=meta.get("name", "dataset"),
        df=df,
        date_columns=meta.get("date_columns", []),
        created_at=meta.get("created_at", ""),
        profile=meta.get("profile", {}),
        insight=meta.get("insight"),
        role_overrides=meta.get("role_overrides", {}),
        parent_id=meta.get("parent_id"),
        version=meta.get("version", 1),
        fixes=meta.get("fixes", []),
        metrics=meta.get("metrics", []),
        pins=meta.get("pins", []),
        texts=meta.get("texts", {}),
    )
    with _lock:
        _cache[dataset_id] = ds
    return ds


def list_all() -> list:
    if not os.path.isdir(config.DATA_DIR):
        return []
    items = []
    for fname in os.listdir(config.DATA_DIR):
        if not fname.endswith(".json"):
            continue
        dataset_id = fname[:-5]
        try:
            with open(os.path.join(config.DATA_DIR, fname), encoding="utf-8") as f:
                meta = json.load(f)
            kpis = {k["label"]: k["value"] for k in meta.get("profile", {}).get("kpis", [])}
            items.append({
                "id": dataset_id,
                "name": meta.get("name", "dataset"),
                "created_at": meta.get("created_at", ""),
                "rows": kpis.get("Rows"),
                "columns": kpis.get("Columns"),
                "health_score": meta.get("profile", {}).get("health_score"),
                "version": meta.get("version", 1),
            })
        except (OSError, ValueError):
            continue
    return sorted(items, key=lambda d: d["created_at"], reverse=True)


def delete(dataset_id: str) -> None:
    get(dataset_id)  # 404 if unknown
    with _lock:
        _cache.pop(dataset_id, None)
    for path in _paths(dataset_id):
        if os.path.exists(path):
            os.remove(path)
