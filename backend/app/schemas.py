from datetime import datetime
from typing import Any, Literal, Optional
from pydantic import BaseModel, Field, field_validator


def _reject_non_strict_int(value: Any) -> int:
    if isinstance(value, bool):
        raise ValueError("Boolean is not a valid minor currency integer.")
    if isinstance(value, float):
        raise ValueError("Floating-point values are rejected; supply exact integer minor currency units.")
    if isinstance(value, str):
        stripped = value.strip()
        if any(c in stripped.lower() for c in (".", "e", "+")):
            raise ValueError("Fractional or scientific-notation monetary values are rejected.")
        if not stripped.lstrip("-").isdigit():
            raise ValueError("Invalid integer minor currency unit string.")
        value = int(stripped)
    if not isinstance(value, int):
        raise ValueError("amount_minor must be an integer.")
    if value <= 0:
        raise ValueError("amount_minor must be strictly positive.")
    return value


class AccountOut(BaseModel):
    id: str
    owner_name: str
    account_type: str
    home_location: str
    trusted_device: str
    balance_minor: int
    currency: str

    model_config = {"from_attributes": True}


class TransactionCreate(BaseModel):
    sender_id: str = Field(..., min_length=1, max_length=32)
    recipient_id: str = Field(..., min_length=1, max_length=32)
    amount_minor: Any
    currency: str = Field(default="USD", min_length=3, max_length=8)
    category: str = Field(default="general_transfer", min_length=1, max_length=64)
    device_id: Optional[str] = Field(default=None, max_length=80)
    location: Optional[str] = Field(default=None, max_length=80)
    note: Optional[str] = Field(default=None, max_length=240)
    idempotency_key: Optional[str] = Field(default=None, max_length=128)
    auto_process: bool = Field(default=True)

    @field_validator("amount_minor")
    @classmethod
    def validate_amount_minor(cls, v: Any) -> int:
        return _reject_non_strict_int(v)

    @field_validator("currency")
    @classmethod
    def validate_currency(cls, v: str) -> str:
        code = v.strip().upper()
        if code != "USD":
            raise ValueError("Only USD synthetic currency is supported in this sandbox.")
        return code


class TransactionAuthorizeBody(BaseModel):
    amount_minor: Optional[Any] = None
    category: Optional[str] = Field(default=None, max_length=64)
    note: Optional[str] = Field(default=None, max_length=240)
    action: str = Field(default="AUTHORIZE", max_length=32)

    @field_validator("amount_minor")
    @classmethod
    def validate_optional_amount(cls, v: Any) -> Optional[int]:
        if v is None:
            return None
        return _reject_non_strict_int(v)


class ReviewRequest(BaseModel):
    decision: Literal["APPROVE", "REJECT"]
    reason: str = Field(..., min_length=3, max_length=256)
    analyst_id: str = Field(default="analyst-01", max_length=80)


class RiskFactorOut(BaseModel):
    rule: str
    weight: int
    description: str


class TransactionOut(BaseModel):
    id: str
    idempotency_key: Optional[str]
    sender_id: str
    recipient_id: str
    amount_minor: int
    currency: str
    category: str
    device_id: str
    location: str
    note: Optional[str]
    status: str
    security_status: str
    risk_score: int
    risk_level: str
    risk_factors: list[RiskFactorOut]
    failure_stage: Optional[str]
    failure_reason: Optional[str]
    customer_message: Optional[str]
    review_reason: Optional[str]
    reviewed_by: Optional[str]
    created_at: datetime
    updated_at: datetime
    challenge_nonce: Optional[str] = None
    server_timestamp_us: Optional[int] = None
    salt_sequence: Optional[str] = None


class IncidentOut(BaseModel):
    id: str
    transaction_id: Optional[str]
    incident_type: str
    severity: str
    summary: str
    evidence: dict[str, Any]
    created_at: datetime


class AuditLogOut(BaseModel):
    id: str
    actor: str
    action: str
    transaction_id: Optional[str]
    details: dict[str, Any]
    created_at: datetime


class TransactionEventOut(BaseModel):
    id: str
    sequence_num: int
    transaction_id: Optional[str]
    event_type: str
    payload: dict[str, Any]
    created_at: datetime


class AIExplainRequest(BaseModel):
    transaction_id: Optional[str] = None
    incident_id: Optional[str] = None
    context_note: Optional[str] = Field(default=None, max_length=400)


class AIExplanationOut(BaseModel):
    mode: str
    connection_state: str
    model_id: str
    summary: str
    observed_evidence: list[str]
    possible_cause: str
    risk_implications: str
    recommended_investigation_steps: list[str]
    uncertainty: str
    cached: bool = False


class LabScenarioRequest(BaseModel):
    scenario: Literal[
        "normal",
        "ws_jitter",
        "stale_frame",
        "corrupted_state",
        "duplicate_replay",
        "invalid_hmac",
        "concurrent_conflict",
    ]
    sender_id: str = "ACC-1001"
    recipient_id: str = "ACC-1002"
    amount_minor: int = 25000


class LabResetRequest(BaseModel):
    confirm: bool = False
