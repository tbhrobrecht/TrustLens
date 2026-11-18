import sqlite3

from fastapi.testclient import TestClient

from trustlens.api import create_app


def test_demo_to_review_survives_restart_and_preserves_original(client, settings):
    response = client.post("/api/analyses", json={"source": "demo"})
    assert response.status_code == 201
    analysis = response.json()
    assert analysis["mode"] == "deterministic_demo"
    assert len(analysis["findings"]) == 3
    assert all(f["status"] == "pending" for f in analysis["findings"])
    finding = analysis["findings"][0]
    endpoint = f"/api/analyses/{analysis['id']}/findings/{finding['id']}/decisions"
    for action in ("approved", "rejected", "clarify"):
        decision = client.post(endpoint, json={"action": action, "reviewer": "Alex", "note": f"Human rationale for {action}."})
        assert decision.status_code == 201
    with TestClient(create_app(settings)) as restarted:
        saved = restarted.get(f"/api/analyses/{analysis['id']}").json()
        assert saved["findings"][0]["status"] == "clarify"
        assert [d["action"] for d in saved["findings"][0]["decisions"]] == ["approved", "rejected", "clarify"]
        assert saved["findings"][0]["evidence"] == finding["evidence"]
        assert restarted.get("/api/analyses").json()[0]["id"] == analysis["id"]
    with sqlite3.connect(settings.database) as db:
        original = db.execute("SELECT payload FROM analyses WHERE id=?", (analysis["id"],)).fetchone()[0]
        assert '"status":"pending"' in original
        assert '"decisions":[]' in original
        assert db.execute("SELECT COUNT(*) FROM decisions").fetchone()[0] == 3


def test_scope_prevents_demo_citations_outside_snapshot(client):
    result = client.post("/api/analyses", json={"source": "demo", "scope": "src"})
    assert result.status_code == 201
    assert [a["path"] for a in result.json()["snapshot"]["artifacts"]] == ["src/bookings.py"]
    assert result.json()["findings"] == []


def test_invalid_scope_empty_scope_and_missing_records(client):
    assert client.post("/api/analyses", json={"scope": "../private"}).status_code == 422
    assert client.post("/api/analyses", json={"scope": "not-present"}).status_code == 422
    assert client.post("/api/analyses", json={"max_files": 0}).status_code == 422
    assert client.get("/api/analyses/missing").status_code == 404
    assert client.post("/api/analyses/missing/findings/missing/decisions", json={"action": "approved", "reviewer": "R", "note": "Intentional"}).status_code == 404


def test_decision_requires_explicit_valid_action_reviewer_and_reason(client):
    analysis = client.post("/api/analyses", json={}).json()
    endpoint = f"/api/analyses/{analysis['id']}/findings/{analysis['findings'][0]['id']}/decisions"
    for body in ({"action": "approved"}, {"action": "approved", "reviewer": " ", "note": "Reason"}, {"action": "pending", "reviewer": "R", "note": "Reason"}, {"action": "approved", "reviewer": "R", "note": " "}):
        assert client.post(endpoint, json=body).status_code == 422
    assert client.get(f"/api/analyses/{analysis['id']}").json()["findings"][0]["status"] == "pending"


def test_unconfigured_github_does_not_emit_demo_findings(client, monkeypatch, settings):
    from trustlens.ingestion import ingest_demo
    from trustlens.models import AnalysisRequest
    async def fake_ingest(*args):
        snapshot = ingest_demo(AnalysisRequest(), settings)
        return snapshot.model_copy(update={"source": "github", "repository": "owner / repository"})
    monkeypatch.setattr("trustlens.api.ingest_github", fake_ingest)
    response = client.post("/api/analyses", json={"source": "github", "repository_url": "https://github.com/owner/repository"})
    assert response.status_code == 201
    assert response.json()["mode"] == "unconfigured"
    assert response.json()["findings"] == []
    assert any("No findings" in w for w in response.json()["snapshot"]["warnings"])

