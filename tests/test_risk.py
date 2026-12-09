def test_high_risk_transaction_flagged_and_analyst_reviewed(client):
    accts_before = {a["id"]: a["balance_minor"] for a in client.get("/api/accounts").json()}

    res = client.post(
        "/api/transactions",
        json={
            "sender_id": "ACC-1001",
            "recipient_id": "ACC-1005",
            "amount_minor": 900000,  # $9,000 -> HIGH_AMOUNT (35)
            "currency": "USD",
            "category": "wire_international",  # +15
            "device_id": "dev-unrecognized-77",  # +20
            "location": "SG-SIN",  # +20
            "auto_process": True,
        },
    )
    assert res.status_code == 201
    tx = res.json()
    assert tx["status"] == "UNDER_REVIEW"
    assert tx["risk_score"] >= 80
    assert tx["risk_level"] == "CRITICAL"

    # Funds must NOT be debited while under review
    accts_mid = {a["id"]: a["balance_minor"] for a in client.get("/api/accounts").json()}
    assert accts_mid == accts_before

    # Analyst approves -> atomic ledger commit occurs
    review = client.post(
        f"/api/transactions/{tx['id']}/review",
        json={"decision": "APPROVE", "reason": "Verified out-of-band with treasury owner.", "analyst_id": "analyst-01"},
    )
    assert review.status_code == 200
    assert review.json()["status"] == "COMMITTED"

    accts_after = {a["id"]: a["balance_minor"] for a in client.get("/api/accounts").json()}
    assert accts_after["ACC-1001"] == accts_before["ACC-1001"] - 900000
    assert accts_after["ACC-1005"] == accts_before["ACC-1005"] + 900000
