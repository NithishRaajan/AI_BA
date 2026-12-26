# End-to-end API checks with a fake LLM (no network calls, no API key needed).
# Run from the repo root:  venv/Scripts/python backend/tests/check_api.py   (exit code 1 on any failure)
import io, json, os, sys, tempfile, time, types, warnings
warnings.filterwarnings("ignore")
BACKEND = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, BACKEND); os.chdir(BACKEND)
os.environ["DATA_DIR"] = tempfile.mkdtemp(prefix="asyst_test_")
os.environ["GROQ_API_KEY"] = "test-key"

import numpy as np, pandas as pd
import llm

FAKE = []          # queued replies for llm.complete
CALLS = []
def fake_complete(messages, model=None, temperature=0.2, json_mode=False):
    CALLS.append(messages)
    if FAKE:
        r = FAKE.pop(0)
        if isinstance(r, Exception):
            raise r
        return r
    return '{}' if json_mode else "Narrative."
real_stream = llm.stream
def fake_stream(messages, model=None, temperature=0.2):
    """The next queued reply in 3-character pieces; a (text, exception) reply breaks off after the text."""
    r = fake_complete(messages)
    text, error = r if isinstance(r, tuple) else (r, None)
    for i in range(0, len(text), 3):
        yield text[i:i + 3]
    if error:
        raise error
llm.complete, llm.stream = fake_complete, fake_stream

import main
from fastapi.testclient import TestClient
client = TestClient(main.app, raise_server_exceptions=True)

ok_count = []
def check(name, ok, info=""):
    ok_count.append(bool(ok)); print(f"{'PASS' if ok else 'FAIL'}  {name}  {str(info)[:160]}")

# --- realistic sample: 2 years of daily orders with weekly + yearly seasonality and a regional drop
rng = np.random.default_rng(1)
days = pd.date_range("2024-01-01", "2025-12-31", freq="D")
rows = []
for d in days:
    for _ in range(rng.integers(3, 7)):
        region = rng.choice(["North", "South", "East", "West"], p=[.3, .25, .25, .2])
        cat = rng.choice(["Electronics", "Furniture", "Office"])
        units = int(rng.integers(1, 10))
        price = {"Electronics": 250, "Furniture": 400, "Office": 30}[cat] * rng.uniform(.8, 1.2)
        season = 1 + .3 * np.sin(2 * np.pi * d.dayofyear / 365) + (.2 if d.dayofweek < 5 else -.2)
        if region == "West" and d >= pd.Timestamp("2025-12-01"):
            season *= .4  # the story the driver analysis should find
        rows.append({"Order ID": f"O{len(rows):06d}", "Order Date": d.strftime("%d/%m/%Y"), "Region": region,
                     "Category": cat, "Units": units, "Unit Price": round(price, 2),
                     "Sales": round(units * price * season, 2), "Customer Email": f"c{rng.integers(1000)}@x.com",
                     "Discount": None if rng.random() < .3 else round(rng.uniform(0, .3), 2)})
df = pd.DataFrame(rows)
buf = io.BytesIO(); df.to_csv(buf, index=False); buf.seek(0)

t = time.time()
FAKE[:] = []  # summary narration -> "Narrative."
r = client.post("/api/datasets", files={"file": ("orders.csv", buf, "text/csv")})
check("upload", r.status_code == 200, f"{r.status_code} in {time.time() - t:.1f}s")
ds = r.json(); did = ds["id"]
roles = ds["profile"]["roles"]
check("roles detected", roles["dates"] == ["order_date"] and roles["default_metric"] == "sales"
      and "region" in roles["dimensions"], roles)
col = {c["name"]: c["role"] for c in ds["profile"]["columns"]}
check("id/text roles", col["order_id"] == "id" and col["customer_email"] in ("text", "id"), col)
check("missing kept (not imputed)", ds["profile"]["missing_percentage"] > 0 and any(c["name"] == "discount" and c["null_count"] > 0 for c in ds["profile"]["columns"]))
check("insight cards", len(ds["profile"]["insights"]) >= 3, [c["title"] for c in ds["profile"]["insights"]])
check("summary stored", ds["insight"] == "Narrative.")

check("list datasets", client.get("/api/datasets").json()[0]["id"] == did)
r = client.get(f"/api/datasets/{did}/rows", params={"limit": 5, "sort": "sales", "desc": True})
check("rows paging + sort", r.status_code == 200 and len(r.json()["rows"]) == 5 and r.json()["rows"][0]["sales"] >= r.json()["rows"][1]["sales"])
check("unknown dataset -> 404", client.get("/api/datasets/aaaaaaaaaaaa").status_code == 404)
check("bad id -> 404", client.get("/api/datasets/..%2F..").status_code == 404)

# aggregation
r = client.post(f"/api/datasets/{did}/aggregate", json={"x": "order_date", "y": "sales", "agg": "sum", "chart_type": "line"})
j = r.json(); check("aggregate time (auto month)", r.status_code == 200 and j["grain"] == "month" and len(j["data"]) == 24, (j.get("grain"), len(j.get("data", []))))
r = client.post(f"/api/datasets/{did}/aggregate", json={"x": "region", "y": "sales", "agg": "mean", "breakdown": "category"})
j = r.json(); check("aggregate category + breakdown", r.status_code == 200 and len(j["series"]) == 3 and len(j["data"]) == 4, j.get("series"))
r = client.post(f"/api/datasets/{did}/aggregate", json={"x": "units", "y": "sales", "chart_type": "scatter"})
check("scatter sample", r.status_code == 200 and len(r.json()["data"]) == 2000)
r = client.post(f"/api/datasets/{did}/aggregate", json={"x": "region", "y": "category", "agg": "sum"})
check("non-numeric y -> 400", r.status_code == 400, r.text)
r = client.post(f"/api/datasets/{did}/aggregate", json={"x": "customer_email", "agg": "count", "limit": 10})
j = r.json(); check("high-cardinality x truncated + Other", r.status_code == 200 and j["truncated"] and j["data"][-1]["x"] == "Other", j.get("truncated"))

# dashboard: AI proposal with one invalid chart, rest filled by rules
FAKE[:] = [json.dumps({"charts": [
    {"title": "Sales trend", "chart_type": "line", "x": "order_date", "y": "sales", "agg": "sum", "breakdown": ""},
    {"title": "Bad", "chart_type": "line", "x": "region", "y": "sales", "agg": "sum"},
]})]
r = client.get(f"/api/datasets/{did}/dashboard"); j = r.json()
check("dashboard 4 charts, invalid dropped", r.status_code == 200 and len(j["charts"]) == 4 and j["source"] == "ai"
      and all(c["title"] != "Bad" for c in j["charts"]), [c["title"] for c in j.get("charts", [])])
n_calls = len(CALLS)
r = client.get(f"/api/datasets/{did}/dashboard")
check("dashboard chart choice cached", r.status_code == 200 and r.json()["source"] == "ai" and len(CALLS) == n_calls)
main._dashboard_specs.clear()
FAKE[:] = [llm.LLMUnavailable("offline")]
r = client.get(f"/api/datasets/{did}/dashboard")
check("dashboard works without AI", r.status_code == 200 and len(r.json()["charts"]) == 4 and r.json()["source"] == "rules")

# global filters: date range + category values, shared by Overview, Explore, Why it changed and Forecast
r = client.get(f"/api/datasets/{did}/filters"); j = r.json()
cats = {c["column"]: c for c in j.get("categories", [])}
check("filter options", r.status_code == 200 and j["dates"] == [{"column": "order_date", "min": "2024-01-01", "max": "2025-12-31"}]
      and {v["value"] for v in cats["region"]["values"]} == {"North", "South", "East", "West"}, j.get("dates"))
north = {"categories": {"region": ["North"]}}
r = client.post(f"/api/datasets/{did}/filters/count", json=north)
check("filter count", r.status_code == 200 and r.json() == {"rows": int((df["Region"] == "North").sum()), "total": len(df)}, r.json())
r = client.post(f"/api/datasets/{did}/aggregate", json={"x": "region", "y": "sales", "agg": "sum", "filters": {"categories": {"region": ["North", "East"]}}})
check("aggregate with category filter", r.status_code == 200 and sorted(d["x"] for d in r.json()["data"]) == ["East", "North"], r.json().get("data"))
y2025 = {"date_column": "order_date", "start": "2025-01-01", "end": "2025-12-31"}
r = client.post(f"/api/datasets/{did}/aggregate", json={"x": "order_date", "y": "sales", "agg": "sum", "chart_type": "line", "grain": "month", "filters": y2025})
j = r.json(); check("aggregate with date filter", r.status_code == 200 and len(j["data"]) == 12 and j["data"][0]["x"] == "2025-01", (len(j.get("data", [])), j.get("data", [{}])[0]))
r = client.post(f"/api/datasets/{did}/aggregate", json={"x": "order_date", "agg": "count", "chart_type": "line", "grain": "day",
                "filters": {"date_column": "order_date", "start": "2025-03-10", "end": "2025-03-11"}})
