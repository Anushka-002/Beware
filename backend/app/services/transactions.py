import json
import uuid
from typing import Any
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.models import Account, AuditLog, SecurityChallenge, SecurityIncident, Transaction
from app.services.crypto import issue_challenge
from app.services.ledger import LedgerError, commit_transfer
from app.services.risk_engine import evaluate_transaction_risk
from app.services.websocket_manager import ws_manager


def serialize_transaction(tx: Transaction, challenge: SecurityChallenge | None = None) -> dict[str, Any]:
    return {
        "id": tx.id,
        "idempotency_key": tx.idempotency_key,
        "sender_id": tx.sender_id,
        "recipient_id": tx.recipient_id,
        "amount_minor": tx.amount_minor,
        "currency": tx.currency,
        "category": tx.category,
        "device_id": tx.device_id,
        "location": tx.location,
        "note": tx.note,
        "status": tx.status,
        "security_status": tx.security_status,
        "risk_score": tx.risk_score,
        "risk_level": tx.risk_level,
        "risk_factors": json.loads(tx.risk_factors_json or "[]"),
        "failure_stage": tx.failure_stage,
        "failure_reason": tx.failure_reason,
        "customer_message": tx.customer_message,
        "review_reason": tx.review_reason,
        "reviewed_by": tx.reviewed_by,
        "created_at": tx.created_at,
        "updated_at": tx.updated_at,
        "challenge_nonce": challenge.nonce if challenge else None,
        "server_timestamp_us": challenge.server_timestamp_us if challenge else None,
        "salt_sequence": challenge.salt_sequence if challenge else None,
    }


def record_incident(
    db: Session,
    *,
    transaction_id: str | None,
    incident_type: str,
    severity: str,
    summary: str,
    evidence: dict[str, Any],
) -> SecurityIncident:
    inc = SecurityIncident(
        id=f"INC-{uuid.uuid4().hex[:10]}",
        transaction_id=transaction_id,
        incident_type=incident_type,
        severity=severity,
        summary=summary[:320],
        evidence_json=json.dumps(evidence, default=str),
    )
    db.add(inc)
    db.flush()
    return inc


def record_audit(
    db: Session,
    *,
    actor: str,
    action: str,
    transaction_id: str | None,
    details: dict[str, Any],
) -> AuditLog:
    log = AuditLog(
        id=f"AUD-{uuid.uuid4().hex[:10]}",
        actor=actor,
        action=action,
        transaction_id=transaction_id,
        details_json=json.dumps(details, default=str),
    )
    db.add(log)
    db.flush()
    return log


async def create_transaction_pipeline(
    db: Session,
    *,
    sender_id: str,
    recipient_id: str,
    amount_minor: int,
    currency: str,
    category: str,
    device_id: str | None,
    location: str | None,
    note: str | None,
    idempotency_key: str | None,
    auto_process: bool,
) -> tuple[Transaction, SecurityChallenge, bool]:
    """
    Returns (transaction, challenge, is_idempotent_replay).
    If idempotency_key already exists, returns existing tx without double-debiting.
    """
    if idempotency_key:
        existing = db.execute(
            select(Transaction).where(Transaction.idempotency_key == idempotency_key)
        ).scalar_one_or_none()
        if existing is not None:
            latest_challenge = db.execute(
                select(SecurityChallenge)
                .where(SecurityChallenge.transaction_id == existing.id)
                .order_by(desc(SecurityChallenge.created_at))
            ).scalar_one_or_none()
            return existing, latest_challenge, True

    sender = db.get(Account, sender_id)
    recipient = db.get(Account, recipient_id)
    if sender is None or recipient is None:
        raise LedgerError("INVALID_ACCOUNT", "Sender or recipient account was not found.", 404)
    if sender_id == recipient_id:
        raise LedgerError("SAME_ACCOUNT", "Sender and recipient cannot be the same account.", 422)

    tx_id = f"TXN-{uuid.uuid4().hex[:10].upper()}"
    resolved_device = device_id or sender.trusted_device
    resolved_location = location or sender.home_location

    tx = Transaction(
        id=tx_id,
        idempotency_key=idempotency_key,
        sender_id=sender_id,
        recipient_id=recipient_id,
        amount_minor=amount_minor,
        currency=currency,
        category=category,
        device_id=resolved_device,
        location=resolved_location,
        note=note,
        status="CREATED",
        security_status="PENDING",
    )
    db.add(tx)
    db.flush()

    bundle = issue_challenge(db, tx_id)
    challenge = db.get(SecurityChallenge, bundle.nonce)
    record_audit(
        db,
        actor=sender_id,
        action="TRANSACTION_CREATED",
        transaction_id=tx_id,
        details={"amount_minor": amount_minor, "recipient_id": recipient_id, "auto_process": auto_process},
    )
    await ws_manager.emit_and_broadcast(
        db,
        event_type="TRANSACTION_CREATED",
        transaction_id=tx_id,
        payload={
            "transaction_id": tx_id,
            "sender_id": sender_id,
            "recipient_id": recipient_id,
            "amount_minor": amount_minor,
            "status": tx.status,
            "security_status": tx.security_status,
            "risk_score": 0,
        },
    )

    if auto_process:
        await process_authorized_transaction(db, tx, verified_security=True)

    return tx, challenge, False


