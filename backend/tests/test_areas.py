from fastapi.testclient import TestClient

from trustlens.api import create_app


def test_demo_assumptions_are_scoped_by_area_and_reviewers_can_move_them(client, settings):
    analysis = client.post("/api/analyses", json={"source": "demo"}).json()
    ids = {f["title"]: f["id"] for f in analysis["findings"]}
    body = client.get(f"/api/analyses/{analysis['id']}/areas").json()
    area = {a["finding_id"]: a for a in body["assignments"]}
    assert area[ids["A 24-hour cancellation cutoff became policy"]]["area"] == "rules"
    assert area[ids["“Notify members” narrowed to email only"]]["area"] == "customer"
    assert area[ids["Indefinite retention has no recorded approval"]]["area"] == "data"
    assert all(a["origin"] == "inferred" and a["reason"] for a in body["assignments"])
    assert sum(a["count"] for a in body["areas"]) == 6
    target = ids["Failed email notifications are dropped silently"]
    moved = client.post(f"/api/analyses/{analysis['id']}/findings/{target}/area", json={"label": "Payments", "reviewer": "Alex"})
    assert moved.status_code == 200
    with TestClient(create_app(settings)) as restarted:
        body = restarted.get(f"/api/analyses/{analysis['id']}/areas").json()
        mine = next(a for a in body["assignments"] if a["finding_id"] == target)
        assert (mine["area"], mine["label"], mine["origin"]) == ("payments", "Payments", "human")
        assert any(a["id"] == "payments" and a["count"] == 1 for a in body["areas"])
    assert client.post(f"/api/analyses/{analysis['id']}/findings/nope/area", json={"label": "X", "reviewer": "A"}).status_code == 404
    assert client.post(f"/api/analyses/{analysis['id']}/findings/{target}/area", json={"label": "  ", "reviewer": "A"}).status_code == 422
