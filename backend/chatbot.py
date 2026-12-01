# backend/chatbot.py
from fastapi import APIRouter, HTTPException
from pydantic import BaseModel
import duckdb
import json
import numpy as np
import traceback
import re
from groq import Groq
from sklearn.preprocessing import PolynomialFeatures
from sklearn.linear_model import LinearRegression
from sklearn.pipeline import make_pipeline

import sys
import os
sys.path.append(os.path.dirname(os.path.abspath(__file__)))

import shared_state
from data_utils import records, json_safe

router = APIRouter()

# Groq API key is read from the GROQ_API_KEY env var or backend/.env
from config import GROQ_API_KEY

class ChatRequest(BaseModel):
    question: str

def mask_pii(text: str) -> str:
    text = re.sub(r'[\w\.-]+@[\w\.-]+', '[REDACTED_EMAIL]', text)
    text = re.sub(r'\(?\d{3}\)?[-.\s]?\d{3}[-.\s]?\d{4}', '[REDACTED_PHONE]', text)
    text = re.sub(r'\b(?:\d[ -]*?){13,16}\b', '[REDACTED_CARD]', text)
    return text

_BLOCKED_KEYWORDS = [
    'DROP', 'DELETE', 'INSERT', 'UPDATE', 'ALTER', 'TRUNCATE', 'GRANT', 'CREATE',
    'COPY', 'EXPORT', 'IMPORT', 'ATTACH', 'DETACH', 'INSTALL', 'LOAD', 'PRAGMA', 'SET', 'RESET',
    'CALL', 'CHECKPOINT', 'VACUUM',
]

def verify_sql_safety(query: str):
    """Allow only a single read-only SELECT / WITH statement."""
    stripped = query.strip().rstrip(';').strip()
    if ';' in stripped:
        raise Exception("Security Firewall Alert: Only one SQL statement is allowed.")
    if not re.match(r'^(SELECT|WITH)\b', stripped, re.IGNORECASE):
        raise Exception("Security Firewall Alert: Only SELECT queries are allowed.")
    query_upper = stripped.upper()
    for keyword in _BLOCKED_KEYWORDS:
        if re.search(rf'\b{keyword}\b', query_upper):
            raise Exception(f"Security Firewall Alert: Blocked unauthorized SQL operation -> {keyword}")
    return stripped

def run_readonly_sql(query: str):
    """Run SQL against the uploaded data in a sandbox with no file, network or extension access."""
    safe_query = verify_sql_safety(query)
    con = duckdb.connect(config={"enable_external_access": False})
    try:
        con.register("global_df", shared_state.global_df)
        con.execute("SET lock_configuration = true")
        return con.execute(safe_query).df()
    finally:
        con.close()

def clean_sql(text: str) -> str:
    return text.strip().replace("```sql", "").replace("```", "").strip()

