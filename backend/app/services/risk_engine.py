from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.models import Account, Transaction


@dataclass
class RiskAssessment:
    score: int
    level: str
    factors: list[dict]
    recommended_action: str
    disclaimer: str = "Demonstration heuristic scoring only; not a production fraud ML model."


def evaluate_transaction_risk(
    db: Session,
    *,
    sender: Account,
    amount_minor: int,
    category: str,
    device_id: str,
    location: str,
) -> RiskAssessment:
    factors: list[dict] = []
    score = 0

    if amount_minor >= 500_000:  # >= $5,000.00
        factors.append({
            "rule": "HIGH_AMOUNT",
            "weight": 35,
            "description": f"Transfer amount (${amount_minor / 100:,.2f}) meets or exceeds $5,000.00 threshold.",
        })
        score += 35

    if amount_minor >= 1_500_000:  # >= $15,000.00
        factors.append({
            "rule": "VERY_HIGH_AMOUNT",
            "weight": 20,
            "description": f"Transfer amount (${amount_minor / 100:,.2f}) meets or exceeds $15,000.00 threshold.",
        })
        score += 20

    if device_id and device_id != sender.trusted_device:
        factors.append({
            "rule": "NEW_DEVICE",
            "weight": 20,
            "description": f"Device '{device_id}' differs from registered device '{sender.trusted_device}'.",
        })
        score += 20

    if location and location != sender.home_location:
        factors.append({
            "rule": "UNUSUAL_LOCATION",
            "weight": 20,
            "description": f"Originating location '{location}' differs from home region '{sender.home_location}'.",
        })
        score += 20

    if category in {"wire_international", "crypto_exchange"}:
        factors.append({
            "rule": "HIGH_RISK_CATEGORY",
            "weight": 15,
            "description": f"Category '{category}' carries elevated demonstration risk weight.",
        })
        score += 15

    window_start = datetime.now(timezone.utc) - timedelta(seconds=60)
    recent_count = db.execute(
        select(func.count(Transaction.id)).where(
            Transaction.sender_id == sender.id,
            Transaction.created_at >= window_start,
        )
    ).scalar_one()
    if recent_count >= 2:
        factors.append({
            "rule": "RAPID_VELOCITY",
            "weight": 20,
            "description": f"{recent_count} prior transactions from {sender.id} within the last 60 seconds.",
        })
        score += 20

    failed_count = db.execute(
        select(func.count(Transaction.id)).where(
            Transaction.sender_id == sender.id,
            Transaction.status.in_(["REJECTED", "FAILED"]),
        )
    ).scalar_one()
    if failed_count >= 1:
        factors.append({
            "rule": "PRIOR_REJECTED_ATTEMPTS",
            "weight": 15,
            "description": f"{failed_count} prior rejected/failed transaction(s) observed on sender account.",
        })
        score += 15

    score = min(100, score)

    if score >= 80:
        level = "CRITICAL"
        recommended = "MANUAL_REVIEW"
    elif score >= 60:
        level = "HIGH"
        recommended = "MANUAL_REVIEW"
    elif score >= 30:
        level = "MEDIUM"
        recommended = "ALLOW_WITH_MONITORING"
    else:
        level = "LOW"
        recommended = "AUTO_APPROVE"

    return RiskAssessment(
        score=score,
        level=level,
        factors=factors,
        recommended_action=recommended,
    )