async def process_authorized_transaction(
    db: Session,
    tx: Transaction,
    *,
    verified_security: bool = True,
) -> Transaction:
    sender = db.get(Account, tx.sender_id)
    tx.status = "VALIDATING"
    await ws_manager.emit_and_broadcast(
        db,
        event_type="VALIDATION_STARTED",
        transaction_id=tx.id,
        payload={"transaction_id": tx.id, "status": "VALIDATING", "amount_minor": tx.amount_minor},
    )

    if sender is None or sender.balance_minor < tx.amount_minor:
        tx.status = "REJECTED"
        tx.security_status = "VERIFIED" if verified_security else tx.security_status
        tx.failure_stage = "VALIDATION"
        tx.failure_reason = "Insufficient funds in sender account."
        tx.customer_message = (
            f"Your transfer of ${tx.amount_minor / 100:,.2f} could not be completed because your available balance is insufficient. Reference: {tx.id}."
        )
        record_audit(
            db,
            actor="validation-engine",
            action="TRANSACTION_REJECTED_INSUFFICIENT_FUNDS",
            transaction_id=tx.id,
            details={"amount_minor": tx.amount_minor, "available_minor": sender.balance_minor if sender else 0},
        )
        await ws_manager.emit_and_broadcast(
            db,
            event_type="TRANSACTION_REJECTED",
            transaction_id=tx.id,
            payload={
                "transaction_id": tx.id,
                "status": "REJECTED",
                "failure_stage": "VALIDATION",
                "amount_minor": tx.amount_minor,
            },
        )
        return tx

    tx.security_status = "VERIFIED" if verified_security else tx.security_status
    await ws_manager.emit_and_broadcast(
        db,
        event_type="VALIDATION_PASSED",
        transaction_id=tx.id,
        payload={"transaction_id": tx.id, "status": "PROCESSING", "security_status": tx.security_status, "amount_minor": tx.amount_minor},
    )

    assessment = evaluate_transaction_risk(
        db,
        sender=sender,
        amount_minor=tx.amount_minor,
        category=tx.category,
        device_id=tx.device_id,
        location=tx.location,
    )
    tx.risk_score = assessment.score
    tx.risk_level = assessment.level
    tx.risk_factors_json = json.dumps(assessment.factors)

    if assessment.recommended_action == "MANUAL_REVIEW":
        tx.status = "UNDER_REVIEW"
        tx.customer_message = (
            f"Your transfer is temporarily under security review (Risk Score {tx.risk_score}/100). "
            f"No funds have been debited yet. Reference: {tx.id}."
        )
        record_incident(
            db,
            transaction_id=tx.id,
            incident_type="SUSPICIOUS_PATTERN",
            severity="HIGH" if assessment.score >= 80 else "MEDIUM",
            summary=f"Transaction {tx.id} flagged for manual review (score {assessment.score}).",
            evidence={"risk_score": assessment.score, "factors": assessment.factors},
        )
        record_audit(
            db,
            actor="risk-engine",
            action="TRANSACTION_FLAGGED_FOR_REVIEW",
            transaction_id=tx.id,
            details={"risk_score": assessment.score, "risk_level": assessment.level},
        )
        await ws_manager.emit_and_broadcast(
            db,
            event_type="TRANSACTION_FLAGGED",
            transaction_id=tx.id,
            payload={
                "transaction_id": tx.id,
                "status": "UNDER_REVIEW",
                "security_status": tx.security_status,
                "risk_score": tx.risk_score,
                "amount_minor": tx.amount_minor,
            },
        )
        return tx

    try:
        sender_after, recipient_after = commit_transfer(db, tx)
    except LedgerError as exc:
        tx.status = "REJECTED"
        tx.failure_stage = "LEDGER_COMMIT"
        tx.failure_reason = exc.message
        tx.customer_message = (
            f"This transaction could not be finalized due to a balance state conflict. Your funds were not charged. Reference: {tx.id}."
        )
        record_incident(
            db,
            transaction_id=tx.id,
            incident_type="CONCURRENT_CONFLICT",
            severity="HIGH",
            summary=f"Atomic ledger commit failed for {tx.id}: {exc.code}",
            evidence={"code": exc.code, "message": exc.message},
        )
        await ws_manager.emit_and_broadcast(
            db,
            event_type="TRANSACTION_REJECTED",
            transaction_id=tx.id,
            payload={
                "transaction_id": tx.id,
                "status": "REJECTED",
                "failure_stage": "LEDGER_COMMIT",
                "amount_minor": tx.amount_minor,
            },
        )
        return tx

    tx.status = "COMMITTED"
    tx.customer_message = f"Transfer of ${tx.amount_minor / 100:,.2f} completed and committed to the ledger. Reference: {tx.id}."
    record_audit(
        db,
        actor="ledger-engine",
        action="LEDGER_COMMITTED",
        transaction_id=tx.id,
        details={"sender_balance_after": sender_after, "recipient_balance_after": recipient_after},
    )
    await ws_manager.emit_and_broadcast(
        db,
        event_type="TRANSACTION_APPROVED",
        transaction_id=tx.id,
        payload={
            "transaction_id": tx.id,
            "status": "APPROVED",
            "risk_score": tx.risk_score,
            "amount_minor": tx.amount_minor,
        },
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
    return tx