stored = main.store.get(did).df["order_date"].dt.strftime("%Y-%m-%d").value_counts()
check("date filter end is inclusive", r.status_code == 200 and [d["s0"] for d in r.json()["data"]] == [stored["2025-03-10"], stored["2025-03-11"]], r.json().get("data"))
n_calls = len(CALLS)
r = client.get(f"/api/datasets/{did}/dashboard", params={"filters": json.dumps(north)}); j = r.json()
check("dashboard with filters", r.status_code == 200 and j["rows"] == int((df["Region"] == "North").sum()) and len(j["charts"]) == 4
      and len(CALLS) == n_calls, j.get("rows"))
r = client.post(f"/api/datasets/{did}/forecast", json={"date_column": "order_date", "metric": "sales", "grain": "month",
                "filters": {**y2025, "categories": {"region": ["West"]}}}); j = r.json()
check("forecast with filters (Dec not treated as partial)", r.status_code == 200 and j["rows"][0]["x"] == "2025-01" and j["forecast"][0]["x"] == "2026-01"
      and j["partial_period_dropped"] is None, j.get("partial_period_dropped"))
r = client.post(f"/api/datasets/{did}/forecast", json={"date_column": "order_date", "metric": "sales", "grain": "month",
                "filters": {"date_column": "order_date", "end": "2025-06-15"}}); j = r.json()
check("forecast filter end makes partial period", r.status_code == 200 and j["partial_period_dropped"] == "2025-06" and j["forecast"][0]["x"] == "2025-06", j.get("partial_period_dropped"))
r = client.post(f"/api/datasets/{did}/drivers", json={"date_column": "order_date", "metric": "sales", "grain": "month",
                "filters": {"categories": {"region": ["West"]}}}); j = r.json()
region_rows = [b for b in j.get("breakdowns", []) if b["dimension"] == "region"]
check("drivers with filters", r.status_code == 200 and j["current"]["label"] == "2025-12" and j["change"] < 0 and [x["value"] for x in region_rows[0]["rows"]] == ["West"], j.get("change_pct"))
bad = [
    ("no rows match", {"categories": {"region": ["Mars"]}}),
    ("bad date", {"date_column": "order_date", "start": "not-a-date"}),
    ("start after end", {"date_column": "order_date", "start": "2025-02-01", "end": "2025-01-01"}),
    ("non-date column", {"date_column": "region", "start": "2025-01-01"}),
    ("unknown column", {"categories": {"nope": ["x"]}}),
]
for name, f in bad:
    r = client.post(f"/api/datasets/{did}/aggregate", json={"x": "region", "agg": "count", "filters": f})
    check(f"filter {name} -> 400", r.status_code == 400, r.text[:120])
check("dashboard bad filters JSON -> 400", client.get(f"/api/datasets/{did}/dashboard", params={"filters": "{oops"}).status_code == 400)

# forecast
t = time.time()
r = client.post(f"/api/datasets/{did}/forecast", json={"date_column": "order_date", "metric": "sales", "grain": "month", "horizon": 6})
j = r.json()
check("forecast monthly", r.status_code == 200 and len(j["forecast"]) == 6 and j["forecast"][0]["x"] == "2026-01"
      and all(f["lower"] <= f["value"] <= f["upper"] for f in j["forecast"]), f"{j.get('method')} | backtest {j.get('backtest')} | {time.time() - t:.1f}s")
r = client.post(f"/api/datasets/{did}/forecast", json={"date_column": "order_date", "metric": "sales", "grain": "week"})
j = r.json(); check("forecast weekly", r.status_code == 200 and len(j["forecast"]) == 8, f"{j.get('method')} | {j.get('backtest')}")
r = client.post(f"/api/datasets/{did}/forecast", json={"date_column": "region", "metric": "sales"})
check("forecast non-date -> 400", r.status_code == 400)

# forecast by segment
r = client.post(f"/api/datasets/{did}/forecast/segments", json={"date_column": "order_date", "metric": "sales", "grain": "month",
                                                               "horizon": 3, "segment_by": "region"})
j = r.json(); segs = j.get("segments", [])
check("segment forecast per region", r.status_code == 200 and [s["value"] for s in segs][:1] == ["North"] and len(segs) == 4
      and all(len(s["forecast"]) == 3 and s["forecast"][0]["x"] == "2026-01" for s in segs)
      and abs(sum(s["share"] for s in segs) - 1) < 1e-6 and j["other_segments"] == 0, [(s["value"], round(s["share"], 2)) for s in segs])
r = client.post(f"/api/datasets/{did}/forecast/segments", json={"date_column": "order_date", "metric": "sales", "grain": "month",
                                                               "segment_by": "category", "limit": 2,
                                                               "filters": {"categories": {"region": ["West"]}}})
j = r.json()
check("segment forecast limit + filters", r.status_code == 200 and len(j["segments"]) == 2 and j["other_segments"] == 1
      and j["total_segments"] == 3, {k: j.get(k) for k in ("total_segments", "other_segments", "skipped")})
check("segment by date -> 400", client.post(f"/api/datasets/{did}/forecast/segments", json={
    "date_column": "order_date", "metric": "sales", "segment_by": "order_date"}).status_code == 400)
check("segment by unknown -> 400", client.post(f"/api/datasets/{did}/forecast/segments", json={
    "date_column": "order_date", "metric": "sales", "segment_by": "nope"}).status_code == 400)
# a shop that opened late and one that closed early still line up with the whole date range
shops = pd.DataFrame({"Day": list(pd.date_range("2025-01-01", "2025-12-31", freq="D")) * 2})
shops["Shop"] = ["Old"] * 365 + ["New"] * 365
shops["Amount"] = 100.0
shops = shops[~((shops["Shop"] == "Old") & (shops["Day"] > "2025-09-30")) & ~((shops["Shop"] == "New") & (shops["Day"] < "2025-04-01"))]
buf = io.BytesIO(); shops.to_csv(buf, index=False); buf.seek(0)
shid = client.post("/api/datasets", files={"file": ("shops.csv", buf, "text/csv")}).json()["id"]
r = client.post(f"/api/datasets/{shid}/forecast/segments", json={"date_column": "day", "metric": "amount", "grain": "month", "segment_by": "shop"})
segs = {s["value"]: s for s in r.json().get("segments", [])}
check("segments share one period grid", r.status_code == 200 and set(segs) == {"Old", "New"}
      and all(s["rows"][0]["x"] == "2025-01" and s["forecast"][0]["x"] == "2026-01" for s in segs.values())
      and segs["Old"]["rows"][11]["actual"] == 0 and segs["New"]["rows"][0]["actual"] == 0,
      {k: (s["rows"][0], s["forecast"][0]["x"]) for k, s in segs.items()})
client.delete(f"/api/datasets/{shid}")

# anomaly detection: one week with a big promotion spike, one quiet day
spike = pd.DataFrame({"Day": pd.date_range("2025-01-01", "2025-06-30", freq="D")})
spike["Amount"] = np.random.default_rng(3).normal(1000, 60, len(spike)).round(2)
spike.loc[spike["Day"].between("2025-03-10", "2025-03-16"), "Amount"] *= 3
spike["Shop"] = np.where(spike.index % 2, "A", "B")
buf = io.BytesIO(); spike.to_csv(buf, index=False); buf.seek(0)
r = client.post("/api/datasets", files={"file": ("promo.csv", buf, "text/csv")})
sid = r.json()["id"]; cards = r.json()["profile"]["insights"]
card = next((c for c in cards if c["kind"] == "anomaly"), {})
check("anomaly insight card", card.get("title") == "Unusual week: 2025-03-10" and card.get("tone") == "warning" and "above the usual" in card.get("body", ""), card)
check("no anomaly card on smooth data", not any(c["kind"] == "anomaly" for c in ds["profile"]["insights"]), [c["title"] for c in ds["profile"]["insights"]])
r = client.post(f"/api/datasets/{sid}/aggregate", json={"x": "day", "y": "amount", "agg": "sum", "chart_type": "line", "grain": "week"})
j = r.json(); check("aggregate marks anomalies", r.status_code == 200 and [a["x"] for a in j["anomalies"]] == ["2025-03-10"]
                    and j["anomalies"][0]["direction"] == "high" and j["anomalies"][0]["value"] > 2 * j["anomalies"][0]["expected"], j.get("anomalies"))
