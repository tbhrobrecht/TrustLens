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
