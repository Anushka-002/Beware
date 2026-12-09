# FraudWatch — Start Backend (8000) and Frontend (5173) in separate PowerShell windows
$Root = Split-Path -Parent $PSScriptRoot
$BackendDir = Join-Path $Root "backend"
$FrontendDir = Join-Path $Root "frontend"

Write-Host "Starting FraudWatch Backend on http://127.0.0.1:8000 ..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$BackendDir'; python -m uvicorn app.main:app --host 127.0.0.1 --port 8000 --reload"

Write-Host "Starting FraudWatch Frontend on http://127.0.0.1:5173 ..." -ForegroundColor Cyan
Start-Process powershell -ArgumentList "-NoExit", "-Command", "cd '$FrontendDir'; npm run dev"

Write-Host "Backend API Docs: http://127.0.0.1:8000/docs" -ForegroundColor Green
Write-Host "Frontend App:     http://127.0.0.1:5173" -ForegroundColor Green
