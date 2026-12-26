# Asyst — your AI data analyst

Upload a CSV or Excel file and Asyst will:

- **Read it correctly.** CSV files are read whatever their separator (comma, semicolon, tab or pipe) and text encoding (UTF-8 or Windows-1252/Latin-1); `1,5`-style decimal commas in semicolon files become numbers. For Excel files with several sheets you choose the sheet to analyse. The Data page shows how the file was read.
- **Profile and clean it.** Detects dates, numbers, categories and IDs from the values themselves, removes duplicates and keeps missing values honest instead of guessing them. If a column was understood wrongly (say a year read as a number, or amounts like `1,200` read as text), change its type or rename it on the Data page; the profile, insights, charts and Ask AI update straight away and the choice is saved with the dataset.
- **Fix it with approval.** The Data page suggests cleaning fixes: merge spellings like `North` / `north` / `NORTH`, fill missing values (median for numbers, `Unknown` for categories), remove rows with a missing value, or cap unusual numbers. Nothing changes until you click Apply, and each fix creates a new version of the dataset (`orders.csv (v2)`), so the original always stays intact and you can go back to it.
- **Define your own metrics.** On the Data page, define a metric once, like `margin = profit / sales` or `revenue = units * unit_price` (number columns, numbers, `+ - * /` and brackets only). It is calculated for every row, kept up to date when you apply a fix or rename a column, and shows up in Explore, Forecast and Ask AI like any other number. Ratios are averaged rather than summed.
- **See what moves together.** The Data page shows a correlation heatmap of the number columns (blue: they rise together, red: one rises as the other falls) and lists the strongest pairs in plain words, e.g. "Units and sales have a strong positive link (r = 0.78)". Links that only exist because a custom metric is calculated from the other column are marked as expected and listed last.
- **Answer questions in plain English.** A planner turns your question into one read-only SQL query, runs it in a locked-down DuckDB sandbox, fixes its own SQL once if it fails, and answers only from the real result. You can open the SQL under every answer, switch its chart between bar, line and table, and open it in Explore with the same settings and filters when Explore can show the same numbers. Follow-up questions remember the conversation, and when a question is too vague to answer (say, one unclear word) it asks what you meant and suggests three questions to pick from. The answer text appears as it is written; its chart follows when the text is complete.
- **Answer in your language.** The **Answer language** setting switches the AI summary, insight cards, suggested questions, new Ask AI answers and the AI explanations to English, Hindi or Tamil. Column names and values stay as they are in your data, and menus and chart labels stay in English.
- **Keep your chats.** Every Ask AI conversation is saved with its dataset. **Past chats** reopens one with its answers and charts as they were given, without asking the AI again, and you can carry on where you stopped or delete it. The latest 50 per dataset are kept. A chat stays with the dataset version it was asked on.
- **Explain why numbers moved.** Compares the latest full period with the one before and ranks the segments (region, product, …) that pushed the total up or pulled it down.
- **Filter everything at once.** A filter bar above Overview, Explore, Why it changed and Forecast narrows all of them to a date range and chosen category values (say, `region` = West from 2025-08-01), shows how many rows are left, and stays set as you move between those pages.
- **Spot unusual days and weeks.** Each period of the main metric is compared with the periods around it (robust z-score on the gap, so trends and slow seasons aren't flagged, and only gaps of 15% or more count). The most unusual one becomes an insight card on the Overview, and time charts in Overview, Explore and Forecast ring unusual periods, with how far off they were in the tooltip. Unfinished first and last periods are ignored, and the marks follow your filters.
- **Forecast.** Tries several exponential-smoothing models plus a seasonal baseline, picks the one that best predicted your recent history, and shows an 80% likely range and its measured accuracy. Pick **Split by** (e.g. region) to forecast each of the 6 largest values separately, shown as small-multiple charts on one shared scale and the same date range.
- **Build dashboards.** An AI-picked dashboard (validated against your columns, with rule-based fallback) and a chart builder where all grouping runs on the server.
- **Export a report.** **Export PDF** on the Overview downloads an A4 PDF with the KPIs, AI summary, insights, pinned and dashboard charts and data quality notes, following the filter bar, always in the light theme.
- **Pin charts.** **Pin to Overview** on any Explore chart or Ask AI chart (forecasts too) keeps it in a Pinned charts section on the Overview, saved with the dataset (up to 12). Pins are recalculated from the current data rather than stored as pictures: they follow the filter bar, column renames and new dataset versions, and an Explore chart also keeps the filters it was pinned with.
- **Model.** One-click AutoML (linear, random forest, gradient boosting) with permutation importance and a what-if simulator, plus a regression view of which inputs significantly drive a metric.

## Project layout

| Path | What it is |
|---|---|
| `frontend/` | Next.js 16 + React 19 + TypeScript + Tailwind 4 + Recharts. Light and dark themes. |
| `backend/main.py` | FastAPI app: datasets, profiling, charts, dashboard, forecast and change-analysis endpoints |
| `backend/chatbot.py` | Ask-AI chat: planner, SQL sandbox, self-correction, narration |
| `backend/chats.py` | Saved Ask AI conversations (one JSON file per chat in `backend/data/chats/`) |
| `backend/language.py` | Answer language: the instruction added to AI prompts, and the app's own sentences in English, Hindi and Tamil |
| `backend/explore_link.py` | Turns the SQL behind a chat chart into matching Explore settings |
| `backend/pins.py` | Charts pinned to the Overview: stores how to draw them and redraws them from current data |
| `backend/analytics.py` | Aggregation, anomaly detection, forecasting (ETS), driver analysis and automatic insight cards |
| `backend/studio.py` | Regression and AutoML |
| `backend/store.py` | Per-upload dataset store (Parquet + JSON in `backend/data/`) |
| `backend/profiling.py` | File reading, cleaning and column profiling |
| `docker-compose.yml`, `start.ps1` | One-command start with Docker, or locally on Windows |
| `app.py` | The original Streamlit prototype (not used by the new app) |

## Quick start

Pick one. Both serve the app on http://localhost:3000 and the API on http://localhost:8000.
For chat and AI summaries, first copy `backend\.env.example` to `backend\.env` and put your Groq API key in it.

**Docker** (nothing else to install):

```bash
docker compose up --build
```

Uploads are kept in the `asyst-data` Docker volume. Stop with `Ctrl+C`, or `docker compose down` (add `-v` to also delete the uploads).

**Windows, without Docker** (Python 3.12 and Node 20+ on PATH):

```powershell
.\start.ps1
```

The first run creates `venv`, installs the backend and frontend dependencies, then starts both; `Ctrl+C` stops both.
Use `.\start.ps1 -Install` to reinstall dependencies, or `-BackendPort 8001 -FrontendPort 3001` to change ports.
If PowerShell blocks the script, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

## Manual setup

### 1. Backend (Python 3.12)

```bash
python -m venv venv
venv\Scripts\activate                     # Windows (macOS/Linux: source venv/bin/activate)
pip install -r backend/requirements.txt
copy backend\.env.example backend\.env    # then put your Groq API key in backend/.env
cd backend
uvicorn main:app --reload --port 8000
```

Settings (all optional except the key) go in `backend/.env`:

| Variable | Default | Purpose |
|---|---|---|
| `GROQ_API_KEY` | — | Needed for chat, summaries and AI dashboards. Everything else works without it. |
| `SQL_MODEL` | `openai/gpt-oss-120b` | Model that plans and writes SQL |
| `FAST_MODEL` | `openai/gpt-oss-20b` | Model that writes short explanations |
| `CORS_ORIGINS` | `http://localhost:3000` | Comma-separated frontend URLs |
| `DATA_DIR` | `backend/data` | Where uploads are stored |
| `MAX_UPLOAD_MB` | `50` | Upload size limit |

### 2. Frontend (Node 20+)

```bash
cd frontend
npm install
copy .env.example .env.local              # only if the API is not on http://localhost:8000
npm run dev
```

Open http://localhost:3000.

## Checks and CI

Run these before pushing (GitHub Actions runs the same checks, plus a Docker image build, on every push and pull request, see `.github/workflows/ci.yml`):

```bash
venv\Scripts\python backend/tests/check_api.py   # end-to-end API checks with a fake LLM, no API key needed
venv\Scripts\python -m pytest backend/tests   # unit tests for the analytics engine and file cleaning
cd frontend
npx tsc --noEmit -p .
npx eslint .
```

## API overview

Send the header `X-Answer-Language: hi` (Hindi) or `ta` (Tamil) to get summaries, insight texts and answers in that language; the default is English.

| Method | Path | Purpose |
|---|---|---|
| `POST` | `/api/datasets` | Upload a file (optional form field `sheet` for Excel), returns the dataset with its profile and insights |
| `POST` | `/api/datasets/sheets` | Sheet names of an uploaded Excel file (empty for CSV) |
| `GET` | `/api/datasets` | List uploads |
| `GET / DELETE` | `/api/datasets/{id}` | Get or delete a dataset |
| `PATCH` | `/api/datasets/{id}/columns/{column}` | Change a column's type (`role`: date, metric, dimension, id, text) and/or rename it (`name`); returns the re-profiled dataset |
| `POST` | `/api/datasets/{id}/metrics` | Add a custom metric (`name`, `formula` such as `profit / sales`); returns the re-profiled dataset with the new number column |
| `DELETE` | `/api/datasets/{id}/metrics/{name}` | Remove a custom metric (refused while another metric's formula uses it) |
| `GET` | `/api/datasets/{id}/correlations` | Correlation matrix (Pearson r) of the number columns, plus the strongest pairs (\|r\| ≥ 0.3) described in plain words |
| `GET` | `/api/datasets/{id}/fixes` | Suggested cleaning fixes (merge spellings, fill or drop missing values, cap outliers); nothing is changed |
| `POST` | `/api/datasets/{id}/fixes` | Apply one fix (`fix_id`) as a new dataset version; returns the new dataset (with `parent_id`, `version`, `fixes`) |
| `GET` | `/api/datasets/{id}/rows` | Paged, sortable rows |
| `GET` | `/api/datasets/{id}/filters` | Values the filter bar can offer: date ranges and category values with counts |
| `POST` | `/api/datasets/{id}/filters/count` | Rows left after a `filters` object (`date_column`, `start`, `end`, `categories`) |
| `POST` | `/api/datasets/{id}/aggregate` | Chart-ready aggregation (optional `filters`); time charts without a breakdown include `anomalies` |
| `GET` | `/api/datasets/{id}/dashboard` | AI-picked dashboard with data (optional `filters` query parameter as JSON) |
| `GET / POST` | `/api/datasets/{id}/pins` | Pinned charts with current data (optional `filters` query parameter as JSON); pin a chart (`kind`: `explore`, `sql` or `forecast`, plus its settings) |
| `DELETE` | `/api/datasets/{id}/pins/{pin_id}` | Unpin a chart |
| `POST` | `/api/datasets/{id}/chat` | Ask AI. Each answer is saved and returns a `chat_id`; send it back to continue that chat (or send your own `history`); chart answers include `explore` settings when Explore can redraw them |
| `POST` | `/api/datasets/{id}/chat/stream` | The same as Server-Sent Events: `text` (next piece of the answer) and `reset` (discard the text so far) while it is written, then `done` with the full response, or `error` (`detail`, `status`) |
| `GET` | `/api/datasets/{id}/chats` | Saved chats, most recently used first |
| `GET / DELETE` | `/api/datasets/{id}/chats/{chat_id}` | Open a saved chat with its full answers, or delete it |
| `POST` | `/api/datasets/{id}/forecast` | Time-series forecast (optional `filters`), with unusual history periods in `anomalies` |
| `POST` | `/api/datasets/{id}/drivers` | Why a metric changed (optional `filters`) |
| `POST` | `/api/datasets/{id}/regression` | What drives a metric |
| `POST` | `/api/datasets/{id}/ml/train`, `/ml/predict` | AutoML and what-if predictions |
