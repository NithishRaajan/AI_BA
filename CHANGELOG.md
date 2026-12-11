# Changelog

Newest first. The daily upgrade task adds one line per day.

- **2026-12-11** — Cleaning suggestions with approval: the Data page now lists suggested fixes (merge spellings like "North"/"north", fill missing values with the median or "Unknown", remove rows with a missing value, cap unusual numbers). Nothing changes until you click Apply; each fix creates a new dataset version such as `orders.csv (v2)` with a link back to the previous one, so the original stays intact (new `GET`/`POST /api/datasets/{id}/fixes` endpoints).
- **2026-12-10** — Column type overrides: on the Data page you can now change a column's type (date, number, category, identifier, text) and rename it. Values are converted to fit (e.g. `1,200` text becomes the number 1200, a year column becomes a category), with a clear message when most values don't fit; the profile, insights, AI summary, charts and Ask AI use the new types right away, and the choice is saved with the dataset (new `PATCH /api/datasets/{id}/columns/{column}` endpoint).
- **2026-12-09** — Smarter file reading: CSV separators (comma, semicolon, tab, pipe) and encodings (UTF-8, Windows-1252/Latin-1) are detected automatically, decimal commas like `1,5` in semicolon files become numbers, and Excel files with several sheets now ask which sheet to analyse (new `POST /api/datasets/sheets` endpoint, optional `sheet` upload field). The Data page shows how the file was read.
- **2026-12-07** — Ask AI now asks back when a question is unclear: vague input like "ist" or "??" gets a short clarifying question with 3 clickable suggested questions instead of a guessed SQL query (new `clarify` chat intent; obvious cases are caught without calling the AI).
- **2026-12-06** — One-command start: `docker compose up --build` runs the whole app in Docker (uploads kept in a volume), and `.\start.ps1` sets up and starts backend + frontend together on Windows. CI now also builds the Docker images. README has a new Quick start section.
- **2026-12-04** — Added 29 pytest unit tests for the analytics engine (charts aggregation, forecasting, change drivers) and file cleaning (date, missing-value and ID detection); CI now runs them too. New dev dependency: `pytest`.
- **2026-12-03** — Added GitHub Actions CI: every push and pull request now runs the backend API checks plus TypeScript and ESLint on the frontend.
- **2026-12-03** — Added the daily upgrade roadmap ([ROADMAP.md](ROADMAP.md)) and moved the API test suite into the repo (`backend/tests/check_api.py`).
- **2026-12-01** — Chat recovers from invalid AI output, knows the current time, and shows readable errors.
- **2026-12-01** — Redesign: per-upload datasets, forecasting, "why it changed", chat with memory, new seven-page UI.
- **2026-12-01** — Fixed 11 bugs (SQL sandbox, date detection, NaN crashes, wrong targets, and more).
