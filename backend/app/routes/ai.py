import json
from fastapi import APIRouter, Depends, HTTPException
from sqlalchemy import desc, select
from sqlalchemy.orm import Session

from app.database import get_db
from app.models import SecurityIncident, Transaction
from app.schemas import AIExplainRequest, AIExplanationOut
from app.services.huggingface_service import hf_service
from app.services.transactions import serialize_transaction

router = APIRouter(prefix="/api/ai", tags=["ai"])


@router.get("/status")
def ai_status():
    return hf_service.get_status()


@router.post("/test-connection")
def ai_test_connection():
    return hf_service.test_connection()


@router.post("/explain", response_model=AIExplanationOut)
def ai_explain(payload: AIExplainRequest, db: Session = Depends(get_db)):
    evidence: dict = {}

    if payload.transaction_id:
        tx = db.get(Transaction, payload.transaction_id)
        if tx is None:
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Transaction not found."})
        tx_data = serialize_transaction(tx)
        # Redact challenge tokens / salts before sending to external AI
        tx_data.pop("challenge_nonce", None)
        tx_data.pop("salt_sequence", None)
        evidence["transaction"] = tx_data
        incidents = db.execute(
            select(SecurityIncident)
            .where(SecurityIncident.transaction_id == tx.id)
            .order_by(desc(SecurityIncident.created_at))
        ).scalars().all()
        evidence["incidents"] = [
            {
                "id": inc.id,
                "incident_type": inc.incident_type,
                "severity": inc.severity,
                "summary": inc.summary,
                "evidence": json.loads(inc.evidence_json or "{}"),
            }
            for inc in incidents
        ]

    if payload.incident_id:
        inc = db.get(SecurityIncident, payload.incident_id)
        if inc is None:
            raise HTTPException(status_code=404, detail={"code": "NOT_FOUND", "message": "Incident not found."})
        evidence.setdefault("incidents", []).append(
            {
                "id": inc.id,
                "transaction_id": inc.transaction_id,
                "incident_type": inc.incident_type,
                "severity": inc.severity,
                "summary": inc.summary,
                "evidence": json.loads(inc.evidence_json or "{}"),
            }
        )

    if payload.context_note:
        evidence["analyst_note"] = payload.context_note

    if not evidence:
        raise HTTPException(
            status_code=400,
            detail={"code": "EMPTY_EVIDENCE", "message": "Supply transaction_id, incident_id, or context_note."},
        )

    return hf_service.explain(evidence)
