import asyncio
import json
import random
import uuid
from pathlib import Path
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse
from sqlalchemy.orm import Session

from app.config import get_settings
from app.database import SessionLocal, get_db
from app.models import Account, SecurityChallenge
from app.schemas import LabResetRequest, LabScenarioRequest
from app.seed import reset_and_seed
from app.services.crypto import compute_frugal_mac, issue_challenge, now_microseconds
from app.services.transactions import (
    create_transaction_pipeline,
    process_authorized_transaction,
    record_audit,
    record_incident,
)
from app.services.websocket_manager import ws_manager

router = APIRouter(prefix="/api/lab", tags=["lab"])

PROJECT_ROOT = Path(__file__).resolve().parent.parent.parent.parent
REPORTS_ROOT = PROJECT_ROOT / "reports"


class LabSimulationController:
    def __init__(self) -> None:
        self.running: bool = False
        self.rate_per_sec: float = 0.5
        self._task: asyncio.Task | None = None

    def start(self) -> None:
        if self.running:
            return
        self.running = True
        self._task = asyncio.create_task(self._loop())

    def stop(self) -> None:
        self.running = False
        if self._task and not self._task.done():
            self._task.cancel()
        self._task = None

    async def _loop(self) -> None:
        pairs = [
            ("ACC-1001", "ACC-1002"),
            ("ACC-1002", "ACC-1003"),
            ("ACC-1003", "ACC-1004"),
            ("ACC-1004", "ACC-1005"),
            ("ACC-1005", "ACC-1001"),
        ]
        try:
            while self.running:
                db = SessionLocal()
                try:
                    sender, recipient = random.choice(pairs)
                    amount_minor = random.choice([12500, 24000, 48000, 95000, 620000])
                    is_risky = amount_minor >= 500000
                    acct = db.get(Account, sender)
                    if acct and acct.balance_minor >= amount_minor:
                        await create_transaction_pipeline(
                            db,
                            sender_id=sender,
                            recipient_id=recipient,
                            amount_minor=amount_minor,
                            currency="USD",
                            category="wire_international" if is_risky else "general_transfer",
                            device_id="dev-sim-untrusted" if is_risky else acct.trusted_device,
                            location="DE-FRA" if is_risky else acct.home_location,
                            note="Lab stream simulated transfer",
                            idempotency_key=f"lab-{uuid.uuid4().hex[:12]}",
                            auto_process=True,
                        )
                        db.commit()
                except Exception:
                    db.rollback()
                finally:
                    db.close()

                interval = max(0.5, min(5.0, 1.0 / max(0.2, self.rate_per_sec)))
                await asyncio.sleep(interval)
        except asyncio.CancelledError:
            return


lab_controller = LabSimulationController()


@router.get("/status")
def lab_status():
    return {
        "running": lab_controller.running,
        "rate_per_sec": lab_controller.rate_per_sec,
        "active_ws_clients": ws_manager.active_count,
    }


@router.post("/start")
def lab_start():
    lab_controller.start()
    return lab_status()


@router.post("/stop")
def lab_stop():
    lab_controller.stop()
    return lab_status()


@router.post("/rate")
def lab_set_rate(rate_per_sec: float = Query(..., ge=0.2, le=2.0)):
    lab_controller.rate_per_sec = round(rate_per_sec, 2)
    return lab_status()


@router.post("/generate")
async def lab_generate_one(
    risky: bool = False,
    db: Session = Depends(get_db),
):
    sender = db.get(Account, "ACC-1001")
    amount_minor = 850000 if risky else 32500
    tx, _challenge, _ = await create_transaction_pipeline(
        db,
        sender_id="ACC-1001",
        recipient_id="ACC-1002",
        amount_minor=amount_minor,
        currency="USD",
        category="crypto_exchange" if risky else "general_transfer",
        device_id="dev-sim-unknown" if risky else (sender.trusted_device if sender else "dev-alice-mac"),
        location="SG-SIN" if risky else (sender.home_location if sender else "US-NY"),
        note="Lab single generated transaction",
        idempotency_key=f"lab-gen-{uuid.uuid4().hex[:12]}",
        auto_process=True,
    )
    db.commit()
    return {"transaction_id": tx.id, "status": tx.status, "risk_score": tx.risk_score}


