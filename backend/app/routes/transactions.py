import json
from typing import Optional
from fastapi import APIRouter, Depends, HTTPException, Request, Response
from fastapi.responses import JSONResponse
from pydantic import ValidationError
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import (
    Account,
    AuditLog,
    LedgerEntry,
    SecurityChallenge,
    SecurityIncident,
    Transaction,
    TransactionEvent,
)
from app.schemas import (
    AccountOut,
    ReviewRequest,
    TransactionAuthorizeBody,
    TransactionCreate,
)
from app.services.crypto import CryptoValidationError, verify_and_consume_challenge
from app.services.ledger import LedgerError, commit_transfer
from app.services.transactions import (
    create_transaction_pipeline,
    process_authorized_transaction,
    record_audit,
    record_incident,
    serialize_transaction,
)
from app.services.websocket_manager import ws_manager

router = APIRouter(prefix="/api", tags=["transactions"])


@router.get("/accounts", response_model=list[AccountOut])
def list_accounts(db: Session = Depends(get_db)):
    accounts = db.execute(select(Account).order_by(Account.id)).scalars().all()
    return accounts


@router.get("/transactions")
def list_transactions(
    search: Optional[str] = None,
    status: Optional[str] = None,
    risk_level: Optional[str] = None,
    limit: int = 100,
    db: Session = Depends(get_db),
):
    stmt = select(Transaction).order_by(desc(Transaction.created_at)).limit(min(limit, 500))
    rows = db.execute(stmt).scalars().all()
    results = []
    q = (search or "").strip().lower()
    for tx in rows:
        if status and status != "ALL" and tx.status != status:
            continue
        if risk_level and risk_level != "ALL" and tx.risk_level != risk_level:
            continue
        if q:
            haystack = f"{tx.id} {tx.sender_id} {tx.recipient_id} {tx.category} {tx.status} {tx.security_status}".lower()
            if q not in haystack:
                continue
        results.append(serialize_transaction(tx))
    return results


@router.post("/transactions")
async def create_transaction(
    payload: TransactionCreate,
    response: Response,
    db: Session = Depends(get_db),
):
    try:
        tx, challenge, is_replay = await create_transaction_pipeline(
            db,
            sender_id=payload.sender_id,
            recipient_id=payload.recipient_id,
            amount_minor=payload.amount_minor,
            currency=payload.currency,
            category=payload.category,
            device_id=payload.device_id,
            location=payload.location,
            note=payload.note,
            idempotency_key=payload.idempotency_key,
            auto_process=payload.auto_process,
        )
    except LedgerError as exc:
        db.rollback()
        raise HTTPException(
            status_code=exc.status_code,
            detail={
                "code": exc.code,
                "message": exc.message,
                "customer_message": exc.message,
            },
        ) from exc

    db.commit()
    db.refresh(tx)

    if is_replay:
        return JSONResponse(
            status_code=409,
            headers={
                "X-Transaction-Id": tx.id,
                "X-Challenge-Nonce": challenge.nonce if challenge else "",
                "X-Server-Timestamp": str(challenge.server_timestamp_us if challenge else ""),
                "X-Salt-Sequence": challenge.salt_sequence if challenge else "",
            },
            content={
                "code": "IDEMPOTENCY_CONFLICT",
                "message": "Duplicate idempotency_key detected.",
                "customer_message": f"This transaction request has already been processed. Your account has not been charged again. Reference: {tx.id}.",
                "transaction": json.loads(json.dumps(serialize_transaction(tx, challenge), default=str)),
            },
        )

    response.status_code = 201
    response.headers["X-Transaction-Id"] = tx.id
    if challenge:
        response.headers["X-Challenge-Nonce"] = challenge.nonce
        response.headers["X-Server-Timestamp"] = str(challenge.server_timestamp_us)
        response.headers["X-Salt-Sequence"] = challenge.salt_sequence
    return serialize_transaction(tx, challenge)


