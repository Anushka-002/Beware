# FraudWatch — Run All Verification Suites (Pytest + Q1 + Q2 + Q3)
$ErrorActionPreference = "Stop"
$Root = Split-Path -Parent $PSScriptRoot
Push-Location $Root

Write-Host "=== 1. Running Backend Unit Tests ===" -ForegroundColor Cyan
python -m pytest tests -v

Write-Host "=== 2. Running Q2 Cryptographic Replay Suite (requires backend on :8000) ===" -ForegroundColor Cyan
python assignment/Q2_API_Security/test_replay.py

Write-Host "=== 3. Running Q3 Shadow DOM & Accessibility Suite ===" -ForegroundColor Cyan
python assignment/Q3_Shadow_DOM/test_shadow_accessibility.py

Write-Host "=== 4. Running Q1 Canvas & WebSocket Chaos Suite (requires backend :8000 + frontend :5173) ===" -ForegroundColor Cyan
python assignment/Q1_Canvas_Automation/test_canvas.py

Pop-Location
Write-Host "=== All suites finished. Reports saved under reports/ ===" -ForegroundColor Green
