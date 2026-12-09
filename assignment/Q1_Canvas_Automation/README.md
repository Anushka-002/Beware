# Q1 — Dynamic HTML5 Canvas State Drifts & Asynchronous Race Interceptions

## Components
- `network_interceptor.py`: Playwright `page.route_web_socket` interceptor implementing the Fibonacci delay progression (`1000ms * fib(step)` capped at `8000ms`: `1000, 1000, 2000, 3000, 5000, 8000, 8000`) and mathematical state corruption injection (`"1e+7"`, `199.995`).
- `pixel_engine.js`: Pure `CanvasRenderingContext2D.getImageData()` + `requestAnimationFrame()` pixel cluster centroid calculator with `devicePixelRatio` correction. Zero static coordinates, zero DOM target locators, zero bounding-box cheats.
- `circuit_breaker.py`: `CLOSED` / `OPEN` / `HALF_OPEN` circuit breaker detecting coordinate drift / stale frames, recalculating fresh pixels, updating grid offsets, and executing bounded recovery probes.
- `test_canvas.py`: End-to-end Playwright suite outputting `reports/q1/q1_report.json` and `reports/q1/q1_execution.log`.

## Reproduction (Windows PowerShell)
1. Start backend (`http://127.0.0.1:8000`) and frontend (`http://127.0.0.1:5173`).
2. Run:
   ```powershell
   python assignment/Q1_Canvas_Automation/test_canvas.py
   ```
   Or via pytest:
   ```powershell
   pytest assignment/Q1_Canvas_Automation/test_canvas.py -v
   ```
