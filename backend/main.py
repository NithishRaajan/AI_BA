# backend/main.py
from fastapi import FastAPI, UploadFile, File, HTTPException
from fastapi.middleware.cors import CORSMiddleware
import pandas as pd
import io
from groq import Groq
import sys
import os
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

from fastapi import FastAPI, UploadFile, File, HTTPException
# ... rest of your imports ...

# Import our custom modules
import shared_state
from chatbot import router as chatbot_router
from studio import router as studio_router

from config import GROQ_API_KEY

app = FastAPI(title="AI BI Copilot API")

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:3000"], 
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

# Attach the routers to the main app
app.include_router(chatbot_router)
app.include_router(studio_router)

@app.post("/api/upload")
async def upload_and_clean_data(file: UploadFile = File(...)):
    if not file.filename.endswith(('.csv', '.xlsx')):
        raise HTTPException(status_code=400, detail="Only CSV or Excel files are allowed.")
    
    try:
        contents = await file.read()
        
        if file.filename.endswith('.csv'):
            df = pd.read_csv(io.BytesIO(contents))
        else:
            df = pd.read_excel(io.BytesIO(contents))
            
        raw_len = int(len(df))
        df = df.drop_duplicates()
        duplicates_pruned = int(raw_len - len(df))
        df.columns = df.columns.str.strip().str.lower().str.replace(' ', '_').str.replace('-', '_')
        
        # Diagnostics: Track raw null values before imputation
        raw_nulls = df.isnull().sum().to_dict()
        total_cells = int(df.size)
        missing_cells = int(sum(raw_nulls.values()))
        missing_percentage = (missing_cells / total_cells * 100) if total_cells > 0 else 0.0
        
        for col in df.columns:
            if 'date' in col.lower():
                df[col] = pd.to_datetime(df[col], errors='coerce')
            elif df[col].dtype in ['int64', 'float64']:
                df[col] = df[col].fillna(df[col].median())
            else:
                df[col] = df[col].fillna('Unknown')
                
        for col in df.select_dtypes(include=['datetime64[ns]']).columns:
            df[col] = df[col].dt.strftime('%Y-%m-%d')
            
        # SAVE TO SHARED STATE
        shared_state.global_df = df.copy()

        # Compute full column metrics
        columns_profile = []
        anomalies = []
        total_outliers = 0
        
        target_candidates = []
        dimension_candidates = []
        temporal_candidates = []
        
        for col in df.columns:
            col_nulls = int(raw_nulls.get(col, 0))
            col_completeness = round(100.0 * (1.0 - col_nulls / len(df)), 1) if len(df) > 0 else 100.0
            
            profile = {
                "name": col,
                "completeness": col_completeness,
                "null_count": col_nulls
            }
            
            # Date/Temporal Columns
            if 'date' in col.lower() or 'time' in col.lower() or pd.api.types.is_datetime64_any_dtype(df[col]):
                profile["type"] = "date"
                temporal_candidates.append(col)
                try:
                    parsed_dates = pd.to_datetime(df[col], errors='coerce')
                    min_date = parsed_dates.min()
                    max_date = parsed_dates.max()
                    profile["stats"] = {
                        "min": min_date.strftime('%Y-%m-%d') if pd.notnull(min_date) else "N/A",
                        "max": max_date.strftime('%Y-%m-%d') if pd.notnull(max_date) else "N/A",
                        "range_days": int((max_date - min_date).days) if pd.notnull(min_date) and pd.notnull(max_date) else 0
                    }
                except:
                    profile["stats"] = {"min": "N/A", "max": "N/A", "range_days": 0}
            
            # Numeric Columns
            elif df[col].dtype in ['int64', 'float64']:
                profile["type"] = "num"
                
                # Exclude obvious index columns for target candidates
                if col not in ['id', 'index'] and len(df[col].unique()) > 10:
                    target_candidates.append(col)
                
                # IQR outlier check
                col_series = df[col]
                q1 = col_series.quantile(0.25)
                q3 = col_series.quantile(0.75)
                iqr = q3 - q1
                lower = q1 - 1.5 * iqr
                upper = q3 + 1.5 * iqr
                
                outliers_mask = (col_series < lower) | (col_series > upper)
                col_outliers = int(outliers_mask.sum())
                total_outliers += col_outliers
                
                profile["stats"] = {
                    "median": round(float(col_series.median()), 2),
                    "min": round(float(col_series.min()), 2),
                    "max": round(float(col_series.max()), 2),
                    "outliers": col_outliers
                }
                
                if col_outliers > 0:
                    anomaly_pct = round(100.0 * col_outliers / len(df), 1)
                    if anomaly_pct > 1.5:
                        anomalies.append({
                            "type": "outlier",
                            "column": col,
                            "severity": "high" if anomaly_pct > 5.0 else "medium",
                            "message": f"Column '{col}' contains {col_outliers} statistical outliers ({anomaly_pct}% of entries) outside normal distribution bounds."
                        })
            
            # Categorical Columns
            else:
                profile["type"] = "cat"
                unique_vals = int(df[col].nunique())
                if unique_vals <= 15:
                    dimension_candidates.append(col)
                
                try:
                    mode_val = str(df[col].mode().iloc[0]) if not df[col].mode().empty else "Unknown"
                    mode_pct = round(100.0 * (df[col] == mode_val).sum() / len(df), 1) if len(df) > 0 else 0.0
                except:
                    mode_val = "Unknown"
                    mode_pct = 0.0
                
                profile["stats"] = {
                    "cardinality": unique_vals,
                    "mode": mode_val,
                    "mode_pct": mode_pct
                }
                
                if unique_vals > len(df) * 0.90 and len(df) > 15:
                    anomalies.append({
                        "type": "id",
                        "column": col,
                        "severity": "low",
                        "message": f"Column '{col}' exhibits extremely high cardinality ({unique_vals} unique tags). It likely represents an ID or primary key column."
                    })
            
            columns_profile.append(profile)
            
        # Calculate Health Score (Max 100, Min 10)
        missing_penalty = missing_percentage * 1.5
        outlier_penalty = (total_outliers / (len(df) * len(df.columns)) * 100) * 2.0 if len(df) > 0 and len(df.columns) > 0 else 0.0
        health_score = int(max(10, min(100, 100 - missing_penalty - outlier_penalty)))

        # Count numerical and categorical columns
        num_cols = int(sum(1 for col in df.columns if df[col].dtype in ['int64', 'float64']))
        cat_cols = int(len(df.columns) - num_cols)

        kpis = []
        kpis.append({"label": "Total Rows", "value": f"{len(df):,}"})
        kpis.append({"label": "Total Features", "value": f"{len(df.columns)}"})
        kpis.append({"label": "Missing Data", "value": f"{missing_percentage:.1f}%"})
        kpis.append({"label": "Categorical Features", "value": f"{cat_cols}"})
        kpis.append({"label": "Numerical Features", "value": f"{num_cols}"})

        try:
            client = Groq(api_key=GROQ_API_KEY)
            sample_dict = df.head(50).to_dict(orient="records")
            insight_prompt = f"""
            You are a Senior Business Intelligence Analyst. Analyze this sample data from an uploaded dataset: {sample_dict}.
            Provide a highly interesting, structured business intelligence executive overview.
            Your response must be exactly 3 sentences:
            1. **Primary Observation**: Identify a major trend, distribution, or pattern in the variables.
            2. **Anomalies/Quality Note**: Point out any statistical skewness, potential outlier ranges, or data completeness issues you notice.
            3. **Analytical Recommendation**: Suggest a specific metric to forecast or cross-examine using the studios.
            Be concise, professional, and direct. Use regular paragraph breaks.
            """
            insight_res = client.chat.completions.create(
                messages=[{"role": "user", "content": insight_prompt}],
                model="llama-3.1-8b-instant",
                temperature=0.3
            )
            insight_text = insight_res.choices[0].message.content.strip()
        except:
            insight_text = "Data successfully loaded and ready for AI analysis."

        return {
            "message": "Data Intelligence Engine Online",
            "columns": list(df.columns),
            "kpis": kpis, 
            "insight": insight_text,
            "suggested_prompts": [
                "Forecast our sales trend over time",
                "Show a pie chart of sales by category",
                "Compare profit by region in a bar chart"
            ],
            "diagnostics": {
                "health_score": health_score,
                "missing_percentage": round(missing_percentage, 1),
                "total_outliers": total_outliers,
                "columns_profile": columns_profile,
                "anomalies": anomalies,
                "recommendations": {
                    "targets": target_candidates[:3],
                    "dimensions": dimension_candidates[:4],
                    "temporal": temporal_candidates[:2]
                }
            }
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/data")
async def get_data():
    if shared_state.global_df is None:
        raise HTTPException(status_code=400, detail="Please upload a dataset first.")
    try:
        # Convert all NaNs and NaTs to None so they are JSON-serializable
        df_clean = shared_state.global_df.where(pd.notnull(shared_state.global_df), None)
        return {
            "columns": list(df_clean.columns),
            "data": df_clean.to_dict(orient="records")
        }
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))

