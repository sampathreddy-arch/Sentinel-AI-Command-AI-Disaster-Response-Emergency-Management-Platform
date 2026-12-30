# Starts the Sentinel AI Command FastAPI backend.
# When frontend/dist exists, the same server also hosts the production SPA,
# so opening http://127.0.0.1:8000 gives the full application on one port.
param(
    [int]$Port = 8000,
    [switch]$Reload
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
Set-Location $root

$python = Join-Path $root ".venv\Scripts\python.exe"
if (-not (Test-Path $python)) {
    throw "Python virtual environment not found at .venv. Create it with:`n  python -m venv .venv`n  .\.venv\Scripts\python.exe -m pip install -r backend\requirements.txt"
}

$env:PYTHONPATH = Join-Path $root "backend"
$uvicornArgs = @("-m", "uvicorn", "app.main:app", "--host", "127.0.0.1", "--port", "$Port")
if ($Reload) { $uvicornArgs += "--reload" }

Write-Host "Starting Sentinel backend on http://127.0.0.1:$Port" -ForegroundColor DarkYellow
Write-Host "API docs: http://127.0.0.1:$Port/docs"
if (Test-Path (Join-Path $root "frontend\dist\index.html")) {
    Write-Host "Serving built frontend: http://127.0.0.1:$Port"
} else {
    Write-Host "frontend/dist not found - run 'npm run build' in frontend for single-port mode, or use run_frontend.ps1 for dev mode."
}

& $python @uvicornArgs
