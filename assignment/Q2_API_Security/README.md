# Q2 — Cryptographic Replay Testing, Stateful Nonces & Hash-Chain API Chaining

## Canonical Signing Specification
The `X-Frugal-Mac` header is an HMAC-SHA512 hex digest over:
```
raw_body_bytes + "|" + transaction_id + "|" + challenge_nonce + "|" + timestamp_us + "|" + salt_sequence
```
- `POST /api/transactions` returns `X-Transaction-Id`, `X-Challenge-Nonce`, `X-Server-Timestamp`, `X-Salt-Sequence`.
- `PUT /api/transactions/{id}/authorize` verifies HMAC-SHA512 using `hmac.compare_digest` over the exact raw request bytes, checks nonce ownership/expiry and timestamp freshness, and atomically consumes the nonce in SQLite (`UPDATE ... WHERE consumed = 0`).
- Replays within 150ms are rejected with `HTTP 409 Conflict` (`REPLAY_DETECTED`).

## Reproduction (Windows PowerShell)
1. Ensure backend is running at `http://127.0.0.1:8000`.
2. Run:
   ```powershell
   python assignment/Q2_API_Security/test_replay.py
   ```
   Or via pytest:
   ```powershell
   pytest assignment/Q2_API_Security/test_replay.py -v
   ```
