# backend/studio.py
import sys
import os
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from fastapi import APIRouter, HTTPException
from fastapi.responses import JSONResponse
import pandas as pd
import numpy as np
import statsmodels.api as sm
import json
import traceback

import shared_state
from data_utils import json_safe, is_numeric, is_id_like, pick_default_target, usable_feature_columns

router = APIRouter()

def safe_json_response(data: dict) -> JSONResponse:
    """NaN / inf / numpy values -> valid JSON."""
    return JSONResponse(content=json_safe(data))

def resolve_target(df: pd.DataFrame, target_column: str | None) -> str:
    if target_column:
        if target_column not in df.columns:
            raise HTTPException(status_code=400, detail=f"Target column '{target_column}' not found in dataset.")
        return target_column
    target = pick_default_target(df, shared_state.date_columns)
    if target is None:
        raise HTTPException(status_code=400, detail="No numeric column found to analyse. Please choose a target column.")
    return target

def prepare_data_for_regression(df: pd.DataFrame, target: str):
    """Keeps usable features (no ids/dates/constants/huge category lists), fills gaps, dummy-encodes text."""
    if not is_numeric(df[target]):
        raise HTTPException(status_code=400, detail=f"Target '{target}' must be numeric for regression analysis.")
    features = usable_feature_columns(df, target, shared_state.date_columns)
    if not features:
        raise HTTPException(status_code=400, detail="No usable feature columns found for regression.")
    df_clean = df[features + [target]].copy().dropna(subset=[target])
    
    # Fill remaining NaNs in features with median (for numeric) or mode (for categorical)
    for col in features:
        if is_numeric(df_clean[col]):
            df_clean[col] = df_clean[col].fillna(df_clean[col].median())
        else:
            mode = df_clean[col].mode()
            df_clean[col] = df_clean[col].fillna(mode.iloc[0] if not mode.empty else "Unknown").astype(str)
            
    # Convert text/categorical to dummy variables (1s and 0s)
    df_encoded = pd.get_dummies(df_clean, drop_first=True, dtype=int)
    
    y = df_encoded[target].astype(float)
    X = df_encoded.drop(columns=[target]).astype(float)
    # Drop columns that became constant after encoding
    X = X.loc[:, X.nunique() > 1]
    if X.shape[1] == 0:
        raise HTTPException(status_code=400, detail="No usable feature columns found for regression.")
    if X.shape[1] >= len(X) - 1:
        raise HTTPException(status_code=400, detail=f"Not enough rows ({len(X)}) for {X.shape[1]} features. Upload more data.")
    
    return X, y