@router.get("/transactions/{tx_id}")
def get_transaction_detail(tx_id: str, db: Session = Depends(get_db)):
    tx = db.get(Transaction, tx_id)
    if tx is None:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Transaction not found."})

    challenge = db.execute(
        select(SecurityChallenge)
        .where(SecurityChallenge.transaction_id == tx_id)
        .order_by(desc(SecurityChallenge.created_at))
    ).scalar_one_or_none()

    ledger_entries = db.execute(
        select(LedgerEntry).where(LedgerEntry.transaction_id == tx_id).order_by(LedgerEntry.id)
    ).scalars().all()
    events = db.execute(
        select(TransactionEvent)
        .where(TransactionEvent.transaction_id == tx_id)
        .order_by(TransactionEvent.sequence_num)
    ).scalars().all()
    incidents = db.execute(
        select(SecurityIncident)
        .where(SecurityIncident.transaction_id == tx_id)
        .order_by(desc(SecurityIncident.created_at))
    ).scalars().all()
    audits = db.execute(
        select(AuditLog)
        .where(AuditLog.transaction_id == tx_id)
        .order_by(desc(AuditLog.created_at))
    ).scalars().all()

    return {
        "transaction": serialize_transaction(tx, challenge),
        "ledger_entries": [
            {
                "id": le.id,
                "account_id": le.account_id,
                "entry_type": le.entry_type,
                "amount_minor": le.amount_minor,
                "balance_after_minor": le.balance_after_minor,
                "created_at": le.created_at,
            }
            for le in ledger_entries
        ],
        "events": [
            {
                "id": ev.id,
                "sequence_num": ev.sequence_num,
                "event_type": ev.event_type,
                "payload": json.loads(ev.payload_json or "{}"),
                "created_at": ev.created_at,
            }
            for ev in events
        ],
        "incidents": [
            {
                "id": inc.id,
                "incident_type": inc.incident_type,
                "severity": inc.severity,
                "summary": inc.summary,
                "evidence": json.loads(inc.evidence_json or "{}"),
                "created_at": inc.created_at,
            }
            for inc in incidents
        ],
        "audit_logs": [
            {
                "id": a.id,
                "actor": a.actor,
                "action": a.action,
                "details": json.loads(a.details_json or "{}"),
                "created_at": a.created_at,
            }
            for a in audits
        ],
    }


@router.put("/transactions/{tx_id}/authorize")
async def authorize_transaction(
    tx_id: str,
    request: Request,
    db: Session = Depends(get_db),
):
    raw_body = await request.body()
    tx = db.get(Transaction, tx_id)
    if tx is None:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Transaction not found."})

    header_tx_id = request.headers.get("X-Transaction-Id")
    challenge_nonce = request.headers.get("X-Challenge-Nonce")
    timestamp_us = request.headers.get("X-Timestamp-Us")
    salt_sequence = request.headers.get("X-Salt-Sequence")
    provided_mac = request.headers.get("X-Frugal-Mac")

    try:
        verify_and_consume_challenge(
            db,
            raw_body_bytes=raw_body,
            path_transaction_id=tx_id,
            header_transaction_id=header_tx_id,
            challenge_nonce=challenge_nonce,
            timestamp_header=timestamp_us,
            salt_sequence=salt_sequence,
            provided_mac=provided_mac,
        )
    except CryptoValidationError as exc:
        # Preserve original committed status if this was a replay against an already-committed tx
        if tx.status not in ("COMMITTED", "UNDER_REVIEW"):
            tx.security_status = (
                "REPLAY_BLOCKED"
                if exc.incident_type == "DUPLICATE_REPLAY"
                else ("EXPIRED_NONCE" if exc.incident_type == "EXPIRED_NONCE" else "INVALID_SIGNATURE")
            )
            tx.status = "REJECTED"
            tx.failure_stage = "SECURITY_VERIFICATION"
            tx.failure_reason = exc.message
            tx.customer_message = (
                "This transaction request could not be verified or has already been submitted. "
                f"Your account has not been charged. Reference: {tx.id}."
            )

        record_incident(
            db,
            transaction_id=tx.id,
            incident_type=exc.incident_type,
            severity="CRITICAL" if exc.incident_type == "DUPLICATE_REPLAY" else "HIGH",
            summary=exc.message,
            evidence={
                "code": exc.code,
                "header_transaction_id": header_tx_id,
                "challenge_nonce_prefix": (challenge_nonce or "")[:10] + "...",
                "timestamp_us": timestamp_us,
            },
        )
        record_audit(
            db,
            actor="crypto-gateway",
            action=exc.code,
            transaction_id=tx.id,
            details={"status_code": exc.status_code, "incident_type": exc.incident_type},
        )
        ws_event_type = "REPLAY_DETECTED" if exc.incident_type == "DUPLICATE_REPLAY" else "INVALID_SIGNATURE"
        await ws_manager.emit_and_broadcast(
            db,
            event_type=ws_event_type,
            transaction_id=tx.id,
            payload={
                "transaction_id": tx.id,
                "code": exc.code,
                "status": tx.status,
                "security_status": exc.incident_type,
                "amount_minor": tx.amount_minor,
            },
        )
        raise HTTPException(
            status_code=exc.status_code,
            detail={
                "code": exc.code,
                "message": exc.message,
                "transaction_id": tx.id,
                "customer_message": f"Request rejected ({exc.code}). Your account was not charged again. Reference: {tx.id}.",
            },
        ) from exc

    if raw_body.strip():
        try:
            parsed_body = TransactionAuthorizeBody.model_validate_json(raw_body)
        except ValidationError as exc:
            tx.status = "REJECTED"
            tx.security_status = "CORRUPTED_STATE"
            tx.failure_stage = "VALIDATION"
            tx.failure_reason = "Invalid monetary state in authorization payload."
            record_incident(
                db,
                transaction_id=tx.id,
                incident_type="INVALID_MONETARY_STATE",
                severity="HIGH",
                summary="Rejected malformed monetary payload during PUT authorization.",
                evidence={"errors": str(exc)[:300]},
            )
            db.commit()
            raise HTTPException(
                status_code=422,
                detail={"code": "INVALID_MONETARY_STATE", "message": "Malformed monetary payload rejected."},
            ) from exc

        if parsed_body.amount_minor is not None:
            tx.amount_minor = parsed_body.amount_minor
        if parsed_body.category is not None:
            tx.category = parsed_body.category
        if parsed_body.note is not None:
            tx.note = parsed_body.note

    await process_authorized_transaction(db, tx, verified_security=True)
    db.commit()
    db.refresh(tx)
    return serialize_transaction(tx)


