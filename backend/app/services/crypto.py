import hashlib
import hmac
import secrets
import time
from dataclasses import dataclass
from sqlalchemy import update
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import SecurityChallenge


class CryptoValidationError(Exception):
    def __init__(self, status_code: int, code: str, message: str, incident_type: str):
        super().__init__(message)
        self.status_code = status_code
        self.code = code
        self.message = message
        self.incident_type = incident_type


@dataclass
class ChallengeBundle:
    nonce: str
    transaction_id: str
    server_timestamp_us: int
    salt_sequence: str
    expires_at_us: int


def now_microseconds() -> int:
    return time.time_ns() // 1000


def compute_frugal_mac(
    secret_key: str,
    raw_body_bytes: bytes,
    transaction_id: str,
    challenge_nonce: str,
    timestamp_us: int | str,
    salt_sequence: str,
) -> str:
    """
    Canonical HMAC-SHA512 input format:
        <raw_body_bytes> + "|" + <transaction_id> + "|" + <challenge_nonce> + "|" + <timestamp_us> + "|" + <salt_sequence>
    Encoded as UTF-8 for the metadata suffix and hashed with HMAC-SHA512.
    """
    canonical_suffix = f"|{transaction_id}|{challenge_nonce}|{timestamp_us}|{salt_sequence}".encode("utf-8")
    canonical_payload = raw_body_bytes + canonical_suffix
    digest = hmac.new(secret_key.encode("utf-8"), canonical_payload, hashlib.sha512).hexdigest()
    return digest


def issue_challenge(db: Session, transaction_id: str) -> ChallengeBundle:
    settings = get_settings()
    ts_us = now_microseconds()
    expires_us = ts_us + (settings.NONCE_TTL_SECONDS * 1_000_000)
    nonce = secrets.token_urlsafe(24)
    salt = secrets.token_hex(16)

    challenge = SecurityChallenge(
        nonce=nonce,
        transaction_id=transaction_id,
        server_timestamp_us=ts_us,
        salt_sequence=salt,
        expires_at_us=expires_us,
        consumed=False,
    )
    db.add(challenge)
    db.flush()
    return ChallengeBundle(
        nonce=nonce,
        transaction_id=transaction_id,
        server_timestamp_us=ts_us,
        salt_sequence=salt,
        expires_at_us=expires_us,
    )


def verify_and_consume_challenge(
    db: Session,
    *,
    raw_body_bytes: bytes,
    path_transaction_id: str,
    header_transaction_id: str | None,
    challenge_nonce: str | None,
    timestamp_header: str | None,
    salt_sequence: str | None,
    provided_mac: str | None,
) -> SecurityChallenge:
    settings = get_settings()

    if not all([header_transaction_id, challenge_nonce, timestamp_header, salt_sequence, provided_mac]):
        raise CryptoValidationError(
            status_code=401,
            code="MISSING_CRYPTO_HEADERS",
            message="Missing required cryptographic headers (X-Transaction-Id, X-Challenge-Nonce, X-Timestamp-Us, X-Salt-Sequence, X-Frugal-Mac).",
            incident_type="INVALID_SIGNATURE",
        )

    if header_transaction_id != path_transaction_id:
        raise CryptoValidationError(
            status_code=403,
            code="TRANSACTION_ID_MISMATCH",
            message="Header X-Transaction-Id does not match target transaction.",
            incident_type="INVALID_SIGNATURE",
        )

    try:
        timestamp_us = int(timestamp_header)
    except ValueError as exc:
        raise CryptoValidationError(
            status_code=400,
            code="INVALID_TIMESTAMP_FORMAT",
            message="X-Timestamp-Us must be an integer microsecond timestamp.",
            incident_type="INVALID_SIGNATURE",
        ) from exc

    challenge = db.get(SecurityChallenge, challenge_nonce)
    if challenge is None:
        raise CryptoValidationError(
            status_code=401,
            code="UNKNOWN_NONCE",
            message="Challenge nonce was not issued by this gateway.",
            incident_type="INVALID_SIGNATURE",
        )

    if challenge.transaction_id != path_transaction_id:
        raise CryptoValidationError(
            status_code=403,
            code="NONCE_OWNERSHIP_MISMATCH",
            message="Challenge nonce is not bound to this transaction.",
            incident_type="INVALID_SIGNATURE",
        )

    if challenge.salt_sequence != salt_sequence:
        raise CryptoValidationError(
            status_code=403,
            code="SALT_SEQUENCE_MISMATCH",
            message="Salt sequence does not match issued challenge.",
            incident_type="INVALID_SIGNATURE",
        )

    expected_mac = compute_frugal_mac(
        secret_key=settings.HMAC_SECRET_KEY,
        raw_body_bytes=raw_body_bytes,
        transaction_id=path_transaction_id,
        challenge_nonce=challenge_nonce,
        timestamp_us=timestamp_us,
        salt_sequence=salt_sequence,
    )
    if not hmac.compare_digest(expected_mac, provided_mac.strip().lower()):
        raise CryptoValidationError(
            status_code=401,
            code="INVALID_HMAC_SIGNATURE",
            message="X-Frugal-Mac HMAC-SHA512 signature verification failed.",
            incident_type="INVALID_SIGNATURE",
        )

    current_us = now_microseconds()
    if current_us > challenge.expires_at_us:
        raise CryptoValidationError(
            status_code=422,
            code="EXPIRED_NONCE",
            message="Challenge nonce has expired.",
            incident_type="EXPIRED_NONCE",
        )

    skew_limit_us = settings.TIMESTAMP_SKEW_SECONDS * 1_000_000
    if abs(current_us - timestamp_us) > skew_limit_us:
        raise CryptoValidationError(
            status_code=422,
            code="STALE_TIMESTAMP",
            message="Request timestamp exceeds allowed freshness window.",
            incident_type="EXPIRED_NONCE",
        )

    # Atomic single-use nonce consumption
    stmt = (
        update(SecurityChallenge)
        .where(
            SecurityChallenge.nonce == challenge_nonce,
            SecurityChallenge.transaction_id == path_transaction_id,
            SecurityChallenge.consumed == False,  # noqa: E712
        )
        .values(consumed=True, consumed_at_us=current_us)
    )
    result = db.execute(stmt)
    if result.rowcount != 1:
        raise CryptoValidationError(
            status_code=409,
            code="REPLAY_DETECTED",
            message="Duplicate replay attempt blocked: challenge nonce has already been consumed.",
            incident_type="DUPLICATE_REPLAY",
        )

    db.flush()
    return challenge