r = client.post(f"/api/datasets/{sid}/aggregate", json={"x": "day", "y": "amount", "agg": "sum", "chart_type": "line", "grain": "week",
                                                     "filters": {"date_column": "day", "start": "2025-04-01"}})
check("anomalies follow filters", r.status_code == 200 and r.json()["anomalies"] == [], r.json().get("anomalies"))
r = client.post(f"/api/datasets/{sid}/aggregate", json={"x": "day", "y": "amount", "agg": "sum", "breakdown": "shop", "grain": "week"})
check("no anomaly marks with breakdown", r.status_code == 200 and r.json()["anomalies"] == [])
r = client.post(f"/api/datasets/{sid}/forecast", json={"date_column": "day", "metric": "amount", "grain": "week"})
check("forecast history marks anomalies", r.status_code == 200 and [a["x"] for a in r.json()["anomalies"]] == ["2025-03-10"], r.json().get("anomalies"))
client.delete(f"/api/datasets/{sid}")

# drivers: should find the West drop in Dec 2025
r = client.post(f"/api/datasets/{did}/drivers", json={"date_column": "order_date", "metric": "sales", "grain": "month"})
j = r.json()
top = j.get("top_drivers", [{}])[0]
check("drivers finds West drop", r.status_code == 200 and j["current"]["label"] == "2025-12" and any(d["dimension"] == "region" and d["value"] == "West" and d["delta"] < 0 for d in j["top_drivers"]),
      f"change={j.get('change_pct'):.1f}% drivers={[(d['value'], round(d['delta'])) for d in j['top_drivers']]}")

# chat: query with history
FAKE[:] = [json.dumps({"intent": "query", "sql": "SELECT region, SUM(sales) AS total_sales FROM data GROUP BY 1 ORDER BY 2 DESC"}),
           json.dumps({"answer": "North leads.", "chart": {"type": "bar", "x": "region", "y": ["total_sales"]}, "followups": ["a", "b"]})]
r = client.post(f"/api/datasets/{did}/chat", json={"question": "sales by region", "history": [
    {"role": "user", "content": "hi"}, {"role": "assistant", "content": "hello", "sql": "SELECT 1"}]})
j = r.json()
check("chat query + chart", r.status_code == 200 and j["chart"]["type"] == "bar" and len(j["data"]) == 4 and j["sql"].startswith("SELECT"), j.get("chart"))
check("chat sends history", any("SQL used: SELECT 1" in m["content"] for m in CALLS[-2] if isinstance(m, dict)))
# chat: "Open in Explore" settings are read from the SQL, and redraw the same numbers
def ask(sql, x, y, kind="bar"):
    FAKE[:] = [json.dumps({"intent": "query", "sql": sql}),
               json.dumps({"answer": "ok", "chart": {"type": kind, "x": x, "y": [y]}, "followups": []})]
    return client.post(f"/api/datasets/{did}/chat", json={"question": "draw this chart"}).json()
def redraw(e):
    return client.post(f"/api/datasets/{did}/aggregate", json=e).json()["data"]
check("chat explore settings", j["explore"] == {"chart_type": "bar", "x": "region", "y": "sales", "agg": "sum", "breakdown": None, "grain": None, "filters": None}
      and np.allclose([d["s0"] for d in redraw(j["explore"])], [d["total_sales"] for d in j["data"]]), j.get("explore"))
j = ask("""SELECT strftime(date_trunc('month', order_date), '%Y-%m') AS month, ROUND(AVG(sales), 1) AS avg_sales FROM data
           WHERE region ILIKE 'east' AND lower(category) IN ('office', 'furniture') AND order_date >= DATE '2025-01-01' AND order_date < '2025-07-01'
           GROUP BY 1 ORDER BY 1""", "month", "avg_sales", "line"); e = j["explore"]
check("explore: month, average, filters", e and (e["x"], e["y"], e["agg"], e["grain"], e["chart_type"]) == ("order_date", "sales", "mean", "month", "line")
      and e["filters"] == {"date_column": "order_date", "start": "2025-01-01", "end": "2025-06-30", "categories": {"region": ["East"], "category": ["Furniture", "Office"]}}
      and [d["x"] for d in redraw(e)] == [d["month"] for d in j["data"]], e)
e = ask("SELECT date_trunc('quarter', order_date) AS q, region, COUNT(*) AS n FROM data WHERE year(order_date) = 2025 GROUP BY ALL ORDER BY q", "q", "n", "line")["explore"]
check("explore: split and row count", e and (e["breakdown"], e["agg"], e["y"], e["grain"]) == ("region", "count", None, "quarter") and e["filters"]["end"] == "2025-12-31", e)
e = ask("SELECT units, sales FROM data LIMIT 100", "units", "sales", "scatter")["explore"]
check("explore: scatter", e and (e["chart_type"], e["x"], e["y"]) == ("scatter", "units", "sales"), e)
e = ask("SELECT region, SUM(sales) AS t FROM data GROUP BY 1 ORDER BY 2 DESC LIMIT 2", "region", "t")["explore"]
check("explore: top 2", e and e["x"] == "region", e)
unsupported = {
    "expression": "SELECT region, SUM(sales) / SUM(units) AS t FROM data GROUP BY 1",
    "distinct": "SELECT region, COUNT(DISTINCT category) AS t FROM data GROUP BY 1",
    "number filter": "SELECT region, SUM(sales) AS t FROM data WHERE units > 5 GROUP BY 1",
    "or": "SELECT region, SUM(sales) AS t FROM data WHERE region = 'East' OR category = 'Office' GROUP BY 1",
    "having": "SELECT region, SUM(sales) AS t FROM data GROUP BY 1 HAVING SUM(sales) > 1",
    "cte": "WITH a AS (SELECT * FROM data WHERE units > 5) SELECT region, SUM(sales) AS t FROM a GROUP BY 1",
    "nulls skipped": "SELECT region, COUNT(discount) AS t FROM data GROUP BY 1",
    "month of year": "SELECT month(order_date) AS region, SUM(sales) AS t FROM data GROUP BY 1",
    "last months only": "SELECT date_trunc('month', order_date) AS region, SUM(sales) AS t FROM data GROUP BY 1 ORDER BY 1 DESC LIMIT 3",
}
offered = {}
for name, sql in unsupported.items():
    j = ask(sql, "region", "t")
    if j["explore"] is not None or len(j["data"]) < 2:
        offered[name] = (j["explore"], len(j["data"]), j.get("error"))
check("explore: not offered when it can't match", not offered, offered)
# chat: forecast intent goes to the ETS engine
FAKE[:] = [json.dumps({"intent": "forecast", "forecast": {"metric": "sales", "agg": "sum", "date_column": "order_date", "grain": "month", "horizon": 3}})]
r = client.post(f"/api/datasets/{did}/chat", json={"question": "forecast sales"}); j = r.json()
check("chat forecast intent", r.status_code == 200 and j["chart"]["type"] == "forecast" and len(j["forecast"]["forecast"]) == 3, j.get("answer", "")[:80])
# chat: vague input gets a clarifying question (no LLM call), with 3 suggested questions
n_calls = len(CALLS); FAKE[:] = []
r = client.post(f"/api/datasets/{did}/chat", json={"question": "ist"}); j = r.json()
check("chat vague -> clarify", r.status_code == 200 and j["intent"] == "clarify" and len(j["followups"]) == 3 and j["sql"] is None and len(CALLS) == n_calls, j.get("answer"))
r = client.post(f"/api/datasets/{did}/chat", json={"question": "??"})
check("chat symbols -> clarify", r.json()["intent"] == "clarify")
FAKE[:] = [json.dumps({"intent": "chat", "reply": "Hello!"})]
r = client.post(f"/api/datasets/{did}/chat", json={"question": "hi"})
check("chat greeting not clarify", r.json()["intent"] == "chat" and r.json()["answer"] == "Hello!", r.json().get("answer"))
# a short follow-up inside a conversation goes to the planner, which may itself ask to clarify
FAKE[:] = [json.dumps({"intent": "clarify", "reply": "Do you mean sales by month?", "suggestions": ["Show sales by month", 3]})]
r = client.post(f"/api/datasets/{did}/chat", json={"question": "ist", "history": [{"role": "user", "content": "sales by region"}]}); j = r.json()
check("chat planner clarify", j["intent"] == "clarify" and j["answer"] == "Do you mean sales by month?" and j["followups"][0] == "Show sales by month" and len(j["followups"]) == 3, j.get("followups"))
# chat: sandbox still blocks file access
FAKE[:] = [json.dumps({"intent": "query", "sql": "SELECT * FROM read_text('../README.md')"}),
           json.dumps({"intent": "query", "sql": "SELECT * FROM read_text('../README.md')"})]