@router.post("/api/chat")
async def ask_data_question(request: ChatRequest):
    if shared_state.global_df is None:
        raise HTTPException(status_code=400, detail="Please upload a dataset first.")
    
    try:
        safe_question = mask_pii(request.question)
        client = Groq(api_key=GROQ_API_KEY)
        schema = ", ".join([f"{col} ({dtype})" for col, dtype in shared_state.global_df.dtypes.items()])
        
        sql_prompt = f"""
        You are an AI Router and Data Analyst. I have a DuckDB table named 'global_df' with columns: {schema}.
        The user says: "{safe_question}"
        
        INSTRUCTION 1: If the user is just saying hello, asking for the time, or asking a general knowledge question NOT related to business data analysis, reply with EXACTLY the word: GENERAL_CHAT.
        
        INSTRUCTION 2: Otherwise, write a DuckDB SQL query to answer the question.
        If they ask for a forecast or trend over time, you MUST group the data by the date column and order it chronologically. 
        Return ONLY the raw SQL query or the word GENERAL_CHAT. Do not include markdown formatting like ```sql.
        """
        
        sql_response = client.chat.completions.create(
            messages=[{"role": "user", "content": sql_prompt}],
            model="llama-3.3-70b-versatile",
            temperature=0
        )
        
        generated_sql = clean_sql(sql_response.choices[0].message.content)
        
        final_data = []
        is_general_chat = (generated_sql.upper() == "GENERAL_CHAT")

        if not is_general_chat:
            try:
                result_df = run_readonly_sql(generated_sql)
            except Exception as sql_err:
                print(f"SQL Error (attempt 1): {sql_err}")
                # Give the model the error once so it can correct its own query
                retry_response = client.chat.completions.create(
                    messages=[
                        {"role": "user", "content": sql_prompt},
                        {"role": "assistant", "content": generated_sql},
                        {"role": "user", "content": f"That query failed with this error: {sql_err}\nReturn ONLY a corrected DuckDB SELECT query, no markdown."},
                    ],
                    model="llama-3.3-70b-versatile",
                    temperature=0
                )
                generated_sql = clean_sql(retry_response.choices[0].message.content)
                try:
                    result_df = run_readonly_sql(generated_sql)
                except Exception as retry_err:
                    print(f"SQL Error (attempt 2): {retry_err}")
                    # Be honest instead of answering from unrelated sample rows
                    return {
                        "answer": "I couldn't build a working query for that question. Try rephrasing it or mention the exact column names you're interested in.",
                        "data": [],
                        "chart_config": {"type": "none", "x": "", "y": ""},
                        "sql": generated_sql
                    }
            final_data = records(result_df)
                
        ai_data_sample = final_data[:30] if not is_general_chat else []
        
        summary_prompt = f"""
        You are 'Nexus', a highly intelligent AI Data Designer.
        The user says: "{safe_question}"
        
        Context:
        - Is this a general chat? {is_general_chat}
        - Database Sample (Max 30 rows): {ai_data_sample}
        
        Instructions:
        1. Answer the user directly and smartly based on the context. If they ask for a summary, summarize the data in plain text.
        2. THE SMART VISUALIZATION RULE: 
           - If the user's query asks for a general explanation, overview, executive summary, or dataset health report, you MUST set "chart_type" to "none". Do NOT draw a chart for high-level text summaries.
           - If the user asks a question where a visual comparison naturally helps (e.g., "sales over time", "compare regions", "profit by category"), you MUST automatically choose the best "chart_type" ("bar", "line", "pie", or "forecast") even if they don't explicitly say the word "chart".
           - Never draw meaningless charts for simple text or single-value answers.
        3. You MUST return a JSON object with exactly these keys:
        - "answer": Your plain text response.
        - "chart_type": "bar", "line", "pie", "forecast", or "none".
        - "x_column": The dictionary key for the X-axis (leave blank if none).
        - "y_column": The dictionary key for the Y-axis (leave blank if none).
        """
        
        summary_response = client.chat.completions.create(
            messages=[{"role": "user", "content": summary_prompt}],
            model="llama-3.1-8b-instant",
            temperature=0.3,
            response_format={"type": "json_object"} 
        )
        
        ai_json_output = json.loads(summary_response.choices[0].message.content)
        
        chart_type = ai_json_output.get("chart_type", "none")
            
        x_col = ai_json_output.get("x_column", "")
        y_col = ai_json_output.get("y_column", "")

        if chart_type == "forecast" and len(final_data) > 2 and x_col and y_col:
            try:
                actual_x = next((k for k in final_data[0].keys() if k.lower() == x_col.lower()), x_col)
                actual_y = next((k for k in final_data[0].keys() if k.lower() == y_col.lower()), y_col)
                
                y_values = [float(row[actual_y]) for row in final_data if row.get(actual_y) is not None]
                
                if len(y_values) > 1:
                    X_train = np.arange(len(y_values)).reshape(-1, 1)
                    y_train = np.array(y_values)
                    
                    ml_model = make_pipeline(PolynomialFeatures(degree=2), LinearRegression())
                    ml_model.fit(X_train, y_train)
                    
                    X_future = np.array([len(y_values), len(y_values)+1, len(y_values)+2, len(y_values)+3]).reshape(-1, 1)
                    future_values = ml_model.predict(X_future)
                    
                    formatted_data = []
                    for i, row in enumerate(final_data):
                        is_last = (i == len(final_data) - 1)
                        formatted_data.append({
                            actual_x: row[actual_x],
                            "Historical": row[actual_y],
                            "Forecast": row[actual_y] if is_last else None 
                        })
                    
                    for i, f_val in enumerate(future_values):
                        safe_val = max(0, f_val) 
                        formatted_data.append({
                            actual_x: f"Projected +{i+1}",
                            "Historical": None,
                            "Forecast": round(safe_val, 2)
                        })
                    
                    final_data = formatted_data
            except Exception as e:
                print(f"ML Engine Error: {e}")
                chart_type = "line"

        return json_safe({
            "answer": ai_json_output.get("answer", "Here is your data."),
            "data": final_data,
            "chart_config": {
                "type": chart_type,
                "x": x_col,
                "y": y_col
            },
            "sql": None if is_general_chat else generated_sql
        })
        
    except HTTPException:
        raise
    except Exception as e:
        trace = traceback.format_exc()
        print(f"Error in chat endpoint:\n{trace}")
        raise HTTPException(status_code=500, detail=f"Server Error: {str(e)}")