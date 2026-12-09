# FraudWatch — Windows PowerShell Setup Script
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot

Write-Host "=== Setting up FraudWatch in $Root ===" -ForegroundColor Cyan

# 1. Backend .env
$EnvTarget = Join-Path $Root "backend\.env"
$EnvExample = Join-Path $Root "backend\.env.example"
if (-not (Test-Path $EnvTarget)) {
    Copy-Item $EnvExample $EnvTarget
    Write-Host "Created backend\.env from .env.example (edit HF_TOKEN optionally)." -ForegroundColor Yellow
}

# 2. Python dependencies & Playwright Chromium
Write-Host "Installing Python requirements..." -ForegroundColor Cyan
python -m pip install -r (Join-Path $Root "backend\requirements.txt")
python -m playwright install chromium

# 3. Frontend dependencies
Write-Host "Installing Frontend npm dependencies..." -ForegroundColor Cyan
Push-Location (Join-Path $Root "frontend")
npm install
Pop-Location

Write-Host "=== Setup complete ===" -ForegroundColor Green
