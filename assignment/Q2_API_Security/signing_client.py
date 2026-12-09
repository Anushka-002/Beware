import hashlib
import hmac
import json
import os
import time
from dataclasses import dataclass
from typing import Any
import requests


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
    Canonical signing format (identical to backend app/services/crypto.py):
      raw_body_bytes + f"|{transaction_id}|{challenge_nonce}|{timestamp_us}|{salt_sequence}".encode("utf-8")
    """
    suffix = f"|{transaction_id}|{challenge_nonce}|{timestamp_us}|{salt_sequence}".encode("utf-8")
    return hmac.new(secret_key.encode("utf-8"), raw_body_bytes + suffix, hashlib.sha512).hexdigest()


def redact_headers(headers: dict[str, Any]) -> dict[str, Any]:
    redacted = {}
    for k, v in headers.items():
        if k.lower() in {"x-frugal-mac", "x-challenge-nonce", "x-salt-sequence", "authorization"}:
            s = str(v)
            redacted[k] = f"{s[:10]}...<REDACTED>({len(s)} chars)"
        else:
            redacted[k] = v
    return redacted


@dataclass
class SignedPutPacket:
    tx_id: str
    url: str
    raw_body: bytes
    headers: dict[str, str]
    nonce: str
    server_timestamp: str
    salt_sequence: str
    client_timestamp_us: int


class FrugalCryptoClient:
    def __init__(self, base_url: str = "http://127.0.0.1:8000", secret_key: str | None = None) -> None:
        self.base_url = base_url.rstrip("/")
        self.secret_key = secret_key or os.getenv(
            "HMAC_SECRET_KEY", "fraudwatch-local-sandbox-hmac-secret-change-me"
        )
        self.session = requests.Session()

    def create_pending_transaction(
        self,
        *,
        sender_id: str = "ACC-1001",
        recipient_id: str = "ACC-1002",
        amount_minor: int = 25000,
    ) -> tuple[requests.Response, dict[str, str]]:
        resp = self.session.post(
            f"{self.base_url}/api/transactions",
            json={
                "sender_id": sender_id,
                "recipient_id": recipient_id,
                "amount_minor": amount_minor,
                "currency": "USD",
                "category": "general_transfer",
                "auto_process": False,
            },
            timeout=10,
        )
        resp.raise_for_status()
        extracted = {
            "transaction_id": resp.headers["X-Transaction-Id"],
            "challenge_nonce": resp.headers["X-Challenge-Nonce"],
            "server_timestamp": resp.headers["X-Server-Timestamp"],
            "salt_sequence": resp.headers["X-Salt-Sequence"],
        }
        return resp, extracted

    def build_signed_put(self, extracted: dict[str, str], body_dict: dict[str, Any]) -> SignedPutPacket:
        tx_id = extracted["transaction_id"]
        nonce = extracted["challenge_nonce"]
        salt = extracted["salt_sequence"]
        ts_us = now_microseconds()
        raw_body = json.dumps(body_dict, separators=(",", ":")).encode("utf-8")
        mac = compute_frugal_mac(
            secret_key=self.secret_key,
            raw_body_bytes=raw_body,
            transaction_id=tx_id,
            challenge_nonce=nonce,
            timestamp_us=ts_us,
            salt_sequence=salt,
        )
        headers = {
            "Content-Type": "application/json",
            "X-Transaction-Id": tx_id,
            "X-Challenge-Nonce": nonce,
            "X-Timestamp-Us": str(ts_us),
            "X-Salt-Sequence": salt,
            "X-Frugal-Mac": mac,
        }
        return SignedPutPacket(
            tx_id=tx_id,
            url=f"{self.base_url}/api/transactions/{tx_id}/authorize",
            raw_body=raw_body,
            headers=headers,
            nonce=nonce,
            server_timestamp=extracted["server_timestamp"],
            salt_sequence=salt,
            client_timestamp_us=ts_us,
        )

    def send_signed_put(self, packet: SignedPutPacket) -> tuple[requests.Response, float]:
        resp = self.session.put(packet.url, data=packet.raw_body, headers=packet.headers, timeout=10)
        completed_perf = time.perf_counter()
        return resp, completed_perf