r = client.post(f"/api/datasets/{did}/chat", json={"question": "show the readme file"})
check("chat sandbox blocks files", r.status_code == 200 and r.json()["intent"] == "query" and r.json()["data"] == [] and "Asyst" not in r.text)
FAKE[:] = [llm.LLMUnavailable("no key")]
check("chat AI offline -> 503", client.post(f"/api/datasets/{did}/chat", json={"question": "total sales"}).status_code == 503)

# chat streaming: the answer text arrives in pieces (Server-Sent Events), then the full response
def stream(question, **body):
    r = client.post(f"/api/datasets/{did}/chat/stream", json={"question": question, **body})
    events = [(b.split("\n")[0].removeprefix("event: "), json.loads(b.split("\n")[1].removeprefix("data: "))) for b in r.text.strip().split("\n\n")]
    return r, events, "".join(d["text"] for e, d in events if e == "text")
by_region = json.dumps({"intent": "query", "sql": "SELECT region, SUM(sales) AS total_sales FROM data GROUP BY 1 ORDER BY 2 DESC"})
said = 'North leads "all" regions.\n\nIt made 5 \u20ac more \U0001f600 than C:\\temp.'
narrated = json.dumps({"answer": said, "chart": {"type": "bar", "x": "region", "y": ["total_sales"]}, "followups": ["a"]})
FAKE[:] = [by_region, narrated]
r, events, text = stream("sales by region"); done = events[-1][1]
check("stream: text in pieces, then the answer", r.headers["content-type"].startswith("text/event-stream") and text == said and len(events) > 10
      and events[-1][0] == "done" and done["answer"] == said and done["chart"]["type"] == "bar" and len(done["data"]) == 4, events[:3])
FAKE[:] = [by_region, narrated]
plain = client.post(f"/api/datasets/{did}/chat", json={"question": "sales by region"}).json()
check("stream: same response as without streaming", {**plain, "chat_id": 0} == {**done, "chat_id": 0})
saved = client.get(f"/api/datasets/{did}/chats/{done['chat_id']}").json()["messages"]
check("stream: answer is saved", [m["content"] for m in saved] == ["sales by region", said])
FAKE[:] = [by_region, '{"answer": "Half an ans" + x}', narrated]
_, events, _ = stream("sales by region"); kinds = [e for e, _ in events]
check("stream: unusable JSON is withdrawn and redone", kinds.count("reset") == 1 and "text" in kinds[:kinds.index("reset")] and events[-1][1]["answer"] == said, kinds)
FAKE[:] = [by_region, ('{"answer": "North le', llm.LLMUnavailable("connection lost"))]
_, events, text = stream("sales by region")
check("stream: AI lost half-way still gives the result", text == "North le" and events[-1][0] == "done" and events[-1][1]["answer"] == "The query returned 4 rows."
      and len(events[-1][1]["data"]) == 4, events[-1])
FAKE[:] = [json.dumps({"intent": "forecast", "forecast": {"metric": "sales", "agg": "sum", "date_column": "order_date", "grain": "month", "horizon": 3}}), "Sales will grow."]
_, events, text = stream("forecast sales")
check("stream: forecast", text == "Sales will grow." == events[-1][1]["answer"] and events[-1][1]["chart"]["type"] == "forecast", text)
FAKE[:] = [llm.LLMUnavailable("no key")]
r, events, _ = stream("total sales")
check("stream: AI offline -> error event", len(events) == 1 and events[0][0] == "error" and events[0][1]["status"] == 503 and "AI" in events[0][1]["detail"], events)
check("stream: unknown chat -> 404", client.post(f"/api/datasets/{did}/chat/stream", json={"question": "x", "chat_id": "0" * 12}).status_code == 404)
partials = [llm.partial_string(narrated[:i], "answer") for i in range(len(narrated) + 1)]
check("stream: text only ever grows", all(b.startswith(a) for a, b in zip(partials, partials[1:])) and partials[-1] == said)
def chunk(*content):
    return types.SimpleNamespace(choices=[types.SimpleNamespace(delta=types.SimpleNamespace(content=c)) for c in content])
create = lambda **kw: iter([chunk(None), chunk("Hel"), chunk(), chunk("lo")]) if kw["stream"] else None
real_client, llm._client = llm._client, lambda: types.SimpleNamespace(chat=types.SimpleNamespace(completions=types.SimpleNamespace(create=create)))
check("stream: provider chunks are read", list(real_stream([])) == ["Hel", "lo"])
llm._client = real_client

# chat history: every answer is saved with its dataset; a saved chat reopens as it was and can be continued
def ask(question, d=did, **body):
    return client.post(f"/api/datasets/{d}/chat", json={"question": question, **body})
def saved_chats(d=did):
    return client.get(f"/api/datasets/{d}/chats").json()["chats"]
n_before = len(saved_chats())
FAKE[:] = [llm.LLMUnavailable("no key")]
ask("total sales")
check("failed questions aren't saved", n_before > 0 and len(saved_chats()) == n_before, n_before)
first = ask("ist").json()
FAKE[:] = [json.dumps({"intent": "query", "sql": "SELECT region, SUM(sales) AS total_sales FROM data GROUP BY 1 ORDER BY 2 DESC"}),
           json.dumps({"answer": "North leads.", "chart": {"type": "bar", "x": "region", "y": ["total_sales"]}, "followups": ["a"]})]
second = ask("Sales by region for bob@example.com", chat_id=first["chat_id"]).json()
listed = saved_chats()
check("chat continues in the same saved chat", second["chat_id"] == first["chat_id"] and len(listed) == n_before + 1 and listed[0]["id"] == first["chat_id"]
      and listed[0]["questions"] == 2 and listed[0]["title"] == "Sales by region for [REDACTED_EMAIL]", listed[0])
r = client.get(f"/api/datasets/{did}/chats/{first['chat_id']}"); msgs = r.json().get("messages", [])
check("saved chat has the full answers", [m["role"] for m in msgs] == ["user", "assistant"] * 2 and msgs[0]["content"] == "ist"
      and msgs[3]["response"] == {k: v for k, v in second.items() if k != "chat_id"} and msgs[3]["response"]["explore"], str(msgs)[-160:])
FAKE[:] = [json.dumps({"intent": "chat", "reply": "Because."})]
ask("why", chat_id=first["chat_id"], history=[{"role": "user", "content": "not this"}])
sent = " ".join(m["content"] for m in CALLS[-1][1:])
check("follow-up uses the saved turns", "North leads." in sent and "SUM(sales)" in sent and "not this" not in sent, sent)
import chats
bad_ids = [client.get(f"/api/datasets/{did}/chats/{c}").status_code for c in ("0" * 12, "..%5C..%5Cx", "nope")]
check("unknown chat -> 404", set(bad_ids) == {404} and ask("sales", chat_id="0" * 12).status_code == 404
      and client.get("/api/datasets/000000000000/chats").status_code == 404, bad_ids)
check("saved chats aren't listed as datasets", all(len(d["id"]) == 12 for d in client.get("/api/datasets").json()))
r = client.post("/api/datasets", files={"file": ("chatty.csv", "region,amount\n" + "\n".join(f"{'NS'[i % 2]},{i % 7 + 0.5}" for i in range(40)), "text/csv")})
cid = r.json()["id"]
check("chats belong to one dataset", saved_chats(cid) == [] and client.get(f"/api/datasets/{cid}/chats/{first['chat_id']}").status_code == 404)
FAKE[:] = [json.dumps({"intent": "query", "sql": "SELECT region, SUM(amount) AS total FROM data GROUP BY 1"}),
           json.dumps({"answer": "S.", "chart": {"type": "bar", "x": "region", "y": ["total"]}})]
