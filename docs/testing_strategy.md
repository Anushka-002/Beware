# FraudWatch Testing Strategy

| Suite | Scope | Command | Evidence Output |
| :--- | :--- | :--- | :--- |
| **Backend Unit (`tests/`)** | Atomic ledger, fund conservation, malformed monetary rejection, HMAC replay, risk flagging, AI fallback | `pytest tests -v` | `reports/pytest/pytest_report.json` |
| **Q1 Canvas (`assignment/Q1_Canvas_Automation/`)** | Playwright `route_web_socket` Fibonacci jitter, `getImageData()` pixel clustering, 30–100ms chained interaction, circuit breaker recovery, `1e+7` WS state corruption | `python assignment/Q1_Canvas_Automation/test_canvas.py` | `reports/q1/q1_report.json`, `q1_execution.log` |
| **Q2 API Security (`assignment/Q2_API_Security/`)** | Dynamic POST→PUT HMAC-SHA512 signing, `<150ms` replay rejection (`409`), tampered signature/body (`401`), concurrent duplicate race | `python assignment/Q2_API_Security/test_replay.py` | `reports/q2/q2_report.json`, `q2_execution.log` |
| **Q3 Shadow DOM (`assignment/Q3_Shadow_DOM/`)** | Obfuscated class regeneration, `shadowRoot === null` closed boundary proof, Chromium CDP `Accessibility.getFullAXTree` inspection | `python assignment/Q3_Shadow_DOM/test_shadow_accessibility.py` | `reports/q3/q3_report.json` |

Manual sandbox simulations in the **Engineering Lab** UI are explicitly tagged `source: "manual_simulation"` and are never presented as automated test evidence.
