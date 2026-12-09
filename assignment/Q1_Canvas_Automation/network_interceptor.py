import asyncio
import json
import time
from dataclasses import dataclass, asdict
from typing import Any, Callable


def fibonacci_delay_ms(step: int, cap_ms: int = 8000) -> int:
    """
    Required delay progression: 1000ms * Fibonacci(step), capped at 8000ms.
    step 1 -> 1000, step 2 -> 1000, step 3 -> 2000, step 4 -> 3000,
    step 5 -> 5000, step 6 -> 8000, step 7+ -> 8000.
    """
    if step <= 2:
        fib = 1
    else:
        a, b = 1, 1
        for _ in range(3, step + 1):
            a, b = b, a + b
        fib = b
    return min(cap_ms, 1000 * fib)


@dataclass
class InterceptedWsRecord:
    message_id: str
    event_type: str
    fibonacci_step: int
    intended_delay_ms: int
    original_arrival_ms: float
    actual_forwarding_ms: float
    observed_delay_ms: float
    corrupted_injected: bool = False


class WebSocketFibonacciInterceptor:
    """
    Playwright WebSocket route interceptor applying asynchronous Fibonacci jitter
    and optional mathematical state corruption injection.
    """

    def __init__(
        self,
        *,
        apply_delays: bool = True,
        max_delay_cap_ms: int = 8000,
        inject_corruption_on_event: str | None = None,
    ) -> None:
        self.apply_delays = apply_delays
        self.max_delay_cap_ms = max_delay_cap_ms
        self.inject_corruption_on_event = inject_corruption_on_event
        self.step = 0
        self.records: list[InterceptedWsRecord] = []
        self._active_ws_route = None
        self._pending_tasks: set[asyncio.Task] = set()
        self._corruption_sent = False

    async def attach(self, page) -> None:
        async def _route_handler(ws):
            self._active_ws_route = ws
            server = ws.connect_to_server()

            def on_client_msg(payload):
                server.send(payload)

            def on_server_msg(payload):
                task = asyncio.create_task(self._forward_with_jitter(ws, payload))
                self._pending_tasks.add(task)
                task.add_done_callback(self._pending_tasks.discard)

            ws.on_message(on_client_msg)
            server.on_message(on_server_msg)

        await page.route_web_socket("**/ws/transactions", _route_handler)

    async def _forward_with_jitter(self, ws, raw_payload: str | bytes) -> None:
        arrival_ms = time.perf_counter() * 1000.0
        self.step += 1
        current_step = self.step
        intended_delay = (
            fibonacci_delay_ms(current_step, self.max_delay_cap_ms)
            if self.apply_delays
            else 0
        )

        text_payload = raw_payload.decode("utf-8") if isinstance(raw_payload, bytes) else raw_payload
        msg_id = f"ws-step-{current_step}"
        evt_type = "UNKNOWN"
        corrupted = False

        try:
            parsed = json.loads(text_payload)
            msg_id = str(parsed.get("event_id", msg_id))
            evt_type = str(parsed.get("event_type", evt_type))

            if (
                self.inject_corruption_on_event
                and not self._corruption_sent
                and evt_type == self.inject_corruption_on_event
            ):
                parsed["event_type"] = "CORRUPTED_STATE_INJECTION"
                parsed["payload"]["amount_minor"] = "1e+7"
                parsed["payload"]["balance_minor"] = 4500.75
                parsed["payload"]["status"] = "CORRUPTED"
                text_payload = json.dumps(parsed)
                evt_type = "CORRUPTED_STATE_INJECTION"
                corrupted = True
                self._corruption_sent = True
        except Exception:
            pass

        if intended_delay > 0:
            await asyncio.sleep(intended_delay / 1000.0)

        forward_ms = time.perf_counter() * 1000.0
        try:
            ws.send(text_payload)
        except Exception:
            return

        self.records.append(
            InterceptedWsRecord(
                message_id=msg_id,
                event_type=evt_type,
                fibonacci_step=current_step,
                intended_delay_ms=intended_delay,
                original_arrival_ms=round(arrival_ms, 3),
                actual_forwarding_ms=round(forward_ms, 3),
                observed_delay_ms=round(forward_ms - arrival_ms, 3),
                corrupted_injected=corrupted,
            )
        )

    async def inject_corrupted_payload_directly(self) -> bool:
        if not self._active_ws_route:
            return False
        corrupted_msg = {
            "event_id": f"EVT-INJECTED-{int(time.time() * 1000)}",
            "sequence_num": 888888,
            "transaction_id": "TXN-CORRUPTED-Q1",
            "timestamp": str(time.time_ns() // 1000),
            "event_type": "CORRUPTED_STATE_INJECTION",
            "payload": {
                "transaction_id": "TXN-CORRUPTED-Q1",
                "amount_minor": "1e+7",
                "balance_minor": 199.995,
                "status": "CORRUPTED",
            },
        }
        self._active_ws_route.send(json.dumps(corrupted_msg))
        self.records.append(
            InterceptedWsRecord(
                message_id=corrupted_msg["event_id"],
                event_type="CORRUPTED_STATE_INJECTION",
                fibonacci_step=self.step + 1,
                intended_delay_ms=0,
                original_arrival_ms=round(time.perf_counter() * 1000.0, 3),
                actual_forwarding_ms=round(time.perf_counter() * 1000.0, 3),
                observed_delay_ms=0.0,
                corrupted_injected=True,
            )
        )
        return True

    async def flush_pending(self) -> None:
        if self._pending_tasks:
            await asyncio.gather(*list(self._pending_tasks), return_exceptions=True)

    def export_records(self) -> list[dict[str, Any]]:
        return [asdict(r) for r in self.records]
