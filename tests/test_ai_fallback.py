def test_ai_fallback_when_unconfigured(client):
    status = client.get("/api/ai/status").json()
    assert status["connection_state"] == "not_configured"

    res = client.post(
        "/api/ai/explain",
        json={"transaction_id": "TXN-SEED-0002"},
    )
    assert res.status_code == 200
    body = res.json()
    assert body["mode"] == "rule_based_fallback"
    assert body["model_id"] == "deterministic-rule-engine"
    assert len(body["observed_evidence"]) >= 1
    assert len(body["recommended_investigation_steps"]) >= 1
