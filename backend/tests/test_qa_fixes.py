import pytest

from trustlens.llm_status import endpoint_scope


@pytest.mark.parametrize("url,scope", [("", "unset"), ("http://localhost:11434/v1", "loopback"), ("http://127.0.0.2:8000/v1", "loopback"), ("http://[::1]:8000", "loopback"), ("https://api.example.test/v1", "explicit_remote")])
def test_llm_endpoint_scope(url, scope):
    assert endpoint_scope(url) == scope


def test_semantic_analysis_without_llm_is_a_clear_422(client):
    response = client.post("/api/analyses", json={"source": "benchmark", "benchmark_id": "shipping_basis", "analysis_method": "hybrid"})
    assert response.status_code == 422
    assert response.headers["x-trustlens-error"] == "not_configured"


@pytest.mark.parametrize("reviewer,note", [("Zoë \u0000", "ok"), ("Alex‮", "ok"), ("Alex", "note ‮ reversed")])
def test_decisions_reject_control_and_bidi_characters(client, reviewer, note):
    analysis = client.post("/api/analyses", json={"source": "demo"}).json()
    finding = analysis["findings"][0]["id"]
    response = client.post(f"/api/analyses/{analysis['id']}/findings/{finding}/decisions", json={"action": "approved", "reviewer": reviewer, "note": note})
    assert response.status_code == 422


def test_names_with_emoji_and_multiline_notes_are_still_accepted(client):
    analysis = client.post("/api/analyses", json={"source": "demo"}).json()
    finding = analysis["findings"][0]["id"]
    response = client.post(f"/api/analyses/{analysis['id']}/findings/{finding}/decisions", json={"action": "approved", "reviewer": "Zoë 🧪", "note": "Line one\nLine two"})
    assert response.status_code == 201
    area = client.post(f"/api/analyses/{analysis['id']}/findings/{finding}/area", json={"label": "Payments", "reviewer": "A‏B"})
    assert area.status_code == 422


def test_stored_records_with_control_characters_still_load(tmp_path):
    """Validation tightened after data was written must not make old reviews unreadable."""
    import json
    import sqlite3
    from trustlens.persistence import Store
    from trustlens.models import Analysis
    from fastapi.testclient import TestClient
    from trustlens.api import create_app
    from trustlens.config import Settings
    settings = Settings(_env_file=None, TRUSTLENS_DATABASE=str(tmp_path / "db.sqlite3"), llm_api_key="", llm_model="", github_token="")
    with TestClient(create_app(settings), headers={"X-TrustLens": "1"}) as client:
        analysis = client.post("/api/analyses", json={"source": "demo"}).json()
        finding = analysis["findings"][0]["id"]
        assert client.post(f"/api/analyses/{analysis['id']}/findings/{finding}/decisions", json={"action": "approved", "reviewer": "Bad‮name", "note": "x"}).status_code == 422
    # Simulate a record written before the rule existed.
    with sqlite3.connect(settings.database) as db:
        payload = {"id": "old-1", "action": "approved", "reviewer": "Old‮reviewer", "note": "legacy\u0007note", "created_at": "2026-11-01T00:00:00+00:00"}
        db.execute("INSERT INTO decisions (id, analysis_id, finding_id, created_at, payload) VALUES (?, ?, ?, ?, ?)", ("old-1", analysis["id"], finding, payload["created_at"], json.dumps(payload)))
        db.execute("INSERT INTO assumption_links (analysis_id, created_at, payload) VALUES (?, ?, ?)", (analysis["id"], payload["created_at"], json.dumps({"upstream_id": finding, "downstream_id": analysis["findings"][1]["id"], "relation": "builds_on", "action": "add", "reviewer": "Old‮reviewer", "note": ""})))
        db.execute("INSERT INTO area_assignments (analysis_id, created_at, payload) VALUES (?, ?, ?)", (analysis["id"], payload["created_at"], json.dumps({"finding_id": finding, "label": "Legacy​", "reviewer": "Old‮reviewer"})))
    store = Store(settings.database)
    loaded = store.get(analysis["id"])
    assert isinstance(loaded, Analysis) and loaded.findings[0].decisions[-1].reviewer == "Old‮reviewer"
    assert store.assumption_map(analysis["id"]) is not None
    assert store.areas(analysis["id"]) is not None
