import asyncio
import json
import uuid
from datetime import datetime, timezone
from typing import Any
from fastapi import WebSocket
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import TransactionEvent


class WebSocketManager:
    def __init__(self) -> None:
        self._connections: set[WebSocket] = set()
        self._lock = asyncio.Lock()

    async def connect(self, websocket: WebSocket) -> None:
        await websocket.accept()
        async with self._lock:
            self._connections.add(websocket)

    async def disconnect(self, websocket: WebSocket) -> None:
        async with self._lock:
            self._connections.discard(websocket)

    @property
    def active_count(self) -> int:
        return len(self._connections)

    def _next_sequence(self, db: Session) -> int:
        current_max = db.execute(select(func.coalesce(func.max(TransactionEvent.sequence_num), 0))).scalar_one()
        return int(current_max) + 1

    def record_event(
        self,
        db: Session,
        *,
        event_type: str,
        transaction_id: str | None,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        seq = self._next_sequence(db)
        event_id = f"EVT-{uuid.uuid4().hex[:10]}"
        ts = datetime.now(timezone.utc).isoformat()
        record = TransactionEvent(
            id=event_id,
            sequence_num=seq,
            transaction_id=transaction_id,
            event_type=event_type,
            payload_json=json.dumps(payload),
        )
        db.add(record)
        db.flush()
        return {
            "event_id": event_id,
            "sequence_num": seq,
            "transaction_id": transaction_id,
            "timestamp": ts,
            "event_type": event_type,
            "payload": payload,
        }

    async def broadcast(self, message: dict[str, Any]) -> None:
        async with self._lock:
            targets = list(self._connections)
        if not targets:
            return
        dead: list[WebSocket] = []
        raw = json.dumps(message)
        for ws in targets:
            try:
                await ws.send_text(raw)
            except Exception:
                dead.append(ws)
        if dead:
            async with self._lock:
                for ws in dead:
                    self._connections.discard(ws)

    async def emit_and_broadcast(
        self,
        db: Session,
        *,
        event_type: str,
        transaction_id: str | None,
        payload: dict[str, Any],
    ) -> dict[str, Any]:
        message = self.record_event(
            db,
            event_type=event_type,
            transaction_id=transaction_id,
            payload=payload,
        )
        db.commit()
        await self.broadcast(message)
        return message


ws_manager = WebSocketManager()
