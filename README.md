# Beware — Financial Transaction Integrity Testing Lab

**Detect. Validate. Protect. Recover.**

Interactive financial transaction simulation and reliability engineering lab built for the Frugal Testing & BuildNexTech AI-Native Software Engineer Intern assignment.

## Workspaces (Shared SQLite + WebSocket Backend)
- **Customer Portal:** Submit synthetic USD transfers (integer minor units), view live 6-stage transaction journeys, and receive human-readable rejection explanations.
- **Fraud Operations:** Search/filter transactions, inspect explainable demonstration risk factors, trigger **Explain with AI** (Hugging Face `InferenceClient` + rule-based fallback), review flagged transfers, and inspect security incidents.
- **Engineering Lab:** Control live transaction streams, trigger 7 fault scenarios, interact with the `requestAnimationFrame` HTML5 Canvas pipeline (`Hover`, `15px Drag`, `Click`), observe frontend schema error boundaries, and inspect genuine test reports (`reports/`).

## Quick Start (Windows PowerShell)
```powershell
# 1. Install dependencies & Playwright Chromium
.\scripts\setup.ps1

# 2. Start Backend (:8000) and Frontend (:5173)
.\scripts\start.ps1

# 3. Run all automated verification suites
.\scripts\run_tests.ps1
```
- **Frontend:** http://127.0.0.1:5173
- **Backend API Docs:** http://127.0.0.1:8000/docs


