from fastapi.testclient import TestClient

from trustlens.api import create_app


def demo(client):
    analysis = client.post("/api/analyses", json={"source": "demo"}).json()
    ids = {f["title"]: f["id"] for f in analysis["findings"]}
    return analysis["id"], ids


CUTOFF = "A 24-hour cancellation cutoff became policy"
TEST = "Generated test locks in the 24-hour cutoff"
LATE = "Late cancellations are refused with no override"
EMAIL = "“Notify members” narrowed to email only"
DROPPED = "Failed email notifications are dropped silently"
RETENTION = "Indefinite retention has no recorded approval"


def states(client, analysis_id):
    body = client.get(f"/api/analyses/{analysis_id}/assumption-map").json()
    return {s["finding_id"]: s for s in body["states"]}, body


def decide(client, analysis_id, finding_id, action):
    response = client.post(f"/api/analyses/{analysis_id}/findings/{finding_id}/decisions", json={"action": action, "reviewer": "Alex", "note": "Reason."})
    assert response.status_code == 201


def test_demo_chain_starts_blocked_behind_its_roots(client):
    analysis_id, ids = demo(client)
    current, body = states(client, analysis_id)
    assert {(l["upstream_id"], l["downstream_id"], l["relation"]) for l in body["links"]} == {
        (ids[CUTOFF], ids[TEST], "follows_from"), (ids[CUTOFF], ids[LATE], "builds_on"), (ids[EMAIL], ids[DROPPED], "builds_on")}
    assert current[ids[CUTOFF]]["state"] == "open"
    assert current[ids[TEST]]["state"] == "blocked" and current[ids[TEST]]["because_of"] == [ids[CUTOFF]]
    assert current[ids[RETENTION]]["state"] == "open"
    # Impact preview before deciding the root.
    preview = body["impact"][ids[CUTOFF]]
    assert {(c["finding_id"], c["after"]) for c in preview["approved"]} == {(ids[TEST], "covered"), (ids[LATE], "open")}
    assert {(c["finding_id"], c["after"]) for c in preview["rejected"]} == {(ids[TEST], "invalidated"), (ids[LATE], "invalidated")}


def test_approving_root_recalculates_downstream(client):
    analysis_id, ids = demo(client)
    decide(client, analysis_id, ids[CUTOFF], "approved")
    current, _ = states(client, analysis_id)
    assert current[ids[TEST]]["state"] == "covered" and current[ids[TEST]]["still_assumption"] is False
    assert current[ids[LATE]]["state"] == "open" and current[ids[LATE]]["still_assumption"] is True
    # Changing the decision later recalculates again.
    decide(client, analysis_id, ids[CUTOFF], "rejected")
    current, _ = states(client, analysis_id)
    assert current[ids[TEST]]["state"] == "invalidated" and current[ids[LATE]]["state"] == "invalidated"
    decide(client, analysis_id, ids[CUTOFF], "clarify")
    current, _ = states(client, analysis_id)
    assert current[ids[TEST]]["state"] == "blocked"


def test_approval_resting_on_rejected_premise_is_invalidated(client):
    analysis_id, ids = demo(client)
    decide(client, analysis_id, ids[DROPPED], "approved")
    decide(client, analysis_id, ids[EMAIL], "rejected")
    current, _ = states(client, analysis_id)
    assert current[ids[DROPPED]]["state"] == "invalidated"


def test_transitive_and_reviewer_links_persist(client, settings):
    analysis_id, ids = demo(client)
    endpoint = f"/api/analyses/{analysis_id}/assumption-map/links"
    response = client.post(endpoint, json={"upstream_id": ids[TEST], "downstream_id": ids[RETENTION], "relation": "follows_from", "reviewer": "Alex"})
    assert response.status_code == 200
    # Cycles are refused.
    cycle = client.post(endpoint, json={"upstream_id": ids[RETENTION], "downstream_id": ids[CUTOFF], "relation": "builds_on", "reviewer": "Alex"})
    assert cycle.status_code == 422
    decide(client, analysis_id, ids[CUTOFF], "rejected")
    with TestClient(create_app(settings)) as restarted:
        current, _ = states(restarted, analysis_id)
        assert current[ids[RETENTION]]["state"] == "invalidated"
        # Removing a curated link is recorded too.
        assert restarted.post(endpoint, json={"upstream_id": ids[CUTOFF], "downstream_id": ids[LATE], "action": "remove", "reviewer": "Alex"}).status_code == 200
        current, _ = states(restarted, analysis_id)
        assert current[ids[LATE]]["state"] == "open"


def test_unknown_assumption_link_is_rejected(client):
    analysis_id, ids = demo(client)
    response = client.post(f"/api/analyses/{analysis_id}/assumption-map/links", json={"upstream_id": "nope", "downstream_id": ids[CUTOFF], "reviewer": "Alex"})
    assert response.status_code == 422
    assert client.get("/api/analyses/missing/assumption-map").status_code == 404


def test_removing_a_missing_link_is_404_and_not_logged(client):
    analysis_id, ids = demo(client)
    endpoint = f"/api/analyses/{analysis_id}/assumption-map/links"
    response = client.post(endpoint, json={"upstream_id": ids[RETENTION], "downstream_id": ids[EMAIL], "action": "remove", "reviewer": "Alex"})
    assert response.status_code == 404
    with client.app.state.store.connect() as db:
        assert db.execute("SELECT COUNT(*) FROM assumption_links WHERE analysis_id=?", (analysis_id,)).fetchone()[0] == 0


def test_indirect_cycle_message_names_the_circular_dependency(client):
    analysis_id, ids = demo(client)
    endpoint = f"/api/analyses/{analysis_id}/assumption-map/links"
    response = client.post(endpoint, json={"upstream_id": ids[TEST], "downstream_id": ids[CUTOFF], "reviewer": "Alex"})
    assert response.status_code == 422
    assert "circular dependency" in response.json()["detail"] and TEST in response.json()["detail"]


def test_inferred_links_never_form_a_cycle(client):
    from trustlens.assumption_chain import assumption_map, infer_links
    from trustlens.models import Analysis
    analysis = Analysis.model_validate(client.post("/api/analyses", json={"source": "demo"}).json())
    analysis.mode = "static"
    a, b = analysis.findings[:2]
    a.evidence = [e for e in a.evidence if e.role == "generated_decision"][:1]
    b.evidence = [e for e in b.evidence if e.role == "generated_decision"][:1]
    a.evidence.append(b.evidence[0].model_copy(update={"role": "supporting_context"}))
    b.evidence.append(a.evidence[0].model_copy(update={"role": "supporting_context"}))
    analysis.findings = [a, b]
    assert [(link.upstream_id, link.downstream_id) for link in infer_links(analysis)] == [(a.id, b.id)]
    states = {s.finding_id: s.state for s in assumption_map(analysis, []).states}
    assert states[a.id] != "blocked"
