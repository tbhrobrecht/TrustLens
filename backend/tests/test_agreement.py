import pytest

from trustlens.agreement import LABEL, krippendorff_alpha_nominal


def test_alpha_matches_hand_computed_review_example():
    # Two reviewers, four findings (latest action each):
    #   F1 approved/approved, F2 rejected/rejected, F3 approved/rejected, F4 clarify/clarify
    # Coincidences: o(a,a)=2 o(r,r)=2 o(c,c)=2 o(a,r)=o(r,a)=1 -> n_a=3 n_r=3 n_c=2, n=8
    # D_o numerator = 2; D_e numerator = n^2 - sum n_c^2 = 64 - 22 = 42
    # alpha = 1 - (n-1) * 2 / 42 = 1 - 14/42 = 2/3
    units = {"F1": ["approved", "approved"], "F2": ["rejected", "rejected"], "F3": ["approved", "rejected"], "F4": ["clarify", "clarify"]}
    assert krippendorff_alpha_nominal(units) == pytest.approx(2 / 3)


def test_alpha_matches_krippendorff_2011_worked_example_with_missing_values():
    # Krippendorff (2011) reliability data: 4 observers x 12 units, values 1-5, missing omitted.
    # Published nominal alpha = 0.743.
    rows = [
        [1, 2, 3, 3, 2, 1, 4, 1, 2, None, None, None],
        [1, 2, 3, 3, 2, 2, 4, 1, 2, 5, None, 3],
        [None, 3, 3, 3, 2, 3, 4, 2, 2, 5, 1, None],
        [1, 2, 3, 3, 2, 4, 4, 1, 2, 5, 1, None],
    ]
    units = {u: [row[u] for row in rows if row[u] is not None] for u in range(12)}
    assert krippendorff_alpha_nominal(units) == pytest.approx(0.743, abs=5e-4)


def test_alpha_undefined_without_variation_or_pairs():
    assert krippendorff_alpha_nominal({}) is None
    assert krippendorff_alpha_nominal({"F1": ["approved"]}) is None
    assert krippendorff_alpha_nominal({"F1": ["approved", "approved"], "F2": ["approved", "approved"]}) is None
    # n=2, D_o numerator=2, D_e numerator=4-2=2 -> 1 - 1*2/2 = 0
    assert krippendorff_alpha_nominal({"F1": ["approved", "rejected"]}) == pytest.approx(0.0)


def _decide(client, url, finding, action, reviewer):
    response = client.post(f"{url}/findings/{finding}/decisions", json={"action": action, "reviewer": reviewer, "note": f"{reviewer} says {action}"})
    assert response.status_code == 201


def test_agreement_endpoint_uses_latest_decision_per_reviewer(client):
    analysis = client.post("/api/analyses", json={"source": "demo"}).json()
    url = f"/api/analyses/{analysis['id']}"
    f1, f2, f3, f4, f5 = [f["id"] for f in analysis["findings"][:5]]

    empty = client.get(url + "/agreement").json()
    assert empty["alpha"] is None and empty["reviewers"] == [] and empty["disagreements"] == []
    assert empty["label"] == LABEL and "not independent annotation" in empty["label"]

    _decide(client, url, f1, "approved", "Ana")
    single = client.get(url + "/agreement").json()
    assert single["alpha"] is None and single["rated_findings"] == 1 and "two reviewers" in single["note"]

    # Same as the hand-computed example. Ben first rejects F1 then changes his mind:
    # only his latest action counts. "ana " normalizes to Ana.
    _decide(client, url, f1, "rejected", "Ben")
    _decide(client, url, f1, "approved", "Ben")
    _decide(client, url, f2, "rejected", "ana ")
    _decide(client, url, f2, "rejected", "Ben")
    _decide(client, url, f3, "approved", "Ana")
    _decide(client, url, f3, "rejected", "Ben")
    _decide(client, url, f4, "clarify", "Ana")
    _decide(client, url, f4, "clarify", "Ben")
    _decide(client, url, f5, "approved", "Cleo")  # Single-rater unit: not pairable.
    body = client.get(url + "/agreement").json()
    assert body["alpha"] == pytest.approx(2 / 3, abs=1e-4)
    assert body["percent_agreement"] == pytest.approx(0.75)
    assert body["reviewers"] == ["Ana", "Ben", "Cleo"]
    assert (body["rated_findings"], body["multi_reviewer_findings"], body["pairable_values"]) == (5, 4, 8)
    assert [d["finding_id"] for d in body["disagreements"]] == [f3]
    ratings = body["disagreements"][0]["ratings"]
    assert [(r["reviewer"], r["action"]) for r in ratings] == [("Ana", "approved"), ("Ben", "rejected")]
    assert body["disagreements"][0]["number"] == 3


def test_agreement_unknown_analysis_is_404(client):
    assert client.get("/api/analyses/missing/agreement").status_code == 404
