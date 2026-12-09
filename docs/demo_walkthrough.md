# FraudWatch — Repeatable Demonstration Walkthrough

1. **Demo 1 — Normal Customer Transaction:**
   - Switch to **Customer Portal**, select `ACC-1001` (Alice Vance), enter `$150.00` to `ACC-1002`, keep *Trusted Device & Home*, click **Review Transfer Details → Confirm & Authorize Transfer**.
   - Observe the live 6-stage journey complete (`COMMITTED`), verify `ACC-1001` balance decreases by `$150.00`, then switch to **Fraud Operations** / **Engineering Lab** to see the identical shared record and Canvas packet.
2. **Demo 2 — Suspicious Transaction & AI + Analyst Review:**
   - Submit `$9,000.00` under category `wire_international` with *New Device + SG-SIN*.
   - Transaction enters `UNDER_REVIEW` without debiting funds. Open **Fraud Operations**, inspect the triggered demonstration risk rules, click **Explain with AI** (shows Hugging Face or Rule-Based Fallback), enter a rationale, and click **Approve & Commit** or **Reject**.
3. **Demo 3 — Q1 Canvas Chaos & Pixel Discovery:**
   - Run `python assignment/Q1_Canvas_Automation/test_canvas.py`. Observe real WebSocket interception with Fibonacci delays, `getImageData()` gray→active pixel detection, `Hover → Drag 15px → Click` within 30–100ms, Circuit Breaker `OPEN → HALF_OPEN → CLOSED` recovery, and `1e+7` state corruption rejection.
4. **Demo 4 — Q2 Cryptographic Replay Protection:**
   - Run `python assignment/Q2_API_Security/test_replay.py`. Observe dynamic POST challenge extraction, HMAC-SHA512 PUT `200 OK`, `<150ms` replay `409 Conflict`, and unchanged balances after replay.
5. **Demo 5 — Q3 Closed Shadow DOM & Accessibility Tree:**
   - Open `assignment/Q3_Shadow_DOM/shadow_demo.html` and run `python assignment/Q3_Shadow_DOM/test_shadow_accessibility.py`.
6. **Demo 6 — AI Unavailable Fallback:**
   - With `HF_TOKEN` unset (or invalid), click **Explain with AI** in Fraud Operations and verify deterministic rule-based explanations work without disrupting transaction processing.
