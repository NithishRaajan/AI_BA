# Changelog

Newest first. The daily upgrade task adds one line per day.

- **2026-12-04** — Added 29 pytest unit tests for the analytics engine (charts aggregation, forecasting, change drivers) and file cleaning (date, missing-value and ID detection); CI now runs them too. New dev dependency: `pytest`.
- **2026-12-03** — Added GitHub Actions CI: every push and pull request now runs the backend API checks plus TypeScript and ESLint on the frontend.
- **2026-12-03** — Added the daily upgrade roadmap ([ROADMAP.md](ROADMAP.md)) and moved the API test suite into the repo (`backend/tests/check_api.py`).
- **2026-12-01** — Chat recovers from invalid AI output, knows the current time, and shows readable errors.
- **2026-12-01** — Redesign: per-upload datasets, forecasting, "why it changed", chat with memory, new seven-page UI.
- **2026-12-01** — Fixed 11 bugs (SQL sandbox, date detection, NaN crashes, wrong targets, and more).
