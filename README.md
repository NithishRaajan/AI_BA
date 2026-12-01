# Asyst — AI Business Intelligence Copilot

Upload a CSV/Excel file and get automated cleaning, data-health diagnostics, natural-language Q&A over your data (LLM → SQL via DuckDB), statistical regression analysis, AutoML model training with a what-if predictor, and an AI-generated chart dashboard.

- **frontend/** — Next.js 16 + React 19 + Tailwind + Recharts (runs on `localhost:3000`)
- **backend/** — FastAPI + pandas + DuckDB + scikit-learn + statsmodels, using Groq LLMs (runs on `localhost:8000`)
- **app.py** — early Streamlit prototype

## Setup

### Backend
```bash
python -m venv venv
venv\Scripts\activate          # Windows
pip install -r backend/requirements.txt
copy backend\.env.example backend\.env   # then put your Groq API key in backend/.env
cd backend
uvicorn main:app --reload --port 8000
```

### Frontend
```bash
cd frontend
npm install
npm run dev
```

Open http://localhost:3000.