@router.post("/scenario")
async def trigger_lab_scenario(
    payload: LabScenarioRequest,
    db: Session = Depends(get_db),
):
    settings = get_settings()
    scenario = payload.scenario

    if scenario == "normal":
        tx, _, _ = await create_transaction_pipeline(
            db,
            sender_id=payload.sender_id,
            recipient_id=payload.recipient_id,
            amount_minor=payload.amount_minor,
            currency="USD",
            category="general_transfer",
            device_id=None,
            location=None,
            note="Manual lab normal scenario",
            idempotency_key=f"scen-norm-{uuid.uuid4().hex[:10]}",
            auto_process=True,
        )
        db.commit()
        return {"scenario": scenario, "source": "manual_simulation", "transaction_id": tx.id, "status": tx.status}

    if scenario == "ws_jitter":
        tx, _, _ = await create_transaction_pipeline(
            db,
            sender_id=payload.sender_id,
            recipient_id=payload.recipient_id,
            amount_minor=payload.amount_minor,
            currency="USD",
            category="general_transfer",
            device_id=None,
            location=None,
            note="Manual lab WebSocket jitter scenario",
            idempotency_key=f"scen-jit-{uuid.uuid4().hex[:10]}",
            auto_process=False,
        )
        db.commit()
        await asyncio.sleep(0.35)
        await process_authorized_transaction(db, tx, verified_security=True)
        db.commit()
        return {"scenario": scenario, "source": "manual_simulation", "transaction_id": tx.id, "note": "Simulated server-side processing jitter."}

    if scenario == "stale_frame":
        tx_id = f"TXN-STALE-{uuid.uuid4().hex[:6].upper()}"
        record_incident(
            db,
            transaction_id=tx_id,
            incident_type="STALE_FRAME",
            severity="MEDIUM",
            summary="Manual stale frame simulation broadcast to test Canvas circuit-breaker recovery.",
            evidence={"simulated": True, "stale_age_ms": 2400},
        )
        await ws_manager.emit_and_broadcast(
            db,
            event_type="STALE_FRAME_DETECTED",
            transaction_id=tx_id,
            payload={"transaction_id": tx_id, "stale_frame": True, "frame_age_ms": 2400, "amount_minor": 15000},
        )
        return {"scenario": scenario, "source": "manual_simulation", "transaction_id": tx_id}

    if scenario == "corrupted_state":
        tx_id = f"TXN-CORRUPT-{uuid.uuid4().hex[:6].upper()}"
        record_incident(
            db,
            transaction_id=tx_id,
            incident_type="INVALID_MONETARY_STATE",
            severity="HIGH",
            summary="Manual corrupted mathematical state ('1e+7' / fractional minor unit) streamed for frontend boundary test.",
            evidence={"injected_amount": "1e+7", "injected_balance": 123.456},
        )
        db.commit()
        # Broadcast raw test payload without mutating ledger
        await ws_manager.broadcast({
            "event_id": f"EVT-CORRUPT-{uuid.uuid4().hex[:8]}",
            "sequence_num": 999999,
            "transaction_id": tx_id,
            "timestamp": str(now_microseconds()),
            "event_type": "CORRUPTED_STATE_INJECTION",
            "payload": {
                "transaction_id": tx_id,
                "amount_minor": "1e+7",
                "balance_minor": 4500.75,
                "status": "CORRUPTED",
            },
        })
        return {"scenario": scenario, "source": "manual_simulation", "transaction_id": tx_id, "ledger_modified": False}

    if scenario == "duplicate_replay":
        tx, challenge, _ = await create_transaction_pipeline(
            db,
            sender_id=payload.sender_id,
            recipient_id=payload.recipient_id,
            amount_minor=payload.amount_minor,
            currency="USD",
            category="general_transfer",
            device_id=None,
            location=None,
            note="Manual lab replay scenario",
            idempotency_key=f"scen-rep-{uuid.uuid4().hex[:10]}",
            auto_process=True,
        )
        # Mark challenge consumed then record blocked replay incident
        ch = db.get(SecurityChallenge, challenge.nonce)
        if ch:
            ch.consumed = True
            ch.consumed_at_us = now_microseconds()
        record_incident(
            db,
            transaction_id=tx.id,
            incident_type="DUPLICATE_REPLAY",
            severity="CRITICAL",
            summary=f"Manual replay simulation blocked on nonce {challenge.nonce[:10]}...; ledger committed once.",
            evidence={"transaction_id": tx.id, "http_status": 409},
        )
        record_audit(
            db,
            actor="lab-simulator",
            action="REPLAY_BLOCKED_SIMULATION",
            transaction_id=tx.id,
            details={"nonce": challenge.nonce[:10] + "..."},
        )
        await ws_manager.emit_and_broadcast(
            db,
            event_type="REPLAY_DETECTED",
            transaction_id=tx.id,
            payload={"transaction_id": tx.id, "code": "REPLAY_DETECTED", "status": tx.status, "amount_minor": tx.amount_minor},
        )
        return {"scenario": scenario, "source": "manual_simulation", "transaction_id": tx.id, "blocked_status": 409}

    if scenario == "invalid_hmac":
        tx, challenge, _ = await create_transaction_pipeline(
            db,
            sender_id=payload.sender_id,
            recipient_id=payload.recipient_id,
            amount_minor=payload.amount_minor,
            currency="USD",
            category="general_transfer",
            device_id=None,
            location=None,
            note="Manual lab invalid HMAC scenario",
            idempotency_key=f"scen-hmac-{uuid.uuid4().hex[:10]}",
            auto_process=False,
        )
        _ = compute_frugal_mac(settings.HMAC_SECRET_KEY, b"{}", tx.id, challenge.nonce, challenge.server_timestamp_us, challenge.salt_sequence)
        tx.status = "REJECTED"
        tx.security_status = "INVALID_SIGNATURE"
        tx.failure_stage = "SECURITY_VERIFICATION"
        tx.failure_reason = "Tampered X-Frugal-Mac rejected during simulation."
        record_incident(
            db,
            transaction_id=tx.id,
            incident_type="INVALID_SIGNATURE",
            severity="HIGH",
            summary="Simulated invalid HMAC-SHA512 signature rejected prior to ledger mutation.",
            evidence={"transaction_id": tx.id, "http_status": 401},
        )
        await ws_manager.emit_and_broadcast(
            db,
            event_type="INVALID_SIGNATURE",
            transaction_id=tx.id,
            payload={"transaction_id": tx.id, "code": "INVALID_HMAC_SIGNATURE", "status": "REJECTED", "amount_minor": tx.amount_minor},
        )
        return {"scenario": scenario, "source": "manual_simulation", "transaction_id": tx.id, "rejected_status": 401}

    # concurrent_conflict
    sender = db.get(Account, payload.sender_id)
    oversized_amt = (sender.balance_minor + 50000) if sender else 99999999
    tx, _, _ = await create_transaction_pipeline(
        db,
        sender_id=payload.sender_id,
        recipient_id=payload.recipient_id,
        amount_minor=oversized_amt,
        currency="USD",
        category="general_transfer",
        device_id=None,
        location=None,
        note="Manual lab concurrent conflict / insufficient balance scenario",
        idempotency_key=f"scen-conc-{uuid.uuid4().hex[:10]}",
        auto_process=True,
    )
    record_incident(
        db,
        transaction_id=tx.id,
        incident_type="CONCURRENT_CONFLICT",
        severity="HIGH",
        summary=f"Concurrent debit conflict simulation rejected {tx.id} cleanly without negative balance.",
        evidence={"attempted_amount_minor": oversized_amt, "available_minor": sender.balance_minor if sender else 0},
    )
    db.commit()
    return {"scenario": scenario, "source": "manual_simulation", "transaction_id": tx.id, "status": tx.status}


