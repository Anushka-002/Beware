# FraudWatch — Requirements Traceability Matrix (RTM)

**Primary Source of Truth:** Frugal Testing & BuildNexTech AI-Native Software Engineer Intern Assignment PDF (19 pages, Copyright 2026)  
**Secondary Implementation Specification:** FraudWatch Master Development Prompt  

---

## 1. Identified Contradictions & Ambiguities in the Official PDF

Per instructions, contradictions in the original PDF are **flagged explicitly for candidate verification** rather than silently resolved:

1. **Section B Question Count vs. Score Math (PDF Page 2 vs. Pages 7–16):**
   - Page 2 states: *"Evaluated across Questions 4 through 20 (14 Scenario/Analytical Questions + Q21 Markdown Article). Each scenario question is worth 5 points (14 * 5 = 70 points total)."*
   - Actual PDF contents contain **17 questions** from Q4 through Q20 (`Q4`–`Q20`), of which **Q19** explicitly states *"This question does not carry any marks however is compulsory"* (Page 15). That leaves **16 scored scenario questions** (`16 * 5 = 80 points`), not 14 (`70 points`).
   - **Resolution in deliverables:** All questions `Q4` through `Q20` (including compulsory `Q19`) are answered in `submission/Section_B_Answers.md`, and this discrepancy is flagged in `submission/Final_Submission_Template.md`.
2. **Q22 Scoring & Final Format (PDF Page 2 vs. Page 3 vs. Page 18):**
   - Page 2 states: *"Final Deliverables & Presentation Compliance: Q21 & Q23 are 5 points each"*, without specifying a mark value for `Q22 (Compulsory)`.
   - Page 3 mandates *"a single, unified PDF document"* (`<Name_of_Candidate>_<CollegeName>_<Roll_Number>.pdf`), while Page 18 (Q22.2.b) says *"in your final Word document"*.
   - **Resolution:** Draft in Markdown/Word if convenient, then export to the single unified PDF required on Page 3.
