import time
from dataclasses import dataclass, asdict
from enum import Enum
from typing import Awaitable, Callable


class CircuitState(str, Enum):
    CLOSED = "CLOSED"
    OPEN = "OPEN"
    HALF_OPEN = "HALF_OPEN"


@dataclass
class CircuitTransition:
    from_state: str
    to_state: str
    reason: str
    timestamp_ms: float
    grid_offset_x: float
    grid_offset_y: float


class CanvasCircuitBreaker:
    """
    Circuit breaker wrapping Canvas interaction layer.
    Detects stale frames, target coordinate deviations, repaint lag,
    invalid target pixels, and failed interactions; recalculates fresh pixel
    coordinates and grid offsets before probing recovery.
    """

    def __init__(self, max_drift_px: float = 12.0, max_retries: int = 3) -> None:
        self.state: CircuitState = CircuitState.CLOSED
        self.max_drift_px = max_drift_px
        self.max_retries = max_retries
        self.failure_count = 0
        self.grid_offset_x = 0.0
        self.grid_offset_y = 0.0
        self.last_valid_coords: tuple[float, float] | None = None
        self.transitions: list[CircuitTransition] = []

    def _record_transition(self, target: CircuitState, reason: str) -> None:
        self.transitions.append(
            CircuitTransition(
                from_state=self.state.value,
                to_state=target.value,
                reason=reason,
                timestamp_ms=round(time.perf_counter() * 1000.0, 3),
                grid_offset_x=round(self.grid_offset_x, 2),
                grid_offset_y=round(self.grid_offset_y, 2),
            )
        )
        self.state = target

    def trip(self, reason: str) -> None:
        self.failure_count += 1
        if self.state != CircuitState.OPEN:
            self._record_transition(CircuitState.OPEN, reason)

    def validate_coordinates(self, new_x: float, new_y: float) -> bool:
        if self.last_valid_coords is None:
            self.last_valid_coords = (new_x, new_y)
            return True
        dx = abs(new_x - self.last_valid_coords[0])
        dy = abs(new_y - self.last_valid_coords[1])
        if dx > self.max_drift_px or dy > self.max_drift_px:
            self.grid_offset_x = new_x - self.last_valid_coords[0]
            self.grid_offset_y = new_y - self.last_valid_coords[1]
            self.trip(f"Coordinate drift exceeded threshold (dx={dx:.1f}px, dy={dy:.1f}px)")
            return False
        return True

    async def recover_and_execute(
        self,
        recalculate_pixels_fn: Callable[[], Awaitable[dict | None]],
        wait_fresh_raf_fn: Callable[[], Awaitable[None]],
        probe_action_fn: Callable[[float, float], Awaitable[bool]],
    ) -> dict:
        """
        Executes recovery sequence when circuit is OPEN:
        1. Stop unsafe interactions
        2. Recalculate coordinates from fresh pixels
        3. Update target grid offsets
        4. Wait for a valid new RAF rendering event
        5. Enter HALF_OPEN and run bounded recovery probe
        6. Transition to CLOSED only on verified success
        """
        if self.state == CircuitState.CLOSED:
            return {"recovered": True, "state": self.state.value, "attempts": 0}

        for attempt in range(1, self.max_retries + 1):
            await wait_fresh_raf_fn()
            fresh = await recalculate_pixels_fn()
            if not fresh:
                continue

            new_x = float(fresh["viewportX"])
            new_y = float(fresh["viewportY"])
            if self.last_valid_coords is not None:
                self.grid_offset_x = new_x - self.last_valid_coords[0]
                self.grid_offset_y = new_y - self.last_valid_coords[1]
            self.last_valid_coords = (new_x, new_y)

            self._record_transition(
                CircuitState.HALF_OPEN,
                f"Recovery probe attempt {attempt} at updated grid offset ({self.grid_offset_x:.1f}, {self.grid_offset_y:.1f})",
            )

            ok = await probe_action_fn(new_x, new_y)
            if ok:
                self._record_transition(CircuitState.CLOSED, "Recovery probe succeeded; resuming normal execution.")
                return {
                    "recovered": True,
                    "state": self.state.value,
                    "attempts": attempt,
                    "updated_coords": {"x": new_x, "y": new_y},
                }

        return {"recovered": False, "state": self.state.value, "attempts": self.max_retries}

    def export_transitions(self) -> list[dict]:
        return [asdict(t) for t in self.transitions]