j = ask("amount by region", cid).json()
client.patch(f"/api/datasets/{cid}/columns/amount", json={"name": "cost"})
m = client.get(f"/api/datasets/{cid}/chats/{j['chat_id']}").json()["messages"][1]["response"]
check("renamed column: answer kept, Explore link dropped", j["explore"] and m["explore"] is None and m["data"] == j["data"], m)
chats.MAX_CHATS = 3
ids = [ask("??", cid).json()["chat_id"] for _ in range(3)]
check("oldest chats are removed over the limit", [c["id"] for c in saved_chats(cid)] == ids[::-1], saved_chats(cid))
r = client.delete(f"/api/datasets/{cid}/chats/{ids[0]}")
check("delete a chat", r.status_code == 200 and [c["id"] for c in saved_chats(cid)] == [ids[2], ids[1]]
      and client.delete(f"/api/datasets/{cid}/chats/{ids[0]}").status_code == 404)
check("a chat deleted mid-answer stays deleted", chats.append(cid, ids[0], "q", {"intent": "chat", "answer": "a"}) is None and len(saved_chats(cid)) == 2)
client.delete(f"/api/datasets/{cid}")
check("deleting a dataset deletes its chats", not os.path.exists(os.path.join(os.environ["DATA_DIR"], "chats", cid))
      and chats.append(cid, None, "q", {"intent": "chat", "answer": "a"}) is None)

# regression + AutoML
r = client.post(f"/api/datasets/{did}/regression", json={}); j = r.json()
check("regression", r.status_code == 200 and j["target"] == "sales" and j["effects"], f"R2={j.get('final', {}) and j['final']['r_squared']:.3f} top={j['effects'][0]['feature'] if j.get('effects') else None}" if r.status_code == 200 else r.text)
t = time.time()
r = client.post(f"/api/datasets/{did}/ml/train", json={"target": "sales"}); j = r.json()
check("automl regression", r.status_code == 200 and j["task"] == "regression" and j["simulator"], f"best={j.get('best')} score={j['leaderboard'][0]['score']:.3f} top={[f['feature'] for f in j['importances'][:3]]} {time.time() - t:.1f}s" if r.status_code == 200 else r.text)
inputs = {f["name"]: (f["median"] if f["type"] == "numeric" else f["mode"]) for f in j.get("simulator", [])}
r = client.post(f"/api/datasets/{did}/ml/predict", json={"inputs": inputs})
check("predict", r.status_code == 200 and isinstance(r.json()["prediction"], float), r.text)
r = client.post(f"/api/datasets/{did}/ml/train", json={"target": "region"}); j = r.json()
check("automl classification", r.status_code == 200 and j["task"] == "classification", j.get("best") if r.status_code == 200 else r.text)
r = client.post(f"/api/datasets/{did}/ml/predict", json={"inputs": {}})
check("predict probabilities", r.status_code == 200 and "probabilities" in r.json(), r.text[:120])

# persistence: drop cache, load from Parquet
import store
store._cache.clear()
r = client.get(f"/api/datasets/{did}")
check("reload from disk", r.status_code == 200 and r.json()["rows"] == ds["rows"])
r = client.post(f"/api/datasets/{did}/aggregate", json={"x": "order_date", "y": "sales", "chart_type": "line"})
check("dates survive Parquet", r.status_code == 200 and r.json()["x_kind"] == "time")

# answer language: AI texts, insight cards and chat replies in Hindi or Tamil, chosen per request
import re
TA, HI = {"X-Answer-Language": "ta"}, {"X-Answer-Language": "hi"}
tamil, hindi = (lambda t: bool(re.search("[\u0b80-\u0bff]", t))), (lambda t: bool(re.search("[\u0900-\u097f]", t)))
def prompt_text():
    return " ".join(m["content"] for m in CALLS[-1])
english = client.get(f"/api/datasets/{did}").json()
FAKE[:] = [llm.LLMUnavailable("offline")]
j = client.get(f"/api/datasets/{did}", headers=TA).json()
check("language: AI offline keeps the English summary", j["insight"] == english["insight"] and tamil(j["profile"]["insights"][0]["title"]), j["insight"])
FAKE[:] = ["\u0b9a\u0bc1\u0bb0\u0bc1\u0b95\u0bcd\u0b95\u0bae\u0bcd"]
j = client.get(f"/api/datasets/{did}", headers=TA).json(); p = j["profile"]
cards = p["insights"]
check("language: Tamil summary and cards", tamil(j["insight"]) and "in Tamil" in prompt_text() and all(tamil(c["title"] + c["body"]) for c in cards)
      and [c["kind"] for c in cards] == [c["kind"] for c in english["profile"]["insights"]], [c["title"] for c in cards])
check("language: quality notes and suggested questions", all(tamil(a["message"]) and a["column"] in a["message"] for a in p["anomalies"])
      and len(p["anomalies"]) > 0 and len(p["suggested_questions"]) == 4 and all(map(tamil, p["suggested_questions"])), p["suggested_questions"])
numbers = lambda text: sorted(re.findall(r"\d+(?:\.\d+)?", text))
check("language: same numbers as in English", all(numbers(a["title"] + " " + a["body"]) == numbers(b["title"] + " " + b["body"])
      for a, b in zip(cards, english["profile"]["insights"])) and [numbers(a["message"]) for a in p["anomalies"]] == [numbers(a["message"]) for a in english["profile"]["anomalies"]])
n_calls = len(CALLS); store._cache.clear()
again = client.get(f"/api/datasets/{did}", headers=TA).json()
check("language: translation is saved, English unchanged", again == j and client.get(f"/api/datasets/{did}").json() == english
      and client.get(f"/api/datasets/{did}", headers={"X-Answer-Language": "xx"}).json() == english and len(CALLS) == n_calls, len(CALLS) - n_calls)
FAKE[:] = []
r = client.post("/api/datasets", files={"file": ("lang.csv", "region,amount\n" + "\n".join(f"{'NS'[i % 2]},{i % 7 + 0.5}" for i in range(40)), "text/csv")}, headers=HI)
lid = r.json()["id"]
check("language: upload in Hindi", r.status_code == 200 and "in Hindi" in prompt_text() and all(hindi(c["title"]) for c in r.json()["profile"]["insights"]), r.json()["profile"]["insights"])
r = client.patch(f"/api/datasets/{lid}/columns/amount", json={"name": "cost"}, headers=HI); cards = r.json()["profile"]["insights"]
check("language: texts follow a renamed column", cards and any("cost" in c["body"] for c in cards) and not any("amount" in c["title"] + c["body"] for c in cards), cards)
client.delete(f"/api/datasets/{lid}")
j = client.post(f"/api/datasets/{did}/chat", json={"question": "ist"}, headers=TA).json()
check("language: clarifying question", tamil(j["answer"]) and "ist" in j["answer"] and len(j["followups"]) == 3 and all(map(tamil, j["followups"])), j["answer"])
FAKE[:] = [by_region, narrated]
client.post(f"/api/datasets/{did}/chat/stream", json={"question": "sales by region"}, headers=HI)
check("language: AI is told to answer in it", all("in Hindi" in " ".join(m["content"] for m in c) for c in CALLS[-2:]))
FAKE[:] = [by_region, narrated]
client.post(f"/api/datasets/{did}/chat", json={"question": "sales by region"})
check("language: English prompts are unchanged", not any("in English" in " ".join(m["content"] for m in c) or "0-9" in " ".join(m["content"] for m in c) for c in CALLS[-2:]))
FAKE[:] = [by_region, llm.LLMUnavailable("offline")]
j = client.post(f"/api/datasets/{did}/chat", json={"question": "sales by region"}, headers=HI).json()
check("language: fallback answer", hindi(j["answer"]) and "4" in j["answer"], j["answer"])
FAKE[:] = [json.dumps({"intent": "forecast", "forecast": {"metric": "sales", "agg": "sum", "date_column": "order_date", "grain": "month", "horizon": 3}})]
j = client.post(f"/api/datasets/{did}/chat", json={"question": "forecast sales"}, headers=TA).json()
check("language: forecast answer", "in Tamil" in prompt_text() and all(map(tamil, j["followups"])), j["followups"])
client.post(f"/api/datasets/{did}/drivers", json={"date_column": "order_date", "metric": "sales", "grain": "month"}, headers=HI)
check("language: why it changed", "in Hindi" in prompt_text())
client.post(f"/api/datasets/{did}/regression", json={}, headers=TA)
check("language: regression", "in Tamil" in prompt_text())
import language, string
fields = lambda t: {f for _, f, _, _ in string.Formatter().parse(t) if f}
grain_fields = lambda t: {"grain" if f.startswith("grain") else f for f in fields(t)}
gaps = [(l, k) for l in ("hi", "ta") for k, t in language.TEXTS["en"].items()
        if grain_fields(language.TEXTS[l].get(k, "")) != grain_fields(t) - ({"n"} if k == "unusual_one_more" else set())]
