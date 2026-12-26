# backend/studio.py
# Statistical regression ("what drives the metric") and AutoML with a what-if simulator.
import traceback
import warnings

import numpy as np
import pandas as pd
import statsmodels.api as sm
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
from sklearn.ensemble import (
    HistGradientBoostingClassifier, HistGradientBoostingRegressor, RandomForestClassifier, RandomForestRegressor,
)
from sklearn.linear_model import LogisticRegression, Ridge
from sklearn.metrics import (
    accuracy_score, f1_score, mean_absolute_error, mean_squared_error, precision_score, r2_score, recall_score,
)
from sklearn.model_selection import train_test_split
from sklearn.pipeline import make_pipeline
from sklearn.preprocessing import StandardScaler

import llm
import store
from data_utils import is_id_like, is_numeric, json_safe, pick_default_target, usable_feature_columns
from language import Lang

router = APIRouter()


class TargetRequest(BaseModel):
    target: str | None = None
    exclude: list[str] = []


class PredictionRequest(BaseModel):
    inputs: dict = {}
    model_name: str | None = None


def resolve_target(ds: store.Dataset, target: str | None) -> str:
    if target:
        if target not in ds.df.columns:
            raise HTTPException(status_code=400, detail=f"Column '{target}' not found.")
        return target
    target = pick_default_target(ds.df, ds.date_columns)
    if target is None:
        raise HTTPException(status_code=400, detail="No numeric column found. Please choose a target column.")
    return target


def _impute(frame: pd.DataFrame, cols: list) -> pd.DataFrame:
    for col in cols:
        if is_numeric(frame[col]):
            frame[col] = frame[col].fillna(frame[col].median())
        else:
            mode = frame[col].mode()
            frame[col] = frame[col].fillna(mode.iloc[0] if not mode.empty else "Unknown").astype(str)
    return frame


# ====================================================================== regression
@router.post("/api/datasets/{dataset_id}/regression")
def run_regression(dataset_id: str, req: TargetRequest, lang: Lang):
    ds = store.get(dataset_id)
    df = ds.df
    target = resolve_target(ds, req.target)
    if not is_numeric(df[target]):
        raise HTTPException(status_code=400, detail=f"'{target}' must be numeric for regression.")
    features = [f for f in usable_feature_columns(df, target, ds.date_columns) if f not in req.exclude]
    if not features:
        raise HTTPException(status_code=400, detail="No usable feature columns found.")

    try:
        frame = _impute(df[features + [target]].dropna(subset=[target]).copy(), features)
        encoded = pd.get_dummies(frame, drop_first=True, dtype=int)
        y = encoded[target].astype(float)
        X = encoded.drop(columns=[target]).astype(float)
        X = X.loc[:, X.nunique() > 1]
        if X.shape[1] == 0:
            raise HTTPException(status_code=400, detail="No usable feature columns found.")
        if X.shape[1] >= len(X) - 1:
            raise HTTPException(status_code=400, detail=f"Not enough rows ({len(X)}) for {X.shape[1]} features.")

        corr = {k: v for k, v in X.apply(lambda c: c.corr(y)).to_dict().items() if pd.notna(v)}
        corr = dict(sorted(corr.items(), key=lambda kv: abs(kv[1]), reverse=True))
        if not corr:
            raise HTTPException(status_code=400, detail="Could not compute correlations for this target.")

        with warnings.catch_warnings():
            warnings.simplefilter("ignore")
            full = sm.OLS(y, sm.add_constant(X)).fit()
            significant = [f for f, p in full.pvalues.items() if f != "const" and p < 0.05]
            final = sm.OLS(y, sm.add_constant(X[significant])).fit() if significant else None

        # Standardised effect: change in target for a one-std change in the feature
        effects = []
        source = final if final is not None else full
        for f, coef in source.params.items():
            if f == "const":
                continue
            effects.append({
                "feature": f, "coefficient": float(coef), "p_value": float(source.pvalues[f]),
                "effect_per_std": float(coef * X[f].std()),
                "significant": f in significant,
            })
        effects.sort(key=lambda e: abs(e["effect_per_std"]), reverse=True)

        result = {
            "target": target,
            "rows": int(len(X)),
            "correlations": [{"feature": k, "r": float(v)} for k, v in list(corr.items())[:15]],
            "baseline": {"r_squared": full.rsquared, "adj_r_squared": full.rsquared_adj, "features": int(X.shape[1])},
            "final": {"r_squared": final.rsquared, "adj_r_squared": final.rsquared_adj, "features": len(significant)} if final is not None else None,
            "effects": effects[:15],
            "dropped": [f for f in X.columns if f not in significant],
        }
        facts = {"target": target, "r_squared": result["final"]["r_squared"] if result["final"] else full.rsquared,
                 "top_effects": [{k: e[k] for k in ("feature", "effect_per_std", "significant")} for e in effects[:5]]}
        result["interpretation"] = llm.ask(
            f"You are a business statistician. Explain these regression results for '{target}' in 3 short paragraphs "
            f"(model fit in plain words, the main drivers and their direction, 2 concrete actions). "
            f"Effects are the change in the target for a one-standard-deviation change in the feature. "
            f"Do not invent numbers. Facts: {facts}",
            fallback=None, lang=lang,
        )
        return json_safe(result)
    except HTTPException:
        raise
    except Exception as e:
        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail=str(e))


