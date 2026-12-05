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


def move(client, analysis_id, finding_id, label):
    return client.post(f"/api/analyses/{analysis_id}/findings/{finding_id}/area", json={"label": label, "reviewer": "qa"}).json()


def test_moving_to_an_existing_area_label_joins_it_instead_of_duplicating(client):
    analysis = client.post("/api/analyses", json={"source": "demo"}).json()
    ids = [f["id"] for f in analysis["findings"]]
    move(client, analysis["id"], ids[0], "Business rules")
    body = move(client, analysis["id"], ids[1], "  security & ACCESS ")
    labels = [a["label"] for a in body["areas"]]
    assert len(labels) == len(set(labels))
    mine = {a["finding_id"]: a for a in body["assignments"]}
    assert (mine[ids[0]]["area"], mine[ids[0]]["label"]) == ("rules", "Business rules")
    assert (mine[ids[1]]["area"], mine[ids[1]]["label"]) == ("security", "Security & access")


def test_unicode_and_colliding_area_labels_stay_distinct(client):
    analysis = client.post("/api/analyses", json={"source": "demo"}).json()
    ids = [f["id"] for f in analysis["findings"]]
    for finding, label in zip(ids, ["日本語", "Ελληνικά", "!!!", "SECURITY", "payments", "Payments"]):
        body = move(client, analysis["id"], finding, label)
    mine = {a["finding_id"]: a for a in body["assignments"]}
    areas = {a["id"]: a for a in body["areas"]}
    assert len({mine[f]["area"] for f in ids[:4]}) == 4
    assert mine[ids[0]]["label"] == "日本語" and mine[ids[1]]["label"] == "Ελληνικά" and mine[ids[2]]["label"] == "!!!"
    assert mine[ids[3]]["area"] != "security" and mine[ids[3]]["label"] == "SECURITY"
    assert mine[ids[4]]["area"] == mine[ids[5]]["area"] == "payments" and areas["payments"]["count"] == 2
    for finding in ids:
        assert areas[mine[finding]["area"]]["label"] == mine[finding]["label"]