@router.post("/api/regression/run")
async def run_statistical_analysis(target_column: str | None = None):
    try:
        # 1. Pull from shared memory
        df = shared_state.global_df 
        if df is None or df.empty:
            raise HTTPException(status_code=400, detail="No dataset loaded. Please upload a file first.")

        # Use the requested target, or the most likely business metric
        target = resolve_target(df, target_column)
        
        # 2. Prepare Data
        X, y = prepare_data_for_regression(df, target)
        
        results_payload = {}

        # ==========================================
        # STAGE 1: Correlation Check
        # ==========================================
        # Calculate correlation of all features against the target
        correlations = {k: v for k, v in X.apply(lambda col: col.corr(y)).to_dict().items() if pd.notna(v)}
        if not correlations:
            raise HTTPException(status_code=400, detail="Could not compute correlations for this target.")
        # Sort by absolute correlation strength
        sorted_corr = dict(sorted(correlations.items(), key=lambda item: abs(item[1]), reverse=True))
        results_payload["stage1_correlation"] = sorted_corr

        # ==========================================
        # STAGE 2: Simple Linear Regression (Top Feature)
        # ==========================================
        # Find the single strongest predictor for a 1-on-1 model
        top_feature = list(sorted_corr.keys())[0]
        X_slr = sm.add_constant(X[[top_feature]])
        slr_model = sm.OLS(y, X_slr).fit()
        
        results_payload["stage2_slr"] = {
            "primary_driver": top_feature,
            "r_squared": slr_model.rsquared,
            "coefficient": slr_model.params[top_feature],
            "p_value": slr_model.pvalues[top_feature]
        }

        # ==========================================
        # STAGE 3: Baseline Multiple Linear Regression
        # ==========================================
        X_mlr = sm.add_constant(X)
        mlr_model = sm.OLS(y, X_mlr).fit()
        
        # Extract everything into a clean dictionary
        baseline_pvalues = mlr_model.pvalues.to_dict()
        baseline_coeffs = mlr_model.params.to_dict()
        
        results_payload["stage3_baseline"] = {
            "r_squared": mlr_model.rsquared,
            "adj_r_squared": mlr_model.rsquared_adj,
            "f_statistic": mlr_model.fvalue,
            "f_pvalue": mlr_model.f_pvalue,
            "coefficients": baseline_coeffs,
            "p_values": baseline_pvalues
        }

        # ==========================================
        # STAGE 4: Statistical Pruning (The T-Test)
        # ==========================================
        # Keep only features where p < 0.05 (ignoring the constant)
        significant_features = [
            feature for feature, p_val in baseline_pvalues.items() 
            if p_val < 0.05 and feature != 'const'
        ]
        dropped_features = [
            feature for feature in X.columns 
            if feature not in significant_features
        ]
        
        results_payload["stage4_reduction"] = {
            "kept_features": significant_features,
            "dropped_features": dropped_features,
            "message": f"Dropped {len(dropped_features)} variables that failed the 95% confidence threshold (p > 0.05)."
        }

        # ==========================================
        # STAGE 5: The Optimized Financial Engine
        # ==========================================
        if len(significant_features) > 0:
            X_optimized = sm.add_constant(X[significant_features])
            opt_model = sm.OLS(y, X_optimized).fit()
            
            results_payload["stage5_optimized"] = {
                "r_squared": opt_model.rsquared,
                "adj_r_squared": opt_model.rsquared_adj,
                "baseline_intercept": opt_model.params.get('const', 0),
                "coefficients": opt_model.params.drop('const', errors='ignore').to_dict()
            }
        else:
            results_payload["stage5_optimized"] = {"error": "No significant variables found to build an optimized model."}

        try:
            from groq import Groq
            from config import GROQ_API_KEY
            client = Groq(api_key=GROQ_API_KEY)
            summary_payload = {
                "target": target,
                "r_squared": results_payload.get("stage5_optimized", {}).get("r_squared"),
                "primary_driver": results_payload.get("stage2_slr", {}).get("primary_driver"),
                "coefficients": results_payload.get("stage5_optimized", {}).get("coefficients", {}),
                "dropped_count": len(results_payload.get("stage4_reduction", {}).get("dropped_features", []))
            }
            ols_prompt = f"""
            You are a Senior Business Statistician. Interpret these OLS regression results for target '{target}': {summary_payload}.
            Provide a professional three-paragraph interpretation:
            1. Model Performance (explain R-squared variance in simple business terms).
            2. Primary & Significant Drivers (how changes in top features affect the target variable, and what was pruned).
            3. Business Action Plan (2-3 concrete recommendations based on weights).
            Keep it engaging, professional, and readable. Use regular paragraph breaks.
            """
            ols_res = client.chat.completions.create(
                messages=[{"role": "user", "content": ols_prompt}],
                model="llama-3.1-8b-instant",
                temperature=0.3
            )
            results_payload["ai_interpretation"] = ols_res.choices[0].message.content.strip()
        except Exception as ex:
            results_payload["ai_interpretation"] = "AI Interpretation currently offline. Review the coefficient metrics below to guide your decision-making."

        return safe_json_response(results_payload)

    except HTTPException:
        raise
    except Exception as e:
        trace = traceback.format_exc()
        print(f"Error in regression endpoint:\n{trace}")
        raise HTTPException(status_code=500, detail=str(e))

