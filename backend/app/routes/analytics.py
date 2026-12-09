import json
from fastapi import APIRouter, Depends
from sqlalchemy import desc, func, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import AuditLog, SecurityIncident, Transaction, TransactionEvent
from app.seed import TOTAL_SEED_FUNDS_MINOR
from app.services.ledger import get_total_system_funds_minor

router = APIRouter(prefix="/api", tags=["analytics"])


@router.get("/analytics/summary")
def analytics_summary(db: Session = Depends(get_db)):
    total_tx = db.execute(select(func.count(Transaction.id))).scalar_one()
    approved_tx = db.execute(
        select(func.count(Transaction.id)).where(Transaction.status.in_(["COMMITTED", "APPROVED"]))
    ).scalar_one()
    review_tx = db.execute(
        select(func.count(Transaction.id)).where(Transaction.status == "UNDER_REVIEW")
    ).scalar_one()
    rejected_tx = db.execute(
        select(func.count(Transaction.id)).where(Transaction.status.in_(["REJECTED", "FAILED"]))
    ).scalar_one()
    blocked_replays = db.execute(
        select(func.count(SecurityIncident.id)).where(SecurityIncident.incident_type == "DUPLICATE_REPLAY")
    ).scalar_one()
    total_incidents = db.execute(select(func.count(SecurityIncident.id))).scalar_one()
    volume_minor = db.execute(
        select(func.coalesce(func.sum(Transaction.amount_minor), 0)).where(Transaction.status == "COMMITTED")
    ).scalar_one()
    total_funds_minor = get_total_system_funds_minor(db)

    return {
        "total_transactions": int(total_tx),
        "approved_transactions": int(approved_tx),
        "under_review_transactions": int(review_tx),
        "rejected_transactions": int(rejected_tx),
        "blocked_replay_attempts": int(blocked_replays),
        "security_incidents": int(total_incidents),
        "committed_volume_minor": int(volume_minor),
        "total_system_funds_minor": int(total_funds_minor),
        "funds_conserved": int(total_funds_minor) == TOTAL_SEED_FUNDS_MINOR,
    }


@router.get("/incidents")
def list_incidents(limit: int = 100, db: Session = Depends(get_db)):
    rows = db.execute(
        select(SecurityIncident).order_by(desc(SecurityIncident.created_at)).limit(min(limit, 300))
    ).scalars().all()
    return [
        {
            "id": r.id,
            "transaction_id": r.transaction_id,
            "incident_type": r.incident_type,
            "severity": r.severity,
            "summary": r.summary,
            "evidence": json.loads(r.evidence_json or "{}"),
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.get("/audit-logs")
def list_audit_logs(limit: int = 150, db: Session = Depends(get_db)):
    rows = db.execute(
        select(AuditLog).order_by(desc(AuditLog.created_at)).limit(min(limit, 400))
    ).scalars().all()
    return [
        {
            "id": r.id,
            "actor": r.actor,
            "action": r.action,
            "transaction_id": r.transaction_id,
            "details": json.loads(r.details_json or "{}"),
            "created_at": r.created_at,
        }
        for r in rows
    ]


@router.get("/events")
def list_events(since_seq: int = 0, limit: int = 100, db: Session = Depends(get_db)):
    rows = db.execute(
        select(TransactionEvent)
        .where(TransactionEvent.sequence_num > since_seq)
        .order_by(TransactionEvent.sequence_num)
        .limit(min(limit, 300))
    ).scalars().all()
    return [
        {
            "event_id": r.id,
            "sequence_num": r.sequence_num,
            "transaction_id": r.transaction_id,
            "event_type": r.event_type,
            "payload": json.loads(r.payload_json or "{}"),
            "timestamp": r.created_at.isoformat(),
        }
        for r in rows
    ]
