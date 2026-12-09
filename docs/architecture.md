# FraudWatch Architecture

FraudWatch uses a modular monolithic architecture backed by one shared SQLite database (`fraudwatch.db`) and one FastAPI server streaming live events over `WS /ws/transactions`.

## Shared Source-of-Truth Flow
1. **Customer Portal**, **Fraud Operations**, and **Engineering Lab** all communicate with the same FastAPI endpoints (`/api/*`) and subscribe to `/ws/transactions`.
2. **Integer Minor Currency Units:** All balances (`accounts.balance_minor`) and transfers (`transactions.amount_minor`) are stored and computed strictly as SQLite integers (USD cents). Floating-point and scientific notation (`1e+7`) inputs are rejected at both Pydantic API validation (`schemas.py`) and frontend WebSocket schema validation (`wsValidator.ts`).
3. **Atomic Ledger & Replay Safety:**
   - `crypto.py` issues single-use `SecurityChallenge` nonces and verifies `X-Frugal-Mac` (HMAC-SHA512 over raw bytes + `|tx_id|nonce|timestamp_us|salt`) with constant-time `hmac.compare_digest`, followed by atomic `UPDATE ... WHERE consumed = 0`.
   - `ledger.py` performs atomic conditional debit (`balance_minor >= amount_minor`) and recipient credit inside one SQLite transaction, guarded by unique `LedgerEntry` constraints (`transaction_id`, `account_id`, `entry_type`).
4. **Explainable Risk vs. Authorization:** Risk heuristics (`risk_engine.py`) run separately from cryptographic validation. High-risk transfers enter `UNDER_REVIEW` without debiting funds; analysts cannot override cryptographic/integrity rejections (`INVALID_SIGNATURE`, `REPLAY_BLOCKED`, `EXPIRED_NONCE`, `CORRUPTED_STATE`).
5. **HTML5 Canvas & Error Boundary:** `PipelineCanvas.tsx` renders real `requestAnimationFrame` packets with `devicePixelRatio` scaling, interactive hover/drag/click, and no DOM coordinate shortcuts.
