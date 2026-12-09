import json
from app.config import get_settings
from app.services.crypto import compute_frugal_mac, now_microseconds


def _create_pending_tx(client, amount_minor=15000):
    res = client.post(
        "/api/transactions",
        json={
            "sender_id": "ACC-1001",
            "recipient_id": "ACC-1002",
            "amount_minor": amount_minor,
            "currency": "USD",
            "auto_process": False,
        },
    )
    assert res.status_code == 201
    return {
        "tx_id": res.headers["X-Transaction-Id"],
        "nonce": res.headers["X-Challenge-Nonce"],
        "server_ts": res.headers["X-Server-Timestamp"],
        "salt": res.headers["X-Salt-Sequence"],
    }


def test_hmac_put_and_replay_rejection(client):
    settings = get_settings()
    meta = _create_pending_tx(client, 20000)
    raw_body = json.dumps({"amount_minor": 20000, "action": "AUTHORIZE"}).encode("utf-8")
    ts_us = now_microseconds()
    mac = compute_frugal_mac(
        settings.HMAC_SECRET_KEY,
        raw_body,
        meta["tx_id"],
        meta["nonce"],
        ts_us,
        meta["salt"],
    )
    headers = {
        "Content-Type": "application/json",
        "X-Transaction-Id": meta["tx_id"],
        "X-Challenge-Nonce": meta["nonce"],
        "X-Timestamp-Us": str(ts_us),
        "X-Salt-Sequence": meta["salt"],
        "X-Frugal-Mac": mac,
    }

    first = client.put(f"/api/transactions/{meta['tx_id']}/authorize", content=raw_body, headers=headers)
    assert first.status_code == 200
    assert first.json()["status"] == "COMMITTED"

    # Exact replay with identical nonce, timestamp, signature
    replay = client.put(f"/api/transactions/{meta['tx_id']}/authorize", content=raw_body, headers=headers)
    assert replay.status_code == 409
    assert replay.json()["detail"]["code"] == "REPLAY_DETECTED"


def test_invalid_hmac_and_cannot_override_via_analyst_review(client):
    meta = _create_pending_tx(client, 15000)
    raw_body = b'{"action":"AUTHORIZE"}'
    headers = {
        "Content-Type": "application/json",
        "X-Transaction-Id": meta["tx_id"],
        "X-Challenge-Nonce": meta["nonce"],
        "X-Timestamp-Us": str(now_microseconds()),
        "X-Salt-Sequence": meta["salt"],
        "X-Frugal-Mac": "0" * 128,
    }
    res = client.put(f"/api/transactions/{meta['tx_id']}/authorize", content=raw_body, headers=headers)
    assert res.status_code == 401
    assert res.json()["detail"]["code"] == "INVALID_HMAC_SIGNATURE"

    # Analyst cannot override cryptographic rejection
    override = client.post(
        f"/api/transactions/{meta['tx_id']}/review",
        json={"decision": "APPROVE", "reason": "Try override", "analyst_id": "analyst-01"},
    )
    assert override.status_code == 403