@router.post("/transactions/{tx_id}/review")
async def review_transaction(
    tx_id: str,
    payload: ReviewRequest,
    db: Session = Depends(get_db),
):
    tx = db.get(Transaction, tx_id)
    if tx is None:
        raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Transaction not found."})

    if tx.security_status in {"INVALID_SIGNATURE", "REPLAY_BLOCKED", "EXPIRED_NONCE", "CORRUPTED_STATE"}:
        raise HTTPException(
            status_code=403,
            detail={
                "code": "SECURITY_OVERRIDE_FORBIDDEN",
                "message": f"Analysts cannot override cryptographic or integrity blocks ({tx.security_status}).",
            },
        )

    if tx.status != "UNDER_REVIEW":
        raise HTTPException(
            status_code=409,
            detail={"code": "INVALID_REVIEW_STATE", "message": f"Transaction status '{tx.status}' is not eligible for review."},
        )

    tx.reviewed_by = payload.analyst_id
    tx.review_reason = payload.reason

    if payload.decision == "REJECT":
        tx.status = "REJECTED"
        tx.failure_stage = "ANALYST_REVIEW"
        tx.failure_reason = payload.reason
        tx.customer_message = f"Your transfer was declined after security review. No funds were debited. Reference: {tx.id}."
        record_audit(
            db,
            actor=payload.analyst_id,
            action="ANALYST_REJECTED",
            transaction_id=tx.id,
            details={"reason": payload.reason},
        )
        await ws_manager.emit_and_broadcast(
            db,
            event_type="TRANSACTION_REJECTED",
            transaction_id=tx.id,
            payload={"transaction_id": tx.id, "status": "REJECTED", "reviewed_by": payload.analyst_id, "amount_minor": tx.amount_minor},
        )
        db.commit()
        db.refresh(tx)
        return serialize_transaction(tx)

    try:
        sender_after, recipient_after = commit_transfer(db, tx)
    except LedgerError as exc:
        tx.status = "REJECTED"
        tx.failure_stage = "LEDGER_COMMIT"
        tx.failure_reason = exc.message
        record_audit(
            db,
            actor=payload.analyst_id,
            action="ANALYST_APPROVE_FAILED_LEDGER",
            transaction_id=tx.id,
            details={"error": exc.message},
        )
        db.commit()
        raise HTTPException(status_code=exc.status_code, detail={"code": exc.code, "message": exc.message}) from exc

    tx.status = "COMMITTED"
    tx.customer_message = f"Your transfer of ${tx.amount_minor / 100:,.2f} was approved after review and committed. Reference: {tx.id}."
    record_audit(
        db,
        actor=payload.analyst_id,
        action="ANALYST_APPROVED_AND_COMMITTED",
        transaction_id=tx.id,
        details={
            "reason": payload.reason,
            "sender_balance_after": sender_after,
            "recipient_balance_after": recipient_after,
        },
    )
    await ws_manager.emit_and_broadcast(
        db,
        event_type="TRANSACTION_APPROVED",
        transaction_id=tx.id,
        payload={"transaction_id": tx.id, "status": "APPROVED", "reviewed_by": payload.analyst_id, "amount_minor": tx.amount_minor},
    )
    await ws_manager.emit_and_broadcast(
        db,
        event_type="LEDGER_COMMITTED",
        transaction_id=tx.id,
        payload={
            "transaction_id": tx.id,
            "sender_id": tx.sender_id,
            "recipient_id": tx.recipient_id,
            "amount_minor": tx.amount_minor,
            "sender_balance_after": sender_after,
            "recipient_balance_after": recipient_after,
            "status": "COMMITTED",
            "security_status": tx.security_status,
            "risk_score": tx.risk_score,
        },
    )
    db.commit()
    db.refresh(tx)
    return serialize_transaction(tx)
