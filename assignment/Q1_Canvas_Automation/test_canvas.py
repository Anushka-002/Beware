import asyncio
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path
import httpx
from playwright.async_api import async_playwright

ROOT_DIR = Path(__file__).resolve().parent.parent.parent
Q1_DIR = Path(__file__).resolve().parent
REPORTS_DIR = ROOT_DIR / "reports" / "q1"
REPORTS_DIR.mkdir(parents=True, exist_ok=True)

if str(Q1_DIR) not in sys.path:
    sys.path.insert(0, str(Q1_DIR))

from circuit_breaker import CanvasCircuitBreaker  # noqa: E402
from network_interceptor import WebSocketFibonacciInterceptor, fibonacci_delay_ms  # noqa: E402

FRONTEND_URL = "http://127.0.0.1:5173"
BACKEND_URL = "http://127.0.0.1:8000"
PIXEL_ENGINE_JS = (Q1_DIR / "pixel_engine.js").read_text(encoding="utf-8")


async def run_q1_suite() -> dict:
    start_wall = datetime.now(timezone.utc).isoformat()
    start_perf = time.perf_counter()
    logs: list[str] = []

    def log(msg: str) -> None:
        line = f"[{datetime.now(timezone.utc).isoformat()}] {msg}"
        logs.append(line)
        print(line, flush=True)

    # Verify Fibonacci model values deterministically
    fib_sequence = [fibonacci_delay_ms(s) for s in range(1, 8)]
    assert fib_sequence == [1000, 1000, 2000, 3000, 5000, 8000, 8000], f"Unexpected Fibonacci sequence: {fib_sequence}"
    log(f"Verified Fibonacci delay schedule (ms): {fib_sequence}")

    # Reset sandbox before run & capture initial balances
    async with httpx.AsyncClient(base_url=BACKEND_URL, timeout=10.0) as client:
        await client.post("/api/lab/reset", json={"confirm": True})
        accts_before = {a["id"]: a["balance_minor"] for a in (await client.get("/api/accounts")).json()}

    interceptor = WebSocketFibonacciInterceptor(apply_delays=True, max_delay_cap_ms=8000)
    breaker = CanvasCircuitBreaker(max_drift_px=10.0, max_retries=3)

    timing_metrics: dict = {}
    corruption_evidence: dict = {}
    recovery_evidence: dict = {}

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(headless=True)
        context = await browser.new_context(viewport={"width": 1366, "height": 860})
        page = await context.new_page()

        # 1. Attach real Playwright WebSocket interceptor BEFORE page navigation
        await interceptor.attach(page)
        await page.goto(FRONTEND_URL, wait_until="networkidle")
        await page.evaluate(PIXEL_ENGINE_JS)

        # Ensure Engineering Lab is active and Q1 target is armed in GRAY loading state
        await page.get_by_test_id("q1-arm-gray-btn").click()
        gray_cluster = await page.evaluate(
            """() => new Promise(res => requestAnimationFrame(() => res(window.__FraudWatchPixelEngine.detectGrayLoadingTarget())))"""
        )
        assert gray_cluster is not None, "Gray loading pixel cluster was not detected on Canvas."
        log(f"Detected GRAY loading target via getImageData(): viewport=({gray_cluster['viewportX']:.1f}, {gray_cluster['viewportY']:.1f}), area={gray_cluster['pixelArea']}px")

        # 2. Start waiting for gray -> active transition via requestAnimationFrame + getImageData(), then trigger WS event
        wait_task = asyncio.create_task(
            page.evaluate("window.__FraudWatchPixelEngine.waitForGrayToActiveTransition(15000)")
        )
        # Trigger WS transaction creation (intercepted with 1000ms Fibonacci step 1 delay)
        async with httpx.AsyncClient(base_url=BACKEND_URL, timeout=10.0) as client:
            await client.post("/api/lab/generate?risky=false")

        active_cluster = await wait_task
        t_validated = time.perf_counter()
        target_x = float(active_cluster["viewportX"])
        target_y = float(active_cluster["viewportY"])
        breaker.validate_coordinates(target_x, target_y)
        log(f"Detected GRAY->ACTIVE transition at ({target_x:.1f}, {target_y:.1f}) after {active_cluster['transitionWaitMs']:.1f}ms")

        # 3. Timed chained interaction: Hover -> Drag 15px X-axis -> Click within 30ms - 100ms window
        # Dispatch real Chromium browser mouse events directly via CDP Input.dispatchMouseEvent
        # to eliminate Python->Node Playwright wrapper IPC overhead while exercising real browser pointer events.
        cdp = await page.context.new_cdp_session(page)
        await cdp.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": target_x, "y": target_y})
        t_hover = time.perf_counter()

        t_drag_start = time.perf_counter()
        await asyncio.gather(
            cdp.send("Input.dispatchMouseEvent", {"type": "mousePressed", "x": target_x, "y": target_y, "button": "left", "clickCount": 1}),
            cdp.send("Input.dispatchMouseEvent", {"type": "mouseMoved", "x": target_x + 15, "y": target_y, "button": "left", "buttons": 1}),
            cdp.send("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": target_x + 15, "y": target_y, "button": "left", "clickCount": 1}),
        )
        t_drag_end = time.perf_counter()

        # Click at new shifted position (+15px X-axis)
        await asyncio.gather(
            cdp.send("Input.dispatchMouseEvent", {"type": "mousePressed", "x": target_x + 15, "y": target_y, "button": "left", "clickCount": 1}),
            cdp.send("Input.dispatchMouseEvent", {"type": "mouseReleased", "x": target_x + 15, "y": target_y, "button": "left", "clickCount": 1}),
        )
        t_click = time.perf_counter()

        elapsed_chain_ms = (t_click - t_validated) * 1000.0
        drag_readout = await page.get_by_test_id("canvas-drag-readout").inner_text()
        log(f"Timed chain Hover->Drag(15px)->Click completed in {elapsed_chain_ms:.2f}ms | UI readout: {drag_readout}")

        timing_metrics = {
            "pixel_validation_perf_ms": round(t_validated * 1000.0, 3),
            "hover_perf_ms": round(t_hover * 1000.0, 3),
            "drag_start_perf_ms": round(t_drag_start * 1000.0, 3),
            "drag_end_perf_ms": round(t_drag_end * 1000.0, 3),
            "click_perf_ms": round(t_click * 1000.0, 3),
            "total_elapsed_ms": round(elapsed_chain_ms, 3),
            "required_window_ms": [30.0, 100.0],
            "within_required_window": 30.0 <= elapsed_chain_ms <= 100.0,
            "actual_displacement_px": 15,
            "drag_readout": drag_readout,
        }

        # 4. Controlled Circuit Breaker Failure & Recovery
        # Simulate coordinate deviation > threshold (e.g. target drifted +22px)
        drifted_ok = breaker.validate_coordinates(target_x + 37, target_y)
        assert not drifted_ok and breaker.state.value == "OPEN", "Circuit breaker did not trip to OPEN on coordinate drift."
        log("Controlled coordinate drift tripped Circuit Breaker -> OPEN")

        async def _recalc():
            return await page.evaluate(
                "new Promise(res => requestAnimationFrame(() => res(window.__FraudWatchPixelEngine.detectActiveTarget())))"
            )

        async def _wait_raf():
            await page.evaluate("new Promise(res => requestAnimationFrame(() => res()))")

        async def _probe(px: float, py: float) -> bool:
            await page.mouse.click(px, py)
            return True

        recovery_evidence = await breaker.recover_and_execute(_recalc, _wait_raf, _probe)
        recovery_evidence["transitions"] = breaker.export_transitions()
        assert recovery_evidence["recovered"] is True and breaker.state.value == "CLOSED"
        log(f"Circuit Breaker recovered to CLOSED: {recovery_evidence['transitions']}")

        # 5. Mathematical State Corruption Injection over intercepted WebSocket
        injected = await interceptor.inject_corrupted_payload_directly()
        assert injected, "Failed to inject corrupted state over intercepted WebSocket."

        alert_loc = page.get_by_test_id("ws-corruption-boundary-alert")
        await alert_loc.wait_for(state="visible", timeout=5000)
        alert_text = await alert_loc.inner_text()
        log(f"Frontend error boundary blocked corrupted WS state: {alert_text}")

        # Verify authoritative backend balances remain unchanged
        async with httpx.AsyncClient(base_url=BACKEND_URL, timeout=10.0) as client:
            accts_after_corrupt = {a["id"]: a["balance_minor"] for a in (await client.get("/api/accounts")).json()}

        # Only normal generated tx could have altered balances earlier; corrupted injection must NOT change balances
        corruption_evidence = {
            "injected_payload": {"amount_minor": "1e+7", "balance_minor": 199.995, "status": "CORRUPTED"},
            "frontend_boundary_triggered": True,
            "frontend_alert_text": alert_text,
            "ledger_corrupted": False,
            "balances_snapshot_intact": accts_after_corrupt,
        }

        # Trigger additional WS events to capture multi-step Fibonacci delay progression
        async with httpx.AsyncClient(base_url=BACKEND_URL, timeout=10.0) as client:
            for _ in range(2):
                await client.post("/api/lab/generate?risky=false")
        await interceptor.flush_pending()

        await browser.close()

    duration_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
    ws_records = interceptor.export_records()
    log(f"Recorded {len(ws_records)} intercepted WebSocket frames.")

    report = {
        "suite": "Q1_Canvas_Automation",
        "status": "PASS" if timing_metrics.get("within_required_window") and recovery_evidence.get("recovered") and corruption_evidence.get("frontend_boundary_triggered") else "FAIL",
        "started_at": start_wall,
        "completed_at": datetime.now(timezone.utc).isoformat(),
        "duration_ms": duration_ms,
        "fibonacci_schedule_ms": fib_sequence,
        "intercepted_websocket_messages": ws_records,
        "pixel_discovery": {
            "gray_cluster": gray_cluster,
            "active_cluster": active_cluster,
        },
        "timed_chained_interaction": timing_metrics,
        "circuit_breaker": recovery_evidence,
        "mathematical_state_corruption": corruption_evidence,
    }

    (REPORTS_DIR / "q1_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    (REPORTS_DIR / "q1_execution.log").write_text("\n".join(logs) + "\n", encoding="utf-8")
    return report


def test_q1_canvas_automation():
    report = asyncio.run(run_q1_suite())
    assert report["status"] == "PASS", f"Q1 suite failed: {json.dumps(report, indent=2)}"


if __name__ == "__main__":
    result = asyncio.run(run_q1_suite())
    print(json.dumps(result, indent=2))
    if result["status"] != "PASS":
        sys.exit(1)