# ====================================================================== AutoML
@router.post("/api/datasets/{dataset_id}/ml/train")
def train(dataset_id: str, req: TargetRequest, lang: Lang):
    ds = store.get(dataset_id)
    df = ds.df
    target = resolve_target(ds, req.target)
    try:
        frame = df.dropna(subset=[target]).copy()
        features = [f for f in usable_feature_columns(frame, target, ds.date_columns) if f not in req.exclude]
        if not features:
            raise HTTPException(status_code=400, detail="No usable feature columns found to train on.")

        specs = {}
        for col in features:
            s = frame[col]
            if is_numeric(s):
                specs[col] = {"type": "numeric", "min": float(s.min()), "max": float(s.max()),
                              "median": float(s.median()), "mean": float(s.mean())}
            else:
                mode = s.mode()
                specs[col] = {"type": "categorical", "categories": sorted(str(x) for x in s.dropna().unique()),
                              "mode": str(mode.iloc[0]) if not mode.empty else "Unknown"}
        frame = _impute(frame, features)

        is_classification = not is_numeric(frame[target]) or frame[target].nunique() <= 10
        y = frame[target].astype(str) if is_classification else frame[target].astype(float)
        if is_classification and y.nunique() < 2:
            raise HTTPException(status_code=400, detail=f"'{target}' has only one value; nothing to predict.")
        X = pd.get_dummies(frame[features], dtype=int, prefix_sep="=")
        columns = list(X.columns)

        stratify = y if is_classification and y.value_counts().min() >= 2 else None
        X_train, X_test, y_train, y_test = train_test_split(X, y, test_size=0.2, random_state=42, stratify=stratify)

        if is_classification:
            candidates = {
                "logistic": ("Logistic regression", make_pipeline(StandardScaler(), LogisticRegression(max_iter=2000))),
                "random_forest": ("Random forest", RandomForestClassifier(n_estimators=150, max_depth=8, random_state=42, n_jobs=2)),
                "gradient_boosting": ("Gradient boosting", HistGradientBoostingClassifier(random_state=42)),
            }
        else:
            candidates = {
                "ridge": ("Ridge regression", make_pipeline(StandardScaler(), Ridge(alpha=1.0))),
                "random_forest": ("Random forest", RandomForestRegressor(n_estimators=150, max_depth=8, random_state=42, n_jobs=2)),
                "gradient_boosting": ("Gradient boosting", HistGradientBoostingRegressor(random_state=42)),
            }

        leaderboard, models = [], {}
        for key, (label, model) in candidates.items():
            model.fit(X_train, y_train)
            pred = model.predict(X_test)
            if is_classification:
                score = accuracy_score(y_test, pred)
                metrics = {"accuracy": score,
                           "precision": precision_score(y_test, pred, average="weighted", zero_division=0),
                           "recall": recall_score(y_test, pred, average="weighted", zero_division=0),
                           "f1": f1_score(y_test, pred, average="weighted", zero_division=0)}
            else:
                score = r2_score(y_test, pred)
                metrics = {"r_squared": score, "mae": mean_absolute_error(y_test, pred),
                           "rmse": float(np.sqrt(mean_squared_error(y_test, pred)))}
            leaderboard.append({"name": key, "label": label, "score": float(score),
                                "metric": "Accuracy" if is_classification else "R²", "metrics": metrics})
            models[key] = model
        leaderboard.sort(key=lambda m: m["score"], reverse=True)
        best = leaderboard[0]["name"]

        # Permutation importance on the held-out set, folded back to source columns
        from sklearn.inspection import permutation_importance
        sample = X_test if len(X_test) <= 2000 else X_test.sample(2000, random_state=0)
        perm = permutation_importance(models[best], sample, y_test.loc[sample.index], n_repeats=5, random_state=0)
        importance = {}
        for col, value in zip(columns, perm.importances_mean):
            parent = col.split("=", 1)[0]
            importance[parent] = importance.get(parent, 0.0) + max(float(value), 0.0)
        total = sum(importance.values())
        importances = sorted(
            ({"feature": k, "importance": (v / total * 100) if total else 100 / len(importance)} for k, v in importance.items()),
            key=lambda d: d["importance"], reverse=True)

        ds.ml = {"models": models, "columns": columns, "specs": specs, "target": target,
                 "task": "classification" if is_classification else "regression", "best": best}

        top_features = [{"name": f["feature"], **specs[f["feature"]]} for f in importances[:6] if f["feature"] in specs]
        # One input carrying most of the signal often means it is derived from the target (leakage)
        dominant = importances[0] if importances and importances[0]["importance"] >= 60 else None
        result = {
            "task": ds.ml["task"], "target": target, "rows": int(len(frame)),
            "leaderboard": leaderboard, "best": best,
            "importances": importances[:12], "simulator": top_features,
            "classes": sorted(y.unique().tolist()) if is_classification else None,
            "targets": [c for c in df.columns if not is_id_like(df, c) and c not in ds.date_columns],
            "features": features,
            "excluded": [f for f in req.exclude if f in df.columns],
            "leakage_warning": {"feature": dominant["feature"], "importance": dominant["importance"]} if dominant else None,
        }
        result["interpretation"] = llm.ask(
            f"You are a data scientist explaining results to a business user. For predicting '{target}' "
            f"({ds.ml['task']}), the leaderboard is {[(m['label'], round(m['score'], 3)) for m in leaderboard]} "
            f"and the most important inputs are {[(f['feature'], round(f['importance'], 1)) for f in importances[:5]]} (% of importance). "
            f"Models were scored once on a random 20% hold-out (no cross-validation). "
            + (f"Note: '{dominant['feature']}' carries {dominant['importance']:.0f}% of the importance; if it is only known after "
               f"'{target}' (for example calculated from it), the score is inflated - say so. " if dominant else "")
            + "In 2 short paragraphs: how trustworthy the best model is, and what the key inputs suggest. Do not invent numbers.",
            fallback=None, lang=lang,
        )
        return json_safe(result)
    except HTTPException:
        raise
    except Exception as e:
        print(traceback.format_exc())
        raise HTTPException(status_code=500, detail=str(e))


@router.post("/api/datasets/{dataset_id}/ml/predict")
def predict(dataset_id: str, req: PredictionRequest):
    ds = store.get(dataset_id)
    if not ds.ml:
        raise HTTPException(status_code=400, detail="Train a model first.")
    ml = ds.ml
    name = req.model_name if req.model_name in ml["models"] else ml["best"]
    row = {}
    for col, spec in ml["specs"].items():
        val = req.inputs.get(col)
        if val is None or val == "":
            val = spec["median"] if spec["type"] == "numeric" else spec["mode"]
        try:
            row[col] = [float(val)] if spec["type"] == "numeric" else [str(val)]
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail=f"'{col}' must be a number.")
    X = pd.get_dummies(pd.DataFrame(row), dtype=int, prefix_sep="=").reindex(columns=ml["columns"], fill_value=0)
    model = ml["models"][name]
    pred = model.predict(X)[0]
    out = {"model": name, "prediction": float(pred) if ml["task"] == "regression" else str(pred)}
    if ml["task"] == "classification" and hasattr(model, "predict_proba"):
        proba = model.predict_proba(X)[0]
        out["probabilities"] = {str(c): float(p) for c, p in zip(model.classes_, proba)}
    return json_safe(out)
