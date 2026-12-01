# backend/config.py
# Loads settings from environment variables, falling back to a local .env file.
import os

BACKEND_DIR = os.path.dirname(os.path.abspath(__file__))
_ENV_PATH = os.path.join(BACKEND_DIR, ".env")

if os.path.exists(_ENV_PATH):
    with open(_ENV_PATH, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if line and not line.startswith("#") and "=" in line:
                key, value = line.split("=", 1)
                os.environ.setdefault(key.strip(), value.strip().strip('"').strip("'"))

GROQ_API_KEY = os.environ.get("GROQ_API_KEY", "")

# Bigger model for SQL / reasoning, small fast model for narration
SQL_MODEL = os.environ.get("SQL_MODEL", "openai/gpt-oss-120b")
FAST_MODEL = os.environ.get("FAST_MODEL", "openai/gpt-oss-20b")

# Where uploaded datasets are persisted (Parquet + metadata JSON)
DATA_DIR = os.environ.get("DATA_DIR", os.path.join(BACKEND_DIR, "data"))

# Comma-separated list of allowed frontend origins
CORS_ORIGINS = [o.strip() for o in os.environ.get("CORS_ORIGINS", "http://localhost:3000").split(",") if o.strip()]

MAX_UPLOAD_MB = int(os.environ.get("MAX_UPLOAD_MB", "50"))
