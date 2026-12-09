from app.seed import TOTAL_SEED_FUNDS_MINOR


def test_health_and_accounts(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"

    accts = client.get("/api/accounts").json()
    assert len(accts) == 5
    total = sum(a["balance_minor"] for a in accts)
    assert total == TOTAL_SEED_FUNDS_MINOR


def test_atomic_transfer_and_fund_conservation(client):
    accts_before = {a["id"]: a["balance_minor"] for a in client.get("/api/accounts").json()}

    res = client.post(
        "/api/transactions",
        json={
            "sender_id": "ACC-1001",
            "recipient_id": "ACC-1002",
            "amount_minor": 25000,
            "currency": "USD",
            "category": "general_transfer",
            "idempotency_key": "test-idem-001",
            "auto_process": True,
        },
    )
    assert res.status_code == 201
    data = res.json()
    assert data["status"] == "COMMITTED"
    assert data["security_status"] == "VERIFIED"

    accts_after = {a["id"]: a["balance_minor"] for a in client.get("/api/accounts").json()}
    assert accts_after["ACC-1001"] == accts_before["ACC-1001"] - 25000
    assert accts_after["ACC-1002"] == accts_before["ACC-1002"] + 25000
    assert sum(accts_after.values()) == TOTAL_SEED_FUNDS_MINOR

    # Duplicate idempotency_key returns 409 without double debit
    dup = client.post(
        "/api/transactions",
        json={
            "sender_id": "ACC-1001",
            "recipient_id": "ACC-1002",
            "amount_minor": 25000,
            "currency": "USD",
            "category": "general_transfer",
            "idempotency_key": "test-idem-001",
            "auto_process": True,
        },
    )
    assert dup.status_code == 409
    accts_final = {a["id"]: a["balance_minor"] for a in client.get("/api/accounts").json()}
    assert accts_final == accts_after


def test_reject_corrupted_monetary_inputs(client):
    for bad_amount in [12.34, "1e+7", "100.50", -500, 0, True]:
        res = client.post(
            "/api/transactions",
            json={
                "sender_id": "ACC-1001",
                "recipient_id": "ACC-1002",
                "amount_minor": bad_amount,
                "currency": "USD",
            },
        )
        assert res.status_code == 422


def test_insufficient_funds_does_not_mutate_balances(client):
    accts_before = {a["id"]: a["balance_minor"] for a in client.get("/api/accounts").json()}
    res = client.post(
        "/api/transactions",
        json={
            "sender_id": "ACC-1004",
            "recipient_id": "ACC-1002",
            "amount_minor": 99999999,
            "currency": "USD",
            "auto_process": True,
        },
    )
    assert res.status_code == 201
    assert res.json()["status"] == "REJECTED"
    assert res.json()["failure_stage"] == "VALIDATION"

    accts_after = {a["id"]: a["balance_minor"] for a in client.get("/api/accounts").json()}
    assert accts_after == accts_before
