import json
import uuid
from sqlalchemy.orm import Session

from app.models import (
    Account,
    AuditLog,
    LedgerEntry,
    SecurityChallenge,
    SecurityIncident,
    Transaction,
    TransactionEvent,
)

SEED_ACCOUNTS = [
    {
        "id": "ACC-1001",
        "owner_name": "Alice Vance",
        "account_type": "checking",
        "home_location": "US-NY",
        "trusted_device": "dev-alice-mac",
        "balance_minor": 2500000,  # $25,000.00
        "currency": "USD",
    },
    {
        "id": "ACC-1002",
        "owner_name": "Bob Mercer",
        "account_type": "checking",
        "home_location": "US-CA",
        "trusted_device": "dev-bob-win",
        "balance_minor": 1850000,  # $18,500.00
        "currency": "USD",
    },
    {
        "id": "ACC-1003",
        "owner_name": "Clara Chen",
        "account_type": "treasury",
        "home_location": "US-WA",
        "trusted_device": "dev-clara-linux",
        "balance_minor": 4200000,  # $42,000.00
        "currency": "USD",
    },
    {
        "id": "ACC-1004",
        "owner_name": "David Patel",
        "account_type": "checking",
        "home_location": "IN-HYD",
        "trusted_device": "dev-david-win",
        "balance_minor": 1200000,  # $12,000.00
        "currency": "USD",
    },
    {
        "id": "ACC-1005",
        "owner_name": "Elena Rostova",
        "account_type": "merchant",
        "home_location": "UK-LDN",
        "trusted_device": "dev-elena-mac",
        "balance_minor": 5000000,  # $50,000.00
        "currency": "USD",
    },
]

TOTAL_SEED_FUNDS_MINOR = sum(a["balance_minor"] for a in SEED_ACCOUNTS)  # 14,750,000 ($147,500.00)


def reset_and_seed(db: Session) -> None:
    """Clear all sandbox tables and seed reproducible initial accounts and baseline records."""
    db.query(LedgerEntry).delete()
    db.query(SecurityChallenge).delete()
    db.query(TransactionEvent).delete()
    db.query(SecurityIncident).delete()
    db.query(AuditLog).delete()
    db.query(Transaction).delete()
    db.query(Account).delete()
    db.flush()

    for acct_data in SEED_ACCOUNTS:
        db.add(Account(**acct_data))
    db.flush()

    # Seed 1 committed baseline transfer ($450.00 from ACC-1001 to ACC-1002)
    tx1_id = "TXN-SEED-0001"
    tx1 = Transaction(
        id=tx1_id,
        idempotency_key="seed-idem-0001",
        sender_id="ACC-1001",
        recipient_id="ACC-1002",
        amount_minor=45000,
        currency="USD",
        category="vendor_payout",
        device_id="dev-alice-mac",
        location="US-NY",
        note="Monthly cloud infrastructure invoice",
        status="COMMITTED",
        security_status="VERIFIED",
        risk_score=10,
        risk_level="LOW",
        risk_factors_json=json.dumps([]),
        customer_message="Transfer completed and committed to ledger.",
    )
    db.add(tx1)
    db.flush()
    # Reflect seed transfer in balances cleanly while conserving total funds
    alice = db.get(Account, "ACC-1001")
    bob = db.get(Account, "ACC-1002")
    alice.balance_minor -= 45000
    bob.balance_minor += 45000
    db.add(
        LedgerEntry(
            transaction_id=tx1_id,
            account_id="ACC-1001",
            entry_type="DEBIT",
            amount_minor=45000,
            balance_after_minor=alice.balance_minor,
        )
    )
    db.add(
        LedgerEntry(
            transaction_id=tx1_id,
            account_id="ACC-1002",
            entry_type="CREDIT",
            amount_minor=45000,
            balance_after_minor=bob.balance_minor,
        )
    )

    # Seed 1 under-review high-risk transfer ($18,000.00 from ACC-1003 to ACC-1005)
    tx2_id = "TXN-SEED-0002"
    tx2_factors = [
        {"rule": "HIGH_AMOUNT", "weight": 35, "description": "Amount >= $5,000.00 demonstration threshold"},
        {"rule": "VERY_HIGH_AMOUNT", "weight": 20, "description": "Amount >= $15,000.00 demonstration threshold"},
        {"rule": "NEW_DEVICE", "weight": 20, "description": "Unrecognized device 'dev-unknown-99'"},
        {"rule": "UNUSUAL_LOCATION", "weight": 20, "description": "Location 'SG-SIN' differs from home 'US-WA'"},
    ]
    tx2 = Transaction(
        id=tx2_id,
        idempotency_key="seed-idem-0002",
        sender_id="ACC-1003",
        recipient_id="ACC-1005",
        amount_minor=1800000,
        currency="USD",
        category="wire_international",
        device_id="dev-unknown-99",
        location="SG-SIN",
        note="Urgent cross-border treasury settlement",
        status="UNDER_REVIEW",
        security_status="VERIFIED",
        risk_score=95,
        risk_level="CRITICAL",
        risk_factors_json=json.dumps(tx2_factors),
        customer_message="Transaction is held for security analyst review. No funds have been debited yet.",
    )
    db.add(tx2)
    db.flush()
    db.add(
        SecurityIncident(
            id="INC-SEED-0001",
            transaction_id=tx2_id,
            incident_type="SUSPICIOUS_PATTERN",
            severity="HIGH",
            summary="High-value international transfer from unrecognized device and location flagged for review.",
            evidence_json=json.dumps({"risk_score": 95, "device_id": "dev-unknown-99", "location": "SG-SIN"}),
        )
    )

    db.add(
        TransactionEvent(
            id=f"EVT-{uuid.uuid4().hex[:10]}",
            sequence_num=1,
            transaction_id=tx1_id,
            event_type="LEDGER_COMMITTED",
            payload_json=json.dumps({
                "transaction_id": tx1_id,
                "sender_id": "ACC-1001",
                "recipient_id": "ACC-1002",
                "amount_minor": 45000,
                "status": "COMMITTED",
                "security_status": "VERIFIED",
                "risk_score": 10,
            }),
        )
    )
    db.add(
        TransactionEvent(
            id=f"EVT-{uuid.uuid4().hex[:10]}",
            sequence_num=2,
            transaction_id=tx2_id,
            event_type="TRANSACTION_FLAGGED",
            payload_json=json.dumps({
                "transaction_id": tx2_id,
                "sender_id": "ACC-1003",
                "recipient_id": "ACC-1005",
                "amount_minor": 1800000,
                "status": "UNDER_REVIEW",
                "security_status": "VERIFIED",
                "risk_score": 95,
            }),
        )
    )
    db.add(
        AuditLog(
            id=f"AUD-{uuid.uuid4().hex[:10]}",
            actor="system-seed",
            action="SANDBOX_INITIALIZED",
            transaction_id=None,
            details_json=json.dumps({"accounts": len(SEED_ACCOUNTS), "total_funds_minor": TOTAL_SEED_FUNDS_MINOR}),
        )
    )
    db.commit()


def ensure_seeded(db: Session) -> None:
    if db.query(Account).count() == 0:
        reset_and_seed(db)
