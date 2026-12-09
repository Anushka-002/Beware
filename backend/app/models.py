from datetime import datetime, timezone
from sqlalchemy import (
    Boolean,
    CheckConstraint,
    Column,
    DateTime,
    ForeignKey,
    Integer,
    String,
    Text,
    UniqueConstraint,
)
from sqlalchemy.orm import relationship

from app.database import Base


def utcnow() -> datetime:
    return datetime.now(timezone.utc)


class Account(Base):
    __tablename__ = "accounts"
    __table_args__ = (CheckConstraint("balance_minor >= 0", name="ck_account_non_negative_balance"),)

    id = Column(String(32), primary_key=True)
    owner_name = Column(String(120), nullable=False)
    account_type = Column(String(40), nullable=False, default="checking")
    home_location = Column(String(80), nullable=False, default="US-NY")
    trusted_device = Column(String(80), nullable=False, default="dev-primary-01")
    balance_minor = Column(Integer, nullable=False)
    currency = Column(String(8), nullable=False, default="USD")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class Transaction(Base):
    __tablename__ = "transactions"
    __table_args__ = (CheckConstraint("amount_minor > 0", name="ck_tx_positive_amount"),)

    id = Column(String(64), primary_key=True)
    idempotency_key = Column(String(128), unique=True, nullable=True)
    sender_id = Column(String(32), ForeignKey("accounts.id"), nullable=False)
    recipient_id = Column(String(32), ForeignKey("accounts.id"), nullable=False)
    amount_minor = Column(Integer, nullable=False)
    currency = Column(String(8), nullable=False, default="USD")
    category = Column(String(64), nullable=False, default="general_transfer")
    device_id = Column(String(80), nullable=False, default="dev-primary-01")
    location = Column(String(80), nullable=False, default="US-NY")
    note = Column(String(240), nullable=True)

    status = Column(String(32), nullable=False, default="CREATED")
    security_status = Column(String(32), nullable=False, default="PENDING")
    risk_score = Column(Integer, nullable=False, default=0)
    risk_level = Column(String(24), nullable=False, default="LOW")
    risk_factors_json = Column(Text, nullable=False, default="[]")

    failure_stage = Column(String(48), nullable=True)
    failure_reason = Column(String(256), nullable=True)
    customer_message = Column(String(320), nullable=True)
    review_reason = Column(String(256), nullable=True)
    reviewed_by = Column(String(80), nullable=True)

    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
    updated_at = Column(DateTime(timezone=True), default=utcnow, onupdate=utcnow, nullable=False)

    sender = relationship("Account", foreign_keys=[sender_id])
    recipient = relationship("Account", foreign_keys=[recipient_id])


class LedgerEntry(Base):
    __tablename__ = "ledger_entries"
    __table_args__ = (
        UniqueConstraint("transaction_id", "account_id", "entry_type", name="uq_ledger_tx_acct_type"),
        CheckConstraint("amount_minor > 0", name="ck_ledger_positive_amount"),
    )

    id = Column(Integer, primary_key=True, autoincrement=True)
    transaction_id = Column(String(64), ForeignKey("transactions.id"), nullable=False)
    account_id = Column(String(32), ForeignKey("accounts.id"), nullable=False)
    entry_type = Column(String(16), nullable=False)  # DEBIT or CREDIT
    amount_minor = Column(Integer, nullable=False)
    balance_after_minor = Column(Integer, nullable=False)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class SecurityChallenge(Base):
    __tablename__ = "security_challenges"

    nonce = Column(String(128), primary_key=True)
    transaction_id = Column(String(64), ForeignKey("transactions.id"), nullable=False)
    server_timestamp_us = Column(Integer, nullable=False)
    salt_sequence = Column(String(128), nullable=False)
    expires_at_us = Column(Integer, nullable=False)
    consumed = Column(Boolean, nullable=False, default=False)
    consumed_at_us = Column(Integer, nullable=True)
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class TransactionEvent(Base):
    __tablename__ = "transaction_events"

    id = Column(String(64), primary_key=True)
    sequence_num = Column(Integer, nullable=False, unique=True)
    transaction_id = Column(String(64), nullable=True)
    event_type = Column(String(64), nullable=False)
    payload_json = Column(Text, nullable=False, default="{}")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class SecurityIncident(Base):
    __tablename__ = "security_incidents"

    id = Column(String(64), primary_key=True)
    transaction_id = Column(String(64), nullable=True)
    incident_type = Column(String(64), nullable=False)
    severity = Column(String(24), nullable=False)
    summary = Column(String(320), nullable=False)
    evidence_json = Column(Text, nullable=False, default="{}")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)


class AuditLog(Base):
    __tablename__ = "audit_logs"

    id = Column(String(64), primary_key=True)
    actor = Column(String(80), nullable=False)
    action = Column(String(80), nullable=False)
    transaction_id = Column(String(64), nullable=True)
    details_json = Column(Text, nullable=False, default="{}")
    created_at = Column(DateTime(timezone=True), default=utcnow, nullable=False)