used = {g: language.say(l, k, grain=g, **{f: "1" for f in fields(t) if not f.startswith("grain")})
        for l in ("en", "hi", "ta") for k, t in language.TEXTS[l].items() if any(f.startswith("grain") for f in fields(t)) for g in main.analytics.GRAINS}
check("language: every sentence is translated with the same values", not gaps and all(set(language.TEXTS[l]) == set(language.TEXTS["en"]) for l in ("hi", "ta")) and len(used) == 5, gaps)

# small / awkward files
r = client.post("/api/datasets", files={"file": ("tiny.CSV", io.BytesIO(b"name,score\nA,1\nB,2\n"), "text/csv")})
check("tiny upper-case CSV", r.status_code == 200, r.text[:120])
r = client.post("/api/datasets", files={"file": ("bad.txt", io.BytesIO(b"x"), "text/plain")})
check("bad extension -> 400", r.status_code == 400)
r = client.post("/api/datasets", files={"file": ("empty.csv", io.BytesIO(b"a,b\n"), "text/csv")})
check("empty file -> 400", r.status_code == 400, r.text[:100])
# smarter file reading: delimiters, encodings, Excel sheets
check("comma CSV source info", ds["profile"].get("source") == {"format": "csv", "encoding": "utf-8", "delimiter": "comma"}, ds["profile"].get("source"))
semi = "Region;Sales;Note\nNorth;1,5;a\nSouth;2,25;b, c\nEast;3;d\n".encode("utf-8")
r = client.post("/api/datasets", files={"file": ("semi.csv", io.BytesIO(semi), "text/csv")})
j = r.json() if r.status_code == 200 else {}
cols = {c["name"]: c for c in j.get("profile", {}).get("columns", [])}
check("semicolon CSV + decimal commas", r.status_code == 200 and j["columns"] == 3 and j["profile"]["source"]["delimiter"] == "semicolon"
      and cols["sales"]["role"] == "metric" and abs(cols["sales"]["stats"]["sum"] - 6.75) < 1e-9, r.text[:160])
tab = "city\tamount\nZürich\t10\nSão Paulo\t20\nMalmö\t30\n".encode("cp1252")
r = client.post("/api/datasets", files={"file": ("tab.csv", io.BytesIO(tab), "text/csv")})
j = r.json() if r.status_code == 200 else {}
r2 = client.get(f"/api/datasets/{j.get('id')}/rows") if j else None
check("tab CSV in Windows-1252", r.status_code == 200 and j["columns"] == 2 and j["profile"]["source"] == {"format": "csv", "encoding": "cp1252", "delimiter": "tab"}
      and r2.json()["rows"][0]["city"] == "Zürich", r.text[:160])
pipe = "a|b|c\n1|2|3\n4|5|6\n".encode("utf-8-sig")
r = client.post("/api/datasets", files={"file": ("pipe.csv", io.BytesIO(pipe), "text/csv")})
check("pipe CSV with BOM", r.status_code == 200 and r.json()["columns"] == 3 and [c["name"] for c in r.json()["profile"]["columns"]] == ["a", "b", "c"], r.text[:160])
xbuf = io.BytesIO()
with pd.ExcelWriter(xbuf, engine="openpyxl") as w:
    pd.DataFrame({"note": ["readme"]}).to_excel(w, sheet_name="Info", index=False)
    pd.DataFrame({"month": ["Jan", "Feb", "Mar"], "sales": [10, 20, 30]}).to_excel(w, sheet_name="Sales", index=False)
xbytes = xbuf.getvalue()
XL = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
r = client.post("/api/datasets/sheets", files={"file": ("book.xlsx", io.BytesIO(xbytes), XL)})
check("list Excel sheets", r.status_code == 200 and r.json()["sheets"] == ["Info", "Sales"], r.text[:120])
r = client.post("/api/datasets/sheets", files={"file": ("t.csv", io.BytesIO(b"a,b\n1,2\n"), "text/csv")})
check("CSV has no sheets", r.status_code == 200 and r.json()["sheets"] == [], r.text[:120])
r = client.post("/api/datasets", files={"file": ("book.xlsx", io.BytesIO(xbytes), XL)}, data={"sheet": "Sales"})
j = r.json() if r.status_code == 200 else {}
check("upload chosen sheet", r.status_code == 200 and j["rows"] == 3 and j["name"] == "book.xlsx (Sales)"
      and j["profile"]["source"]["sheet"] == "Sales", r.text[:160])
r = client.post("/api/datasets", files={"file": ("book.xlsx", io.BytesIO(xbytes), XL)})
check("no sheet -> first sheet", r.status_code == 200 and r.json()["profile"]["source"]["sheet"] == "Info", r.text[:120])
r = client.post("/api/datasets", files={"file": ("book.xlsx", io.BytesIO(xbytes), XL)}, data={"sheet": "Nope"})
check("unknown sheet -> 400", r.status_code == 400 and "Sales" in r.json()["detail"], r.text[:120])

# column type overrides + rename (Data page)
cbuf = "store,code,year,amount,when\nA,101,2023,\"1,200\",2024-01-05\nB,102,2024,300,2024-02-05\nA,103,2023,50,2024-03-05\nC,104,2024,75,2024-04-05\n"
r = client.post("/api/datasets", files={"file": ("roles.csv", io.BytesIO(cbuf.encode()), "text/csv")})
cid = r.json()["id"]
cols = {c["name"]: c for c in r.json()["profile"]["columns"]}
check("override setup: amount is text", cols["amount"]["role"] != "metric" and cols["year"]["role"] == "metric", {k: v["role"] for k, v in cols.items()})
r = client.patch(f"/api/datasets/{cid}/columns/amount", json={"role": "metric"}); j = r.json()
cols = {c["name"]: c for c in j.get("profile", {}).get("columns", [])}
check("text -> number (thousand separators)", r.status_code == 200 and cols["amount"]["role"] == "metric" and cols["amount"]["overridden"]
      and cols["amount"]["stats"]["sum"] == 1625 and "amount" in j["profile"]["roles"]["metrics"], r.text[:160])
r = client.patch(f"/api/datasets/{cid}/columns/year", json={"role": "dimension"}); j = r.json()
cols = {c["name"]: c for c in j.get("profile", {}).get("columns", [])}
check("number -> category", r.status_code == 200 and cols["year"]["role"] == "dimension" and "year" in j["profile"]["roles"]["dimensions"]
      and {t["value"] for t in cols["year"]["stats"]["top"]} == {"2023", "2024"}, r.text[:160])
r = client.post(f"/api/datasets/{cid}/aggregate", json={"x": "year", "y": "amount", "agg": "sum"})
check("chart uses new roles", r.status_code == 200 and {d["x"]: d["s0"] for d in r.json().get("data", [])} == {"2023": 1250, "2024": 375}, r.text[:160])
r = client.patch(f"/api/datasets/{cid}/columns/code", json={"role": "id", "name": "Store Code"}); j = r.json()
cols = {c["name"]: c for c in j.get("profile", {}).get("columns", [])}
check("mark ID + rename", r.status_code == 200 and "store_code" in cols and "code" not in cols and cols["store_code"]["role"] == "id"
      and "store_code" not in j["profile"]["roles"]["metrics"], r.text[:160])
