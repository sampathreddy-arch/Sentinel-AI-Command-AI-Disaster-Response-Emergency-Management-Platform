# Starts the Vite dev server for the Sentinel AI Command frontend.
# API calls are proxied from /api to http://127.0.0.1:8000, so start the
# backend first (run_backend.ps1).
param(
    [int]$Port = 5173
)

$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $MyInvocation.MyCommand.Path
$frontend = Join-Path $root "frontend"
Set-Location $frontend

if (-not (Test-Path (Join-Path $frontend "node_modules"))) {
    Write-Host "Installing frontend dependencies..." -ForegroundColor DarkYellow
    npm install
}

Write-Host "Starting Sentinel frontend dev server on http://127.0.0.1:$Port" -ForegroundColor DarkYellow
npm run dev -- --host 127.0.0.1 --port $Port