# =====================================================================
# PHASE 3: AUTOMATED MACHINE LEARNING & PREDICTIVE SIMULATOR
# =====================================================================
from pydantic import BaseModel
from sklearn.model_selection import train_test_split
from sklearn.linear_model import Ridge, LogisticRegression
from sklearn.ensemble import RandomForestRegressor, RandomForestClassifier, GradientBoostingRegressor, GradientBoostingClassifier
from sklearn.metrics import r2_score, mean_absolute_error, mean_squared_error, accuracy_score, precision_score, recall_score, f1_score

class PredictionRequest(BaseModel):
    inputs: dict
    model_name: str = "random_forest"

@router.post("/api/ml/train")
async def train_automl_pipeline(target_column: str = None):
    try:
        # 1. Pull global dataset
        df = shared_state.global_df
        if df is None or df.empty:
            raise HTTPException(status_code=400, detail="No dataset loaded. Please upload a file first.")

        # 2. Use the requested target, or the most likely business metric
        numeric_cols = [col for col in df.columns if is_numeric(df[col])]
        target = resolve_target(df, target_column)

        # 3. Handle missing values for features and target
        df_clean = df.copy().dropna(subset=[target])
        
        # Build feature specs & clean missing values in features
        feature_specs = {}
        # Skip ids, dates, constants and huge category lists: they add noise or leak the answer
        features_list = usable_feature_columns(df_clean, target, shared_state.date_columns)
        if not features_list:
            raise HTTPException(status_code=400, detail="No usable feature columns found to train on.")
        
        for col in features_list:
            col_series = df_clean[col]
            if col in numeric_cols:
                median_val = float(col_series.median()) if not col_series.empty else 0.0
                mean_val = float(col_series.mean()) if not col_series.empty else 0.0
                min_val = float(col_series.min()) if not col_series.empty else 0.0
                max_val = float(col_series.max()) if not col_series.empty else 0.0
                
                # Impute missing values with median
                df_clean[col] = df_clean[col].fillna(median_val)
                feature_specs[col] = {
                    "type": "numeric",
                    "min": min_val,
                    "max": max_val,
                    "median": median_val,
                    "mean": mean_val
                }
            else:
                mode_series = col_series.mode()
                mode_val = str(mode_series.iloc[0]) if not mode_series.empty else "Unknown"
                categories = [str(x) for x in col_series.dropna().unique()]
                df_clean[col] = df_clean[col].astype(object)
                
                # Impute missing values with mode
                df_clean[col] = df_clean[col].fillna(mode_val)
                feature_specs[col] = {
                    "type": "categorical",
                    "categories": categories,
                    "mode": mode_val
                }

        # 4. Determine task type
        # If target has <= 10 unique values, treat as Classification, otherwise Regression
        target_nunique = df_clean[target].nunique()
        is_categorical_target = df_clean[target].dtype not in ['int64', 'float64']
        
        if is_categorical_target or target_nunique <= 10:
            task_type = "classification"
            df_clean[target] = df_clean[target].astype(str)
        else:
            task_type = "regression"
            df_clean[target] = df_clean[target].astype(float)

        # 5. One-hot encoding of feature matrix
        X_raw = df_clean[features_list]
        y = df_clean[target]
        
        # "=" separator lets us map dummy columns back to their source column exactly
        X_encoded = pd.get_dummies(X_raw, dtype=int, prefix_sep="=")
        active_features = list(X_encoded.columns)

        # 6. Train-Test Split (80/20)
        X_train, X_test, y_train, y_test = train_test_split(
            X_encoded, y, test_size=0.2, random_state=42
        )

        trained_models = {}
        metrics = {}

        if task_type == "regression":
            # Model 1: Ridge Regression
            ridge = Ridge(alpha=1.0)
            ridge.fit(X_train, y_train)
            ridge_preds = ridge.predict(X_test)
            metrics["ridge"] = {
                "r_squared": float(r2_score(y_test, ridge_preds)),
                "mae": float(mean_absolute_error(y_test, ridge_preds)),
                "rmse": float(np.sqrt(mean_squared_error(y_test, ridge_preds)))
            }
            trained_models["ridge"] = ridge

            # Model 2: Random Forest Regressor
            rf = RandomForestRegressor(n_estimators=100, max_depth=6, random_state=42)
            rf.fit(X_train, y_train)
            rf_preds = rf.predict(X_test)
            metrics["random_forest"] = {
                "r_squared": float(r2_score(y_test, rf_preds)),
                "mae": float(mean_absolute_error(y_test, rf_preds)),
                "rmse": float(np.sqrt(mean_squared_error(y_test, rf_preds)))
            }
            trained_models["random_forest"] = rf

            # Model 3: Gradient Boosting Regressor
            gb = GradientBoostingRegressor(n_estimators=100, max_depth=4, random_state=42)
            gb.fit(X_train, y_train)
            gb_preds = gb.predict(X_test)
            metrics["gradient_boosting"] = {
                "r_squared": float(r2_score(y_test, gb_preds)),
                "mae": float(mean_absolute_error(y_test, gb_preds)),
                "rmse": float(np.sqrt(mean_squared_error(y_test, gb_preds)))
            }
            trained_models["gradient_boosting"] = gb

            # Core sorting metric is R-Squared
            leaderboard = [
                {"name": "gradient_boosting", "label": "Gradient Boosting Regressor", "metric_name": "R² Score", "value": metrics["gradient_boosting"]["r_squared"], "details": f"RMSE: {metrics['gradient_boosting']['rmse']:.2f}"},
                {"name": "random_forest", "label": "Random Forest Regressor", "metric_name": "R² Score", "value": metrics["random_forest"]["r_squared"], "details": f"RMSE: {metrics['random_forest']['rmse']:.2f}"},
                {"name": "ridge", "label": "Ridge Linear Regression", "metric_name": "R² Score", "value": metrics["ridge"]["r_squared"], "details": f"RMSE: {metrics['ridge']['rmse']:.2f}"}
            ]
        else:
            # Model 1: Logistic Regression
            lr = LogisticRegression(max_iter=1000, random_state=42)
            lr.fit(X_train, y_train)
            lr_preds = lr.predict(X_test)
            metrics["logistic"] = {
                "accuracy": float(accuracy_score(y_test, lr_preds)),
                "precision": float(precision_score(y_test, lr_preds, average='weighted', zero_division=0)),
                "recall": float(recall_score(y_test, lr_preds, average='weighted', zero_division=0)),
                "f1_score": float(f1_score(y_test, lr_preds, average='weighted', zero_division=0))
            }
            trained_models["logistic"] = lr

            # Model 2: Random Forest Classifier
            rf = RandomForestClassifier(n_estimators=100, max_depth=6, random_state=42)
            rf.fit(X_train, y_train)
            rf_preds = rf.predict(X_test)
            metrics["random_forest"] = {
                "accuracy": float(accuracy_score(y_test, rf_preds)),
                "precision": float(precision_score(y_test, rf_preds, average='weighted', zero_division=0)),
                "recall": float(recall_score(y_test, rf_preds, average='weighted', zero_division=0)),
                "f1_score": float(f1_score(y_test, rf_preds, average='weighted', zero_division=0))
            }
            trained_models["random_forest"] = rf

            # Model 3: Gradient Boosting Classifier
            gb = GradientBoostingClassifier(n_estimators=100, max_depth=4, random_state=42)
            gb.fit(X_train, y_train)
            gb_preds = gb.predict(X_test)
            metrics["gradient_boosting"] = {
                "accuracy": float(accuracy_score(y_test, gb_preds)),
                "precision": float(precision_score(y_test, gb_preds, average='weighted', zero_division=0)),
                "recall": float(recall_score(y_test, gb_preds, average='weighted', zero_division=0)),
                "f1_score": float(f1_score(y_test, gb_preds, average='weighted', zero_division=0))
            }
            trained_models["gradient_boosting"] = gb

            # Core sorting metric is Accuracy
            leaderboard = [
                {"name": "gradient_boosting", "label": "Gradient Boosting Classifier", "metric_name": "Accuracy", "value": metrics["gradient_boosting"]["accuracy"], "details": f"F1-Score: {metrics['gradient_boosting']['f1_score']:.2f}"},
                {"name": "random_forest", "label": "Random Forest Classifier", "metric_name": "Accuracy", "value": metrics["random_forest"]["accuracy"], "details": f"F1-Score: {metrics['random_forest']['f1_score']:.2f}"},
                {"name": "logistic", "label": "Logistic Regression", "metric_name": "Accuracy", "value": metrics["logistic"]["accuracy"], "details": f"F1-Score: {metrics['logistic']['f1_score']:.2f}"}
            ]

        # Sort leaderboard descending by score
        leaderboard = sorted(leaderboard, key=lambda x: x["value"], reverse=True)

        # 7. Aggregate Dummy Feature Importances to Original Columns
        best_model_name = leaderboard[0]["name"]
        best_estimator = trained_models[best_model_name]
        
        feature_importances_aggregated = {}
        
        # Extract raw importances if ensemble has feature_importances_
        if hasattr(best_estimator, "feature_importances_"):
            raw_importances = best_estimator.feature_importances_
            for feature_name, importance in zip(active_features, raw_importances):
                # Trace back to original feature name
                # Dummy columns are named "<column>=<value>"
                matched_parent = feature_name.split("=", 1)[0]
                
                if matched_parent:
                    feature_importances_aggregated[matched_parent] = feature_importances_aggregated.get(matched_parent, 0.0) + float(importance)
        else:
            # Fallback for linear models: use absolute weights (coefficients)
            coefs = best_estimator.coef_ if hasattr(best_estimator, "coef_") else best_estimator.params
            if hasattr(best_estimator, "coef_"):
                # Handle linear model coefficients
                raw_weights = np.abs(coefs)
                if len(raw_weights.shape) > 1:  # Multi-class linear model
                    raw_weights = np.mean(raw_weights, axis=0)
                
                for feature_name, weight in zip(active_features, raw_weights):
                    matched_parent = feature_name.split("=", 1)[0]
                    if matched_parent:
                        feature_importances_aggregated[matched_parent] = feature_importances_aggregated.get(matched_parent, 0.0) + float(weight)

        # Normalize importances to sum to 100
        total_importance = sum(feature_importances_aggregated.values())
        if total_importance > 0:
            for k in feature_importances_aggregated:
                feature_importances_aggregated[k] = round((feature_importances_aggregated[k] / total_importance) * 100, 1)
        else:
            # Even distribution if zero
            for col in features_list:
                feature_importances_aggregated[col] = round(100.0 / len(features_list), 1)

        # Sort aggregated importances descending
        sorted_importances = [
            {"feature": k.replace('_', ' '), "raw_feature": k, "importance": v}
            for k, v in sorted(feature_importances_aggregated.items(), key=lambda x: x[1], reverse=True)
        ]

        # 8. Identify top 4 original features for simulator
        top_4_cols = [x["raw_feature"] for x in sorted_importances[:4]]
        
        # Ensure we fall back to something if there are fewer than 4 features
        if len(top_4_cols) < 4:
            for f in features_list:
                if f not in top_4_cols:
                    top_4_cols.append(f)
                if len(top_4_cols) == 4:
                    break
        
        top_features_specs = []
        for col in top_4_cols:
            spec = feature_specs[col]
            spec_copy = spec.copy()
            spec_copy["name"] = col.replace('_', ' ')
            spec_copy["raw_name"] = col
            top_features_specs.append(spec_copy)

        # 9. Save active state to memory
        shared_state.active_models = trained_models
        shared_state.active_features = active_features
        shared_state.active_target = target
        shared_state.active_task = task_type
        shared_state.feature_specs = feature_specs

        payload = {
            "task_type": task_type,
            "target": target,
            "leaderboard": leaderboard,
            "feature_importances": sorted_importances,
            "top_features": top_features_specs,
            "available_columns": [col for col in df.columns if not is_id_like(df, col) and col not in shared_state.date_columns]
        }

        try:
            from groq import Groq
            from config import GROQ_API_KEY
            client = Groq(api_key=GROQ_API_KEY)
            summary_payload = {
                "task_type": task_type,
                "target": target,
                "leaderboard": leaderboard,
                "top_features": [{"feature": item["feature"], "importance": item["importance"]} for item in sorted_importances[:4]]
            }
            ml_prompt = f"""
            You are a Senior Data Scientist. Interpret these AutoML training results for target '{target}' ({task_type} task): {summary_payload}.
            Provide a professional three-paragraph interpretation:
            1. Champion Model (model winner and what its accuracy/R-squared score means for business prediction confidence).
            2. Feature Importances (which features drive predictions the most and what this reveals about data trends).
            3. Simulation Guide (how business users can leverage the no-code simulator to test scenarios).
            Keep it engaging, professional, and readable. Use regular paragraph breaks.
            """
            ml_res = client.chat.completions.create(
                messages=[{"role": "user", "content": ml_prompt}],
                model="llama-3.1-8b-instant",
                temperature=0.3
            )
            payload["ai_interpretation"] = ml_res.choices[0].message.content.strip()
        except Exception as ex:
            payload["ai_interpretation"] = "AI Interpretation currently offline. Tweak the simulator sliders on the right to test predictions in real time."

        return safe_json_response(payload)

    except HTTPException:
        raise
    except Exception as e:
        trace = traceback.format_exc()
        print(f"Error in AutoML train endpoint:\n{trace}")
        raise HTTPException(status_code=500, detail=str(e))