@app.get("/api/dashboard/layout")
async def get_dashboard_layout():
    if shared_state.global_df is None:
        raise HTTPException(status_code=400, detail="Please upload a dataset first.")
    
    try:
        df = shared_state.global_df
        
        # Profile columns to detect presence of Date, Categorical, and Numerical Columns
        num_cols = [col for col in df.columns if df[col].dtype in ["int64", "float64"]]
        date_cols = [col for col in df.columns if 'date' in col.lower() or 'time' in col.lower() or pd.api.types.is_datetime64_any_dtype(df[col])]
        cat_cols = [col for col in df.columns if col not in num_cols and col not in date_cols]

        has_dates = len(date_cols) > 0
        has_numeric = len(num_cols) > 0
        has_categorical = len(cat_cols) > 0

        columns_profile = []
        for col in df.columns:
            dtype_str = str(df[col].dtype)
            unique_count = int(df[col].nunique())
            columns_profile.append({
                "name": col,
                "type": "numeric" if df[col].dtype in ["int64", "float64"] else "categorical",
                "unique_values": unique_count
            })
        
        sample_data = df.head(10).to_dict(orient="records")
        
        client = Groq(api_key=GROQ_API_KEY)
        
        prompt = f"""
        You are a Senior Data Architect and BI Dashboard Designer. I have a dataset with columns: {columns_profile}.
        Here is a small sample: {sample_data}.
        
        Generate exactly 4 highly useful, business-critical chart configurations to show in a professional Power BI / Tableau dashboard.
        
        SCHEMA CONSTRAINTS FOR THIS SPECIFIC DATASET:
        - Has Date Columns: {'Yes' if has_dates else 'No'}
        - Has Numeric Columns: {'Yes' if has_numeric else 'No'}
        - Has Categorical Columns: {'Yes' if has_categorical else 'No'}
        
        CRITICAL RULES FOR SELECTING COLUMNS:
        1. X-AXIS selection:
           - For trend charts ("line", "area"), you MUST use a temporal/date column if one exists (type date or column name containing 'date', 'year', 'month', 'time') as the `x_axis`. If no temporal column exists, do not use trend charts.
           - For categorical charts ("bar", "pie", "radar", "treemap", "composed"), the `x_axis` MUST be a categorical column with LOW CARDINALITY (unique_values <= 15). E.g. 'category', 'region', 'gender', 'segment', 'status'. NEVER use continuous numerical columns with high cardinality (unique_values > 15, e.g. float metrics like 'revenue', 'spend', 'profit', 'balance', 'weights') as the `x_axis`.
           - For relationship charts ("scatter"), the `x_axis` MUST be a continuous numerical column (unique_values > 15, e.g. float metrics like 'sales', 'spend', 'income', 'age') so that we can plot a correlation between two numerical variables. NEVER use categorical columns as `x_axis` for a scatter plot.
        2. Y-AXIS selection:
           - The `y_axis` MUST be a numeric/float/int column representing a metric to aggregate (e.g., 'sales', 'revenue', 'profit', 'spend', 'amount', 'total').
           - Never use categorical columns as `y_axis` unless performing a 'count' aggregation.
        3. BREAKDOWN Group selection:
           - If `breakdown` is used, it MUST be a categorical column with VERY LOW CARDINALITY (unique_values between 2 and 6, e.g. 'region', 'gender', 'status').
           - If no such column exists, or to prevent chart clutter, you MUST return `breakdown` as an empty string "".
           - NEVER use numerical columns or high-cardinality columns as `breakdown`.
        
        RULES UNDER THE SCHEMA CONSTRAINTS:
        - If 'Has Date Columns' is 'No', you MUST NOT recommend any "line" or "area" trend charts. Recommend other chart types instead.
        - If 'Has Numeric Columns' is 'No', you MUST recommend ONLY the "count" aggregation function for all 4 charts. The `y_axis` MUST be set to a column from the columns list, and "sum" or "average" aggregations are STRICTLY FORBIDDEN.
        - If 'Has Categorical Columns' is 'No', you MUST NOT recommend "pie", "treemap", or "radar" charts. Recommend "scatter" charts (comparing two numeric columns) or line/area charts (numeric vs numeric).
        
        Instructions for selecting the 4 charts:
        - Analyze the column profiles to find the 4 most meaningful, insightful, and non-redundant visualizations for this specific dataset. Do not use a static template; adapt the chart configurations dynamically based on what relationships make the most business sense to analyze in this dataset.
        - You can choose from the available chart types: "bar", "line", "area", "scatter", "pie", "radar", "composed", "treemap".
        - If the dataset has a date/temporal column, prioritize including at least one trend chart ("line" or "area") showing a key metric over time. If there is no date/temporal column, do NOT use "line" or "area" charts with non-date variables as trends; use other chart types instead.
        - If there are two continuous numerical columns with a potential business correlation (e.g., sales vs. profit, spending vs. income), prioritize including a "scatter" plot to show their relationship. If no such numerical pairs exist, or they do not form a meaningful relationship, do NOT include a scatter plot.
        - Choose chart types that best showcase the distribution of metrics across categories (e.g., "pie" or "treemap" for proportions of a total, "bar" or "composed" for ranking categories, "radar" for multi-dimensional profile comparison).
        - Ensure visual diversity: choose a set of 3-4 different chart types that provide the most comprehensive, complementary views of the data. Try to avoid using the same chart type for all 4 charts.
        
        Available chart types: "bar", "line", "area", "scatter", "pie", "radar", "composed", "treemap".
        Available aggregation functions: "sum", "average", "count".
        
        You MUST return a JSON object with a single key "layout" containing an array of 4 items. Each item must contain:
        - "title": A descriptive title for the chart card (e.g. "Monthly Revenue Trend").
        - "chart_type": One of the available chart types.
        - "x_axis": A column from the dataset matching the rules above.
        - "y_axis": A column from the dataset matching the rules above.
        - "breakdown": An optional column from columns list matching the rules above (return empty string "" if none).
        - "aggregation": One of the available aggregation functions.
        """
        
        response = client.chat.completions.create(
            messages=[{"role": "user", "content": prompt}],
            model="llama-3.1-8b-instant",
            temperature=0.2,
            response_format={"type": "json_object"}
        )
        
        layout_data = json.loads(response.choices[0].message.content)
        return layout_data
    except Exception as e:
        raise HTTPException(status_code=500, detail=str(e))