r = client.patch(f"/api/datasets/{cid}/columns/when", json={"role": "text"}); j = r.json()
check("date -> text", r.status_code == 200 and j["profile"]["roles"]["dates"] == [], r.text[:160])
r = client.patch(f"/api/datasets/{cid}/columns/when", json={"role": "date", "name": "order_day"}); j = r.json()
check("text -> date + rename", r.status_code == 200 and j["profile"]["roles"]["dates"] == ["order_day"], r.text[:160])
check("bad conversion -> 400", client.patch(f"/api/datasets/{cid}/columns/store", json={"role": "metric"}).status_code == 400)
check("number to date (not years) -> 400", client.patch(f"/api/datasets/{cid}/columns/amount", json={"role": "date"}).status_code == 400)
check("rename clash -> 400", client.patch(f"/api/datasets/{cid}/columns/store", json={"name": "amount"}).status_code == 400)
check("unknown column -> 404", client.patch(f"/api/datasets/{cid}/columns/nope", json={"role": "text"}).status_code == 404)
check("empty change -> 400", client.patch(f"/api/datasets/{cid}/columns/store", json={}).status_code == 400)
check("bad role -> 422", client.patch(f"/api/datasets/{cid}/columns/store", json={"role": "money"}).status_code == 422)
store._cache.clear()
j = client.get(f"/api/datasets/{cid}").json()
cols = {c["name"]: c["role"] for c in j["profile"]["columns"]}
check("overrides survive reload", cols == {"store": "dimension", "store_code": "id", "year": "dimension", "amount": "metric", "order_day": "date"}, cols)

# cleaning suggestions with approval (new dataset version, original untouched)
lines = ["region,team,amount"]
for i in range(30):
    region = ["North", "north", "NORTH ", "South"][i % 4] if i < 12 else ["North", "South"][i % 2]
    amount = "" if i in (3, 7) else (5000 if i == 10 else 100 + i)
    team = "" if i == 5 else ["A", "B"][i % 2]
    lines.append(f"{region},{team},{amount}")
r = client.post("/api/datasets", files={"file": ("messy.csv", io.BytesIO("\n".join(lines).encode()), "text/csv")})
mid = r.json()["id"]
r = client.get(f"/api/datasets/{mid}/correlations"); j = r.json()
check("correlation needs 2 number columns", r.status_code == 200 and j["columns"] == ["amount"] and j["matrix"] == []
      and j["pairs"] == [] and "only one" in j["message"], j)
r = client.get(f"/api/datasets/{mid}/fixes"); fixes = {f["id"]: f for f in r.json().get("fixes", [])}
check("fixes suggested", r.status_code == 200 and {"merge_categories:region", "fill_missing:amount", "drop_missing:amount",
      "cap_outliers:amount", "fill_missing:team"} <= set(fixes), list(fixes))
check("merge groups spellings", fixes.get("merge_categories:region", {}).get("affected_rows") == 6
      and fixes["merge_categories:region"]["groups"][0]["keep"] == "North", fixes.get("merge_categories:region"))
check("merge suggested first", r.json()["fixes"][0]["kind"] == "merge_categories")
r = client.post(f"/api/datasets/{mid}/fixes", json={"fix_id": "merge_categories:region"}); v2 = r.json()
cols = {c["name"]: c for c in v2.get("profile", {}).get("columns", [])}
check("apply merge -> new version", r.status_code == 200 and v2["id"] != mid and v2["parent_id"] == mid and v2["version"] == 2
      and v2["name"] == "messy.csv (v2)" and cols["region"]["unique"] == 2 and len(v2["fixes"]) == 1, r.text[:200])
orig = {c["name"]: c for c in client.get(f"/api/datasets/{mid}").json()["profile"]["columns"]}
check("original untouched", orig["region"]["unique"] == 4)
check("merge no longer suggested", "merge_categories:region" not in {f["id"] for f in client.get(f"/api/datasets/{v2['id']}/fixes").json()["fixes"]})
r = client.post(f"/api/datasets/{v2['id']}/fixes", json={"fix_id": "fill_missing:amount"}); v3 = r.json()
cols = {c["name"]: c for c in v3.get("profile", {}).get("columns", [])}
check("fill missing with median", r.status_code == 200 and v3["version"] == 3 and v3["name"] == "messy.csv (v3)"
      and cols["amount"]["null_count"] == 0 and [f["id"] for f in v3["fixes"]] == ["merge_categories:region", "fill_missing:amount"], r.text[:200])
r = client.post(f"/api/datasets/{v3['id']}/fixes", json={"fix_id": "cap_outliers:amount"}); j = r.json()
cols = {c["name"]: c for c in j.get("profile", {}).get("columns", [])}
check("cap outliers", r.status_code == 200 and cols["amount"]["stats"]["max"] < 5000 and j["rows"] == v3["rows"], r.text[:200])
r = client.post(f"/api/datasets/{mid}/fixes", json={"fix_id": "drop_missing:amount"})
check("drop rows with missing", r.status_code == 200 and r.json()["rows"] == 28, r.text[:120])
r = client.post(f"/api/datasets/{mid}/fixes", json={"fix_id": "fill_missing:team"})
check("fill missing category", r.status_code == 200 and any(t["value"] == "Unknown" for c in r.json()["profile"]["columns"]
      if c["name"] == "team" for t in c["stats"]["top"]), r.text[:160])
check("unknown fix -> 404", client.post(f"/api/datasets/{mid}/fixes", json={"fix_id": "cap_outliers:region"}).status_code == 404)
store._cache.clear()
j = client.get(f"/api/datasets/{v3['id']}").json()
check("version info survives reload", j["parent_id"] == v2["id"] and j["version"] == 3 and len(j["fixes"]) == 2, {k: j.get(k) for k in ("parent_id", "version")})

# custom metrics: defined once, usable in Explore, Forecast and the chat schema
import chatbot
r = client.post(f"/api/datasets/{did}/metrics", json={"name": "Revenue", "formula": "Units * Unit Price"}); j = r.json()
cols = {c["name"]: c for c in j.get("profile", {}).get("columns", [])}
check("add metric", r.status_code == 200 and cols.get("revenue", {}).get("formula") == "units * unit_price"
      and cols["revenue"]["role"] == "metric" and "revenue" in j["profile"]["roles"]["metrics"], r.text[:200])
check("main metric unchanged", j["profile"]["roles"]["default_metric"] == "sales", j["profile"]["roles"]["default_metric"])
row = client.get(f"/api/datasets/{did}/rows", params={"limit": 1}).json()["rows"][0]
check("metric computed per row", abs(row["revenue"] - row["units"] * row["unit_price"]) < 1e-6, row)
r = client.post(f"/api/datasets/{did}/metrics", json={"name": "margin", "formula": "(sales - revenue) / sales"})
check("metric on a metric", r.status_code == 200 and any(c["name"] == "margin" for c in r.json()["profile"]["columns"]), r.text[:160])
r = client.get(f"/api/datasets/{did}/correlations"); j = r.json()
cols = j.get("columns", []); m = j.get("matrix", [])
check("correlation matrix", r.status_code == 200 and {"units", "unit_price", "sales", "revenue", "margin"} <= set(cols)
      and "order_id" not in cols and len(m) == len(cols) and all(len(row) == len(cols) for row in m)
      and all(m[i][i] is None for i in range(len(cols))) and m[0][1] == m[1][0], cols)
ix = {c: i for i, c in enumerate(cols)}
r_us = m[ix["units"]][ix["sales"]] if {"units", "sales"} <= set(ix) else None
check("units and sales move together", r_us is not None and 0.3 < r_us <= 1, r_us)
pairs = j.get("pairs", [])
check("strongest pairs in plain words", 0 < len(pairs) <= 5 and all(abs(p["r"]) >= 0.3 and p["n"] > 0 and "r = " in p["sentence"] for p in pairs)
      and [p["derived"] for p in pairs] == sorted(p["derived"] for p in pairs), [(p["a"], p["b"], p["r"], p["derived"]) for p in pairs])
derived = [p for p in pairs if p["derived"]]
check("calculated metric links are marked", all("calculated from" in p["sentence"] for p in derived)
      and any({p["a"], p["b"]} == {"revenue", "units"} or {p["a"], p["b"]} == {"revenue", "unit_price"} for p in derived), [p["sentence"] for p in derived])
r = client.post(f"/api/datasets/{did}/aggregate", json={"x": "region", "y": "revenue", "agg": "sum"})
check("metric in Explore", r.status_code == 200 and len(r.json()["data"]) == 4)
r = client.post(f"/api/datasets/{did}/forecast", json={"date_column": "order_date", "metric": "revenue", "grain": "month"})
check("metric in Forecast", r.status_code == 200 and len(r.json()["forecast"]) > 0, r.text[:120])
schema = chatbot.schema_text(store.get(did))
check("metric in chat schema", "custom metric = units * unit_price" in schema and "a ratio" in schema, schema[-300:])
bad = {"unknown column": "sales / nope", "text column": "region * 2", "syntax": "sales *", "code": "__import__('os')",
       "function call": "abs(sales)", "power": "sales ** 2", "no column": "1 + 2"}