@router.post("/reset")
async def lab_reset(payload: LabResetRequest, db: Session = Depends(get_db)):
    if not payload.confirm:
        raise HTTPException(
            status_code=400,
            detail={"code": "CONFIRMATION_REQUIRED", "message": "Set confirm=true to reset sandbox data."},
        )
    lab_controller.stop()
    reset_and_seed(db)
    await ws_manager.broadcast({
        "event_id": f"EVT-RESET-{uuid.uuid4().hex[:8]}",
        "sequence_num": 3,
        "transaction_id": None,
        "timestamp": str(now_microseconds()),
        "event_type": "SANDBOX_RESET",
        "payload": {"reset": True},
    })
    return {"reset": True, "message": "Sandbox database reset to reproducible seed state."}


@router.get("/test-reports")
def get_test_reports():
    suites = []
    if REPORTS_ROOT.exists():
        for report_file in sorted(REPORTS_ROOT.rglob("*.json")):
            try:
                data = json.loads(report_file.read_text(encoding="utf-8"))
                rel = report_file.relative_to(REPORTS_ROOT).as_posix()
                suites.append({"file": rel, "report": data})
            except Exception as exc:
                suites.append({"file": report_file.name, "error": str(exc)})
    return {"reports_dir": str(REPORTS_ROOT), "suites": suites}


@router.get("/test-reports/download")
def download_test_report(file: str = Query(..., min_length=1)):
    target = (REPORTS_ROOT / file).resolve()
    if not str(target).startswith(str(REPORTS_ROOT.resolve())) or not target.is_file():
        raise HTTPException(status_code=404, detail={"code": "REPORT_NOT_FOUND", "message": "Requested report file does not exist."})
    return FileResponse(path=str(target), filename=target.name)
