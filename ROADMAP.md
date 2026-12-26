# Asyst roadmap: one upgrade per day

A scheduled Claude task works through this list **one item per day**, top to bottom:
it implements the first unchecked item, runs the checks, ticks the box, adds a line to
[CHANGELOG.md](CHANGELOG.md), commits and pushes to `main`.

Rules for every daily upgrade:

- **Small and complete.** One item per day, finished end to end (backend + UI + docs where relevant).
  If an item is too big for one day, split it into `a` / `b` items here and do only the first part.
- **Checks must pass before pushing:** `venv/Scripts/python backend/tests/check_api.py`,
  `npx tsc --noEmit` and `npx eslint .` in `frontend/`. New backend behaviour gets a new check in
  `backend/tests/check_api.py`.
- **Never commit secrets or data:** no `.env`, no `backend/data/`, no API keys.
- **If it can't be finished**, undo the code changes, mark the item `[!]` with a one-line reason, and push only that note.

You can reorder, add or delete items at any time; the daily task always takes the first `[ ]` item.

## Phase 1: Safety net (make daily changes safe)

- [x] **1. GitHub Actions CI.** Workflow that installs `backend/requirements.txt`, runs `backend/tests/check_api.py`, and runs `npm ci`, `tsc --noEmit` and `eslint` in `frontend/` on every push and pull request. _(done 2026-12-03)_
- [x] **2. Unit tests for the analytics engine.** Add `pytest` and focused tests for `analytics.aggregate`, `forecast`, `drivers` and `profiling.clean` (date detection, missing values, ID detection) with small hand-made DataFrames. _(done 2026-12-04)_
- [x] **3. One-command start.** `docker-compose.yml` (backend + frontend) and a `start.ps1` script that starts both locally; document both in the README. _(done 2026-12-06)_

## Phase 2: Trust and data quality

- [x] **4. Chat asks when a question is unclear.** New `clarify` intent: for vague inputs (e.g. one word like "ist"), reply with a short question plus 3 suggested data questions instead of running SQL. _(done 2026-12-07)_
- [x] **5. Smarter file reading.** Auto-detect CSV delimiter (`,` `;` `\t` `|`) and encoding (UTF-8, Latin-1), and let the user pick the sheet when an Excel file has several. _(done 2026-12-09)_
- [x] **6. Column type overrides.** On the Data page, let the user change a column's role (date / number / category / ID / text) and rename it; profile, insights and charts refresh. _(done 2026-12-10)_
- [x] **7. Cleaning suggestions with approval.** Data page lists suggested fixes (fill or drop missing values, cap outliers, merge near-duplicate category spellings like "North"/"north "); applying one creates a new dataset version so the original stays intact. _(done 2026-12-11)_

## Phase 3: Analysis power

- [x] **8. Global filters.** Date range and category filters in the top bar that apply to Overview, Explore, Why it changed and Forecast (sent to the API as a `filters` object). _(done 2026-12-13)_
- [x] **9. Custom metrics.** Define metrics like `margin = profit / sales` or `revenue = units * unit_price` once; they appear in Explore, Forecast and the chat schema. _(done 2026-12-15)_
- [x] **10. Anomaly detection over time.** Flag unusual days/weeks (robust z-score on the main metric) as insight cards and mark them on time-series charts. _(done 2026-12-16)_
- [x] **11. Forecast by segment.** Forecast each value of a chosen category (e.g. per region) with small-multiple charts. _(done 2026-12-17)_
- [x] **12. Correlation view.** Correlation matrix of numeric columns on the Data page, with the strongest pairs listed in plain words. _(done 2026-12-19)_
- [x] **13. Change chart type on chat answers.** Bar / line / table toggle under each Ask AI chart, and "Open in Explore" with the same settings. _(done 2026-12-20)_

## Phase 4: Sharing and workflow

- [x] **14. Pin charts to the dashboard.** Pin any Explore or chat chart to the Overview; pins are saved with the dataset. _(done 2026-12-21)_
- [x] **15. Export a report.** One-click PDF of the Overview (KPIs, AI summary, insights, pinned charts). _(done 2026-12-22)_
- [x] **16. Chat history per dataset.** Save conversations on the server and show past chats in Ask AI. _(done 2026-12-23)_
- [x] **17. Streaming answers.** Stream the chat answer text as it is generated (Server-Sent Events) so long answers appear immediately. _(done 2026-12-25)_
- [x] **18. Answer language.** Setting to answer in English, Hindi or Tamil (summaries, chat and insight text). _(done 2026-12-26)_

## Phase 5: Platform

- [ ] **19. Google Sheets import.** Paste a public Google Sheets link to import it as a dataset.
- [ ] **20. Database connection (read-only).** Connect a Postgres/MySQL table as a dataset through DuckDB's scanners, with credentials kept in `backend/.env`.
- [ ] **21. Sign-in and private workspaces.** Simple email/password auth so each user only sees their own datasets.
- [ ] **22. Performance pass.** Cache aggregations per dataset and request, lazy-load chart libraries, and test with a 500k-row file.