codes = {k: client.post(f"/api/datasets/{did}/metrics", json={"name": f"m_{i}", "formula": f}).status_code for i, (k, f) in enumerate(bad.items())}
check("bad formulas -> 400", set(codes.values()) == {400}, codes)
check("duplicate name -> 400", client.post(f"/api/datasets/{did}/metrics", json={"name": "Sales", "formula": "units"}).status_code == 400)
check("empty name -> 400", client.post(f"/api/datasets/{did}/metrics", json={"name": " ", "formula": "units"}).status_code == 400)
check("all-zero divisor -> 400", client.post(f"/api/datasets/{did}/metrics", json={"name": "z", "formula": "sales / (units - units)"}).status_code == 400)
r = client.patch(f"/api/datasets/{did}/columns/units", json={"role": "dimension"})
check("used column keeps number type", r.status_code == 400 and "revenue" in r.json()["detail"], r.text[:160])
check("metric keeps number type", client.patch(f"/api/datasets/{did}/columns/margin", json={"role": "text"}).status_code == 400)
r = client.patch(f"/api/datasets/{did}/columns/units", json={"name": "Qty"})
cols = {c["name"]: c for c in r.json().get("profile", {}).get("columns", [])}
check("rename follows into formula", r.status_code == 200 and cols.get("revenue", {}).get("formula") == "qty * unit_price", cols.get("revenue"))
store._cache.clear()
j = client.get(f"/api/datasets/{did}").json()
check("metrics survive reload", [c["name"] for c in j["profile"]["columns"] if c.get("formula")] == ["revenue", "margin"])
r = client.delete(f"/api/datasets/{did}/metrics/revenue")
check("can't delete a metric in use", r.status_code == 400 and "margin" in r.json()["detail"], r.text[:160])
check("unknown metric -> 404", client.delete(f"/api/datasets/{did}/metrics/sales").status_code == 404)
client.delete(f"/api/datasets/{did}/metrics/margin"); r = client.delete(f"/api/datasets/{did}/metrics/revenue")
check("delete metrics", r.status_code == 200 and not any(c.get("formula") for c in r.json()["profile"]["columns"])
      and "revenue" not in client.get(f"/api/datasets/{did}/rows", params={"limit": 1}).json()["columns"])
r = client.post(f"/api/datasets/{mid}/metrics", json={"name": "double", "formula": "amount * 2"})
fix_ids = {f["column"] for f in client.get(f"/api/datasets/{mid}/fixes").json()["fixes"]}
check("no fixes on metric columns", r.status_code == 200 and "double" not in fix_ids, fix_ids)
r = client.post(f"/api/datasets/{mid}/fixes", json={"fix_id": "fill_missing:amount"}); j = r.json()
cols = {c["name"]: c for c in j.get("profile", {}).get("columns", [])}
check("fix recomputes metrics", r.status_code == 200 and cols.get("double", {}).get("null_count") == 0
      and cols["double"].get("formula") == "amount * 2", cols.get("double"))

# pinned charts: saved with the dataset, redrawn from the current rows, following filters and renames
def pin(body, d=did):
    return client.post(f"/api/datasets/{d}/pins", json=body)
def drawn(**filters):
    r = client.get(f"/api/datasets/{did}/pins", params={"filters": json.dumps(filters)} if filters else {})
    return r.json()["charts"] if r.status_code == 200 else r.text
explore_pin = {"kind": "explore", "title": "Sum of sales by region", "chart_type": "bar", "x": "region", "y": "sales", "agg": "sum",
               "filters": {"categories": {"category": ["Office"]}}}
sql_pin = {"kind": "sql", "title": "Sales per unit by region", "chart": {"type": "bar", "x": "region", "y": ["per_unit"]},
           "sql": "SELECT region, SUM(sales) / SUM(qty) AS per_unit FROM data WHERE region <> 'sales' GROUP BY 1 ORDER BY 1"}
check("no pins at first", client.get(f"/api/datasets/{did}").json()["pins"] == [] and drawn() == [])
r = pin(explore_pin)
check("pin an Explore chart", r.status_code == 200 and [p["title"] for p in r.json()["pins"]] == ["Sum of sales by region"], r.text[:160])
check("pinning twice keeps one", len(pin(explore_pin).json()["pins"]) == 1)
check("pin a chat query", len(pin(sql_pin).json().get("pins", [])) == 2)
r = pin({"kind": "forecast", "title": "Total sales forecast", "date_column": "order_date", "metric": "sales", "grain": "month", "horizon": 3})
check("pin a forecast", r.status_code == 200 and len(r.json()["pins"]) == 3, r.text[:160])
want = client.post(f"/api/datasets/{did}/aggregate", json={k: v for k, v in explore_pin.items() if k not in ("kind", "title")}).json()
charts = drawn()
check("pins are drawn", len(charts) == 3 and not any(c["error"] for c in charts) and charts[0]["result"] == want
      and len(charts[1]["data"]) == 4 and charts[1]["x_kind"] == "category" and len(charts[2]["forecast"]["forecast"]) == 3, str(charts)[:160])
charts = drawn(categories={"region": ["East"]})
check("pins follow the filter bar", [d["x"] for d in charts[0]["result"]["data"]] == ["East"] and [d["region"] for d in charts[1]["data"]] == ["East"]
      and np.isclose(charts[0]["result"]["data"][0]["s0"], next(d["s0"] for d in want["data"] if d["x"] == "East")), str(charts)[:160])
charts = drawn(categories={"category": ["Furniture"]})
check("one empty pin doesn't break the rest", "No rows match" in (charts[0]["error"] or "") and not charts[1]["error"], str(charts)[:160])
bad = {"unknown column": {**explore_pin, "x": "nope"}, "write query": {**sql_pin, "sql": "DROP TABLE data"},
       "file access": {**sql_pin, "sql": "SELECT content AS region, 1 AS per_unit FROM read_text('../README.md')"},
       "missing result column": {**sql_pin, "chart": {"type": "bar", "x": "region", "y": ["other"]}},
       "text values": {**sql_pin, "chart": {"type": "bar", "x": "per_unit", "y": ["region"]}}}
codes = {k: pin(b).status_code for k, b in bad.items()}
check("charts that can't be drawn aren't pinned", set(codes.values()) == {400} and len(client.get(f"/api/datasets/{did}").json()["pins"]) == 3, codes)
client.patch(f"/api/datasets/{did}/columns/region", json={"name": "Zone"})
client.patch(f"/api/datasets/{did}/columns/sales", json={"name": "Income"})
store._cache.clear()
charts, saved = drawn(), client.get(f"/api/datasets/{did}").json()["pins"]
check("pins survive reload and column renames", not any(c["error"] for c in charts) and charts[0]["result"]["x"] == "zone"
      and charts[0]["result"]["data"] == want["data"] and saved[0]["title"] == "Sum of income by zone"
      and "<> 'sales'" in saved[1]["sql"] and saved[2]["metric"] == "income", [c["error"] for c in charts] + saved)
fix = client.get(f"/api/datasets/{did}/fixes").json()["fixes"][0]["id"]
r = client.post(f"/api/datasets/{did}/fixes", json={"fix_id": fix})
check("new version keeps the pins", r.status_code == 200 and len(r.json()["pins"]) == 3, r.text[:120])
r = client.delete(f"/api/datasets/{did}/pins/{saved[0]['id']}")
check("unpin", r.status_code == 200 and [p["id"] for p in r.json()["pins"]] == [p["id"] for p in saved[1:]], r.text[:160])
check("unknown pin -> 404", client.delete(f"/api/datasets/{did}/pins/{saved[0]['id']}").status_code == 404)
for i in range(3, 13):
    r = pin({"kind": "explore", "title": f"Chart {i}", "x": "zone", "agg": "count", "limit": i})
check("at most 12 pins", r.status_code == 200 and pin(explore_pin | {"x": "zone", "y": "income"}).status_code == 400, r.text[:120])

check("delete", client.delete(f"/api/datasets/{did}").status_code == 200 and client.get(f"/api/datasets/{did}").status_code == 404)

print(f"\n{sum(ok_count)}/{len(ok_count)} checks passed")
sys.exit(0 if all(ok_count) else 1)
