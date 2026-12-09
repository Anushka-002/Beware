import concurrent.futures
import json
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

Q2_DIR = Path(__file__).resolve().parent
ROOT_DIR = Q2_DIR.parent.parent
REPORTS_DIR = ROOT_DIR / "reports" / "q2"
REPORTS_DIR.mkdir(parents=True, exist_ok=True)

if str(Q2_DIR) not in sys.path:
    sys.path.insert(0, str(Q2_DIR))

from signing_client import FrugalCryptoClient, redact_headers  # noqa: E402

BASE_URL = "http://127.0.0.1:8000"


def run_q2_suite() -> dict:
    start_wall = datetime.now(timezone.utc).isoformat()
    start_perf = time.perf_counter()
    logs: list[str] = []

    def log(msg: str) -> None:
        line = f"[{datetime.now(timezone.utc).isoformat()}] {msg}"
        logs.append(line)
        print(line, flush=True)

    client = FrugalCryptoClient(base_url=BASE_URL)

    # Reset sandbox cleanly
    reset_resp = client.session.post(f"{BASE_URL}/api/lab/reset", json={"confirm": True}, timeout=10)
    reset_resp.raise_for_status()

    accounts_before = {
        a["id"]: a["balance_minor"]
        for a in client.session.get(f"{BASE_URL}/api/accounts", timeout=10).json()
    }
    log(f"Initial balances (minor USD): {accounts_before}")

    # 1. Dynamic POST -> PUT -> Replay within 150ms
    post_resp, extracted = client.create_pending_transaction(
        sender_id="ACC-1001", recipient_id="ACC-1002", amount_minor=25000
    )
    log(f"POST /api/transactions -> {post_resp.status_code} | tx_id={extracted['transaction_id']}")

    packet = client.build_signed_put(extracted, {"amount_minor": 25000, "action": "AUTHORIZE"})
    put_resp, put_completed_perf = client.send_signed_put(packet)
    assert put_resp.status_code == 200, f"Initial authorized PUT failed: {put_resp.status_code} {put_resp.text}"
    log(f"Initial PUT authorize -> {put_resp.status_code} | status={put_resp.json().get('status')}")

    # Immediately dispatch exact identical replay within 150ms (no regenerated nonce/timestamp/signature)
    replay_dispatch_perf = time.perf_counter()
    replay_interval_ms = round((replay_dispatch_perf - put_completed_perf) * 1000.0, 3)
    replay_resp, _ = client.send_signed_put(packet)
    log(f"Replay PUT dispatched after {replay_interval_ms}ms -> HTTP {replay_resp.status_code}")

    if replay_resp.status_code in (200, 201):
        alert = "HIGH-RISK DATA-MUTATION VULNERABILITY ALERT: Replay request succeeded instead of being rejected!"
        log(alert)
        raise AssertionError(alert)

    assert replay_resp.status_code in (409, 422), f"Expected 409/422 replay rejection, got {replay_resp.status_code}"
    assert replay_interval_ms <= 150.0, f"Replay interval {replay_interval_ms}ms exceeded 150ms window!"

    accounts_after_replay = {
        a["id"]: a["balance_minor"]
        for a in client.session.get(f"{BASE_URL}/api/accounts", timeout=10).json()
    }
    assert accounts_after_replay["ACC-1001"] == accounts_before["ACC-1001"] - 25000
    assert accounts_after_replay["ACC-1002"] == accounts_before["ACC-1002"] + 25000
    log("Verified original transfer applied exactly once; replay caused zero balance mutation.")

    # 2. Invalid signature test
    _, ext_bad_sig = client.create_pending_transaction(amount_minor=10000)
    pkt_bad_sig = client.build_signed_put(ext_bad_sig, {"amount_minor": 10000, "action": "AUTHORIZE"})
    pkt_bad_sig.headers["X-Frugal-Mac"] = "f" * 128
    bad_sig_resp, _ = client.send_signed_put(pkt_bad_sig)
    assert bad_sig_resp.status_code == 401
    log(f"Invalid HMAC signature rejected -> HTTP {bad_sig_resp.status_code}")

    # 3. Modified body after signing test
    _, ext_mod = client.create_pending_transaction(amount_minor=10000)
    pkt_mod = client.build_signed_put(ext_mod, {"amount_minor": 10000, "action": "AUTHORIZE"})
    pkt_mod.raw_body = b'{"amount_minor":999900,"action":"AUTHORIZE"}'
    mod_resp, _ = client.send_signed_put(pkt_mod)
    assert mod_resp.status_code == 401
    log(f"Modified payload after signing rejected -> HTTP {mod_resp.status_code}")

    # 4. Concurrent duplicate PUT race test
    _, ext_conc = client.create_pending_transaction(amount_minor=12000)
    pkt_conc = client.build_signed_put(ext_conc, {"amount_minor": 12000, "action": "AUTHORIZE"})

    def _fire_put():
        r = client.session.put(pkt_conc.url, data=pkt_conc.raw_body, headers=pkt_conc.headers, timeout=10)
        return r.status_code

    with concurrent.futures.ThreadPoolExecutor(max_workers=2) as pool:
        f1 = pool.submit(_fire_put)
        f2 = pool.submit(_fire_put)
        conc_codes = sorted([f1.result(), f2.result()])
    assert conc_codes == [200, 409], f"Concurrent race failed: got {conc_codes}"
    log(f"Concurrent duplicate PUT race handled atomically -> statuses={conc_codes}")

    accounts_final = {
        a["id"]: a["balance_minor"]
        for a in client.session.get(f"{BASE_URL}/api/accounts", timeout=10).json()
    }
    assert sum(accounts_final.values()) == sum(accounts_before.values()), "Total system funds conservation violated!"

    duration_ms = round((time.perf_counter() - start_perf) * 1000.0, 2)
    report = {
        "suite": "Q2_API_Security",
        "status": "PASS",
        "started_at": start_wall,
        "completed_at": datetime.now(timezone.utc).isoformat(),
        "duration_ms": duration_ms,
        "replay_test": {
            "transaction_id": extracted["transaction_id"],
            "replay_dispatch_delay_ms": replay_interval_ms,
            "within_150ms_window": replay_interval_ms <= 150.0,
            "initial_put_status": put_resp.status_code,
            "replay_put_status": replay_resp.status_code,
            "replay_response_body": replay_resp.json(),
            "redacted_put_headers": redact_headers(packet.headers),
        },
        "additional_security_checks": {
            "invalid_hmac_status": bad_sig_resp.status_code,
            "modified_body_status": mod_resp.status_code,
            "concurrent_duplicate_statuses": conc_codes,
        },
        "ledger_evidence": {
            "balances_before_minor": accounts_before,
            "balances_after_replay_minor": accounts_after_replay,
            "balances_final_minor": accounts_final,
            "funds_conserved": sum(accounts_final.values()) == sum(accounts_before.values()),
        },
    }

    (REPORTS_DIR / "q2_report.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    (REPORTS_DIR / "q2_execution.log").write_text("\n".join(logs) + "\n", encoding="utf-8")
    return report


def test_q2_replay_protection():
    report = run_q2_suite()
    assert report["status"] == "PASS"


if __name__ == "__main__":
    out = run_q2_suite()
    print(json.dumps(out, indent=2))
