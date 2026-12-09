# Video Recording & Submission Compliance Guide

Per PDF Pages 3–4, **each practical question (Q1, Q2, Q3)** requires its own Google Drive folder (`Anyone with the link can view`) containing:
1. All raw source code scripts for that question.
2. A **single, sequentially combined workflow video** showing **all three mandatory checkpoints** (missing any checkpoint causes automatic filtering):

---

## Mandatory 3-Checkpoint Video Checklist (Per Q1, Q2, Q3)

### Q1 Video (`Q1_Canvas_Automation`)
- [ ] **Checkpoint 1 — Output Window:** Run `python assignment/Q1_Canvas_Automation/test_canvas.py` (or `pytest`) live in PowerShell; show Fibonacci delays, gray-to-active pixel discovery, 30–100ms chained action timing, circuit-breaker `OPEN → HALF_OPEN → CLOSED` recovery, corrupted `1e+7` boundary alert, and `reports/q1/q1_report.json`.
- [ ] **Checkpoint 2 — Source Code:** Walk through `assignment/Q1_Canvas_Automation/` (`network_interceptor.py`, `pixel_engine.js`, `circuit_breaker.py`, `test_canvas.py`) and `frontend/src/canvas/PipelineCanvas.tsx` + `wsValidator.ts` in VS Code.
- [ ] **Checkpoint 3 — GenAI Usage & Prompt History:** Show your genuine AI chat/IDE session window scrolling through the actual prompts, errors encountered, and iterative debugging used to build and fix Q1.

### Q2 Video (`Q2_API_Security`)
- [ ] **Checkpoint 1 — Output Window:** Run `python assignment/Q2_API_Security/test_replay.py` live; show POST header extraction, HMAC-SHA512 PUT `200 OK`, `<150ms` replay `409 Conflict`, invalid HMAC `401`, concurrent race `[200, 409]`, and `reports/q2/q2_report.json` with redacted secrets.
- [ ] **Checkpoint 2 — Source Code:** Walk through `assignment/Q2_API_Security/` (`signing_client.py`, `test_replay.py`) and `backend/app/services/crypto.py` + `ledger.py`.
- [ ] **Checkpoint 3 — GenAI Usage & Prompt History:** Show your actual AI chat history demonstrating how you structured prompts and debugged Q2.

### Q3 Video (`Q3_Shadow_DOM`)
- [ ] **Checkpoint 1 — Output Window:** Open `assignment/Q3_Shadow_DOM/shadow_demo.html` in browser (reload to show obfuscated class regeneration, inspect DevTools showing `payment-terminal` `#shadow-root (closed)`), and run `python assignment/Q3_Shadow_DOM/test_shadow_accessibility.py` showing `reports/q3/q3_report.json`.
- [ ] **Checkpoint 2 — Source Code:** Walk through `shadow_demo.html`, `shadow_components.js`, `accessibility_strategy.md`, `system_prompt.md`, and `test_shadow_accessibility.py`.
- [ ] **Checkpoint 3 — GenAI Usage & Prompt History:** Show your actual AI chat history for Q3.