@router.post("/api/ml/predict")
async def get_predictor_inference(req: PredictionRequest):
    try:
        models = shared_state.active_models
        active_features = shared_state.active_features
        specs = shared_state.feature_specs
        task_type = shared_state.active_task
        
        if not models or not active_features or not specs:
            raise HTTPException(status_code=400, detail="AutoML models have not been trained yet. Please train first.")

        selected_model = req.model_name
        # Fallback in case linear model key mismatches
        if selected_model not in models:
            if selected_model == "ridge" and "logistic" in models:
                selected_model = "logistic"
            elif selected_model == "logistic" and "ridge" in models:
                selected_model = "ridge"
            else:
                selected_model = list(models.keys())[0]

        model = models[selected_model]

        # Construct single-row features dataframe
        input_data = {}
        for col, spec in specs.items():
            val = req.inputs.get(col)
            if val is None:
                # Impute missing simulation features with defaults
                val = spec["median"] if spec["type"] == "numeric" else spec["mode"]
            
            # Cast inputs
            if spec["type"] == "numeric":
                input_data[col] = [float(val)]
            else:
                input_data[col] = [str(val)]

        df_row = pd.DataFrame(input_data)
        
        # Apply dummy encoding
        df_encoded = pd.get_dummies(df_row, dtype=int, prefix_sep="=")
        
        # Align with original features list
        df_aligned = df_encoded.reindex(columns=active_features, fill_value=0)

        # Run prediction
        prediction = model.predict(df_aligned)[0]

        if task_type == "regression":
            return {"prediction": float(prediction)}
        else:
            return {"prediction": str(prediction)}

    except HTTPException:
        raise
    except Exception as e:
        trace = traceback.format_exc()
        print(f"Error in AutoML predict endpoint:\n{trace}")
        raise HTTPException(status_code=500, detail=str(e))