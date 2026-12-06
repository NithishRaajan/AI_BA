<#
.SYNOPSIS
    Start Asyst locally (backend + frontend) with one command.

.DESCRIPTION
    - Creates the Python venv and installs backend/requirements.txt if needed.
    - Runs `npm install` in frontend/ if node_modules is missing.
    - Starts the FastAPI backend in the background and the Next.js dev server in this window.
    - Ctrl+C stops both.

.EXAMPLE
    .\start.ps1
    .\start.ps1 -Install                      # reinstall dependencies first
    .\start.ps1 -BackendPort 8001 -FrontendPort 3001
#>
param(
    [switch]$Install,
    [int]$BackendPort = 8000,
    [int]$FrontendPort = 3000
)

$ErrorActionPreference = "Stop"
$root = $PSScriptRoot
$venvPython = Join-Path $root "venv\Scripts\python.exe"
$frontend = Join-Path $root "frontend"

function Write-Step([string]$text) { Write-Host "==> $text" -ForegroundColor Cyan }

# ---------------------------------------------------------------- backend setup
if (-not (Test-Path $venvPython)) {
    Write-Step "Creating Python virtual environment (venv)"
    $py = Get-Command python -ErrorAction SilentlyContinue
    if ($null -eq $py) { throw "Python 3.12 was not found on PATH. Install it from https://www.python.org/downloads/ and try again." }
    & python -m venv (Join-Path $root "venv")
    if ($LASTEXITCODE -ne 0) { throw "Could not create the virtual environment." }
    $Install = $true
}
if ($Install) {
    Write-Step "Installing backend dependencies"
    & $venvPython -m pip install -r (Join-Path $root "backend\requirements.txt")
    if ($LASTEXITCODE -ne 0) { throw "pip install failed." }
}
if (-not (Test-Path (Join-Path $root "backend\.env"))) {
    Write-Host "Note: backend\.env not found. Chat and AI summaries need GROQ_API_KEY;" -ForegroundColor Yellow
    Write-Host "      copy backend\.env.example to backend\.env and add your key. Everything else works without it." -ForegroundColor Yellow
}

# ---------------------------------------------------------------- frontend setup
if ($null -eq (Get-Command npm -ErrorAction SilentlyContinue)) {
    throw "npm was not found on PATH. Install Node.js 20+ from https://nodejs.org and try again."
}
if ($Install -or -not (Test-Path (Join-Path $frontend "node_modules"))) {
    Write-Step "Installing frontend dependencies"
    Push-Location $frontend
    try {
        & npm install
        if ($LASTEXITCODE -ne 0) { throw "npm install failed." }
    } finally { Pop-Location }
}

# Environment variables win over backend/.env and frontend/.env.local, so custom ports just work.
$env:NEXT_PUBLIC_API_URL = "http://localhost:$BackendPort"
$env:CORS_ORIGINS = "http://localhost:$FrontendPort"

# ---------------------------------------------------------------- run both
Write-Step "Starting backend on http://localhost:$BackendPort"
$backend = Start-Process -FilePath $venvPython `
    -ArgumentList @("-m", "uvicorn", "main:app", "--reload", "--port", "$BackendPort") `
    -WorkingDirectory (Join-Path $root "backend") -NoNewWindow -PassThru

try {
    Write-Step "Starting frontend on http://localhost:$FrontendPort  (Ctrl+C stops both)"
    Push-Location $frontend
    try {
        & npm run dev -- --port $FrontendPort
    } finally { Pop-Location }
} finally {
    if ($null -ne $backend -and -not $backend.HasExited) {
        Write-Step "Stopping backend"
        # /T also stops the reloader's worker process.
        & taskkill /PID $backend.Id /T /F | Out-Null
    }
}