3. **Q3 `nsIAccessible` vs. Chromium Accessibility Tree (PDF Page 7):**
   - Page 7 references `nsIAccessible` components (which are Firefox's XPCOM accessibility interface), while standard Playwright/Chromium automation uses Chromium's `AXTree` via CDP (`Accessibility.getFullAXTree`).
   - **Resolution:** Q3 documentation and system prompt explicitly distinguish Chromium AXTree, Firefox `nsIAccessible`, and OS-level accessibility APIs (Windows UIA / macOS AXAPI / Linux AT-SPI2) without conflating them.
4. **Q1 / Q2 Public Target Notes (PDF Pages 5–6):**
   - The PDF explicitly permits using a custom localized HTML5 Canvas WebSocket testbed (Q1) and a localized mock API security gateway (Q2) because live TradingView / Restful Booker lack standard unencrypted WebSocket modification or HMAC/nonce/replay enforcement. FraudWatch provides these local testbeds natively.

---

## 2. Requirements Traceability Matrix

| Req ID | Assignment / Prompt Ref | Mandatory Requirement | Implementation File(s) | Test File(s) | Verification Status / Evidence |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **REQ-01** | PDF Sec 0 (pp. 4–5) | Mandatory Pre-Evaluation Disclosures (36-month bond, stipend/CTC, Hyderabad relocation, motivations) | `submission/Section_0_Disclosures.md` | Manual candidate review | Placeholders preserved (no fabricated consent) |
| **REQ-02** | PDF Q1.1 (p. 5) | Real WebSocket stream + Playwright interception with Fibonacci delay `1000ms * fib(step)` capped at `8000ms` (1000,1000,2000,3000,5000,8000,8000) | `backend/app/services/websocket_manager.py`, `assignment/Q1_Canvas_Automation/network_interceptor.py` | `assignment/Q1_Canvas_Automation/test_canvas.py` | `reports/q1/q1_report.json`, `reports/q1/q1_execution.log` |
| **REQ-03** | PDF Q1.2 (p. 5) | Anti-AI pixel coordinate engine via `getImageData()` + `requestAnimationFrame` detecting gray-to-active color transition; no DOM/static coord/bbox cheats | `frontend/src/canvas/PipelineCanvas.tsx`, `assignment/Q1_Canvas_Automation/pixel_engine.js` | `assignment/Q1_Canvas_Automation/test_canvas.py` | `reports/q1/q1_report.json` |
| **REQ-04** | PDF Q1.3 (pp. 5–6) | Timed chained action (`Hover -> Drag 15px X -> Click`) within `30ms–100ms` of pixel validation using monotonic clock | `frontend/src/canvas/PipelineCanvas.tsx`, `assignment/Q1_Canvas_Automation/test_canvas.py` | `assignment/Q1_Canvas_Automation/test_canvas.py` | `reports/q1/q1_report.json` |
| **REQ-05** | PDF Q1.3 (p. 6) | Custom circuit breaker (`CLOSED`, `OPEN`, `HALF_OPEN`) handling stale frames, coordinate drift, repaint lag; controlled failure + recovery | `assignment/Q1_Canvas_Automation/circuit_breaker.py`, `frontend/src/canvas/PipelineCanvas.tsx` | `assignment/Q1_Canvas_Automation/test_canvas.py` | `reports/q1/q1_report.json` |
| **REQ-06** | PDF Q1.4 (p. 6) | Inject corrupted mathematical state (`1e+7`, fractional minor units) over WS; verify frontend structured error boundary rejects it without ledger mutation | `frontend/src/services/wsValidator.ts`, `assignment/Q1_Canvas_Automation/network_interceptor.py` | `assignment/Q1_Canvas_Automation/test_canvas.py` | `reports/q1/q1_report.json` |
| **REQ-07** | PDF Q2.1–2 (p. 6) | `POST` creates tx returning ID in header + challenge nonce + server timestamp + salt; `PUT` signs raw body + microsecond timestamp + salt + nonce + tx ID using HMAC-SHA512 `X-Frugal-Mac` | `backend/app/routes/transactions.py`, `backend/app/services/crypto.py`, `assignment/Q2_API_Security/signing_client.py` | `assignment/Q2_API_Security/test_replay.py`, `tests/test_security.py` | `reports/q2/q2_report.json`, `reports/q2/q2_execution.log` |
| **REQ-08** | PDF Q2.3–4 (pp. 6–7) | Replay identical `PUT` payload & headers within 150ms; assert HTTP 409/422 rejection, single processing, atomic nonce consumption, no double balance change; alert if 200/201 | `backend/app/services/crypto.py`, `backend/app/services/transactions.py` | `assignment/Q2_API_Security/test_replay.py`, `tests/test_security.py` | `reports/q2/q2_report.json` |
| **REQ-09** | PDF Q3 (p. 7) | Nested open/closed Shadow DOM with regenerated obfuscated classes, ARIA roles, `aria-live`, resilient accessibility-based locator strategy, CoT system prompt, honest limitation docs | `assignment/Q3_Shadow_DOM/shadow_demo.html`, `shadow_components.js`, `accessibility_strategy.md`, `system_prompt.md` | `assignment/Q3_Shadow_DOM/test_shadow_accessibility.py` | `reports/q3/q3_report.json` |
| **REQ-10** | Master Prompt Sec 6–8, 13–14 | Three shared workspaces (Customer Portal, Fraud Operations, Engineering Lab), integer minor-unit atomic ledger, explainable risk engine | `backend/app/services/ledger.py`, `risk_engine.py`, `frontend/src/pages/*` | `tests/test_transactions.py`, `tests/test_risk.py` | `reports/pytest/pytest_report.json` |
| **REQ-11** | Master Prompt Sec 15 | Hugging Face `InferenceClient` security assistant + explicit connection states + deterministic rule-based fallback | `backend/app/services/huggingface_service.py`, `backend/app/routes/ai.py` | `tests/test_ai_fallback.py` | `reports/pytest/pytest_report.json` |
| **REQ-12** | PDF Sec B (Q4–Q20), Q21, Q22, Q23 | All Section B answers (<=150 words each), Behavioral Choices, Topic A Technical Article (750–1500 words), Portfolio placeholders, Video CV script, Submission template | `submission/*.md` | Word-count & completeness verification | `submission/*` |
