# Troubleshooting Guide (Windows PowerShell)

1. **`python -m uvicorn` or `npm run dev` port already in use:**
   Check processes on ports 8000 / 5173:
   ```powershell
   Get-NetTCPConnection -LocalPort 8000,5173 -ErrorAction SilentlyContinue
   ```
2. **Playwright missing Chromium executable:**
   ```powershell
   python -m playwright install chromium
   ```
3. **WebSocket shows `reconnecting` in UI:**
   Ensure FastAPI backend is running on `http://127.0.0.1:8000` before opening `http://127.0.0.1:5173`. Vite proxies `/api` and `/ws` to port `8000`.
4. **Hugging Face shows `Rule Fallback` or `unavailable`:**
   - Copy `backend\.env.example` to `backend\.env` and set `HF_TOKEN=<your_token>`.
   - Click the AI status pill in the top navigation bar to run `POST /api/ai/test-connection`.
   - Confirm your chosen `HF_MODEL_ID` supports hosted inference with `HF_PROVIDER=auto`.
5. **Reset corrupted or exhausted test balances:**
   Run `scripts/reset_demo.ps1` or click **Reset Sandbox** in the Engineering Lab.
