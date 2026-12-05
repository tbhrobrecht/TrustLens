from uuid import uuid4

from fastapi.testclient import TestClient

from trustlens.api import create_app
from trustlens.history import evidence_changes, evidence_hash, fingerprint
from trustlens.models import Analysis, Evidence, Finding
from trustlens.persistence_time import utc_now

TITLE = "A 24-hour cancellation cutoff became policy"


def demo(client):
    return client.post("/api/analyses", json={"source": "demo"}).json()


def by_title(analysis, title=TITLE):
    return next(f for f in analysis["findings"] if f["title"] == title)


def approve(client, analysis, finding, reviewer="Alex", note="Agreed with product."):
    response = client.post(f"/api/analyses/{analysis['id']}/findings/{finding['id']}/decisions", json={"action": "approved", "reviewer": reviewer, "note": note})
    assert response.status_code == 201
    return response.json()


def history(client, analysis):
    response = client.get(f"/api/analyses/{analysis['id']}/history")
    assert response.status_code == 200
    return {e["finding_id"]: e for e in response.json()["findings"]}


def rerun_with(client, base, edit):
    """Save a copy of `base` as a new analysis of the same repository after `edit`."""
    copy = Analysis.model_validate(base)
    copy.id, copy.created_at = str(uuid4()), utc_now()
    for f in copy.findings:
        f.id, f.status, f.decisions = str(uuid4()), "pending", []
    edit(copy)
    client.app.state.store.save(copy)
    return client.get(f"/api/analyses/{copy.id}").json()


def finding(**changes):
    base = dict(id="x", title="Cutoff  became Policy", category="policy", severity="high", rationale="r", alternatives=["a"], affected_artifacts=["spec.md"], impact="i", confidence=0.5, evidence=[
        Evidence(path="req.md", start_line=1, end_line=1, quote="Members may cancel.", role="human_requirement"),
        Evidence(path="spec.md", start_line=4, end_line=5, quote="Cancel before\n24 hours.", role="generated_decision"),
    ])
    return Finding(**{**base, **changes})


def test_fingerprint_is_stable_across_ids_order_whitespace_and_line_moves():
    a = finding()
    b = finding(id="y", title="cutoff became policy", severity="low", evidence=[
        Evidence(path="spec.md", start_line=9, end_line=10, quote="Cancel  before 24 hours.", role="generated_decision"),
        Evidence(path="req.md", start_line=1, end_line=1, quote="Members may cancel.", role="human_requirement"),
    ])
    assert fingerprint(a) == fingerprint(b) == fingerprint(finding())
    assert evidence_hash(a) == evidence_hash(finding(id="z", evidence=list(reversed(a.evidence))))
    assert evidence_hash(a) != evidence_hash(b)
    assert fingerprint(a) != fingerprint(finding(category="data"))
    assert fingerprint(a) != fingerprint(finding(title="Another question"))
    kinds = {c.kind for c in evidence_changes(a.evidence, b.evidence)}
    assert kinds == {"quote_changed"}  # whitespace-only edit of the quote plus a move reports the quote edit


def test_evidence_changes_describe_moves_edits_and_additions():
    a = finding()
    moved = [a.evidence[0], a.evidence[1].model_copy(update={"start_line": 7, "end_line": 8})]
    assert [(c.kind, c.before, c.after) for c in evidence_changes(a.evidence, moved)] == [("moved", "L4-5", "L7-8")]
    extra = [*a.evidence, Evidence(path="test.py", start_line=3, end_line=3, quote="assert x", role="supporting_context")]
    assert [(c.kind, c.path) for c in evidence_changes(a.evidence, extra)] == [("added", "test.py")]
    assert [(c.kind, c.path) for c in evidence_changes(extra, a.evidence)] == [("removed", "test.py")]


def test_first_review_is_all_new_and_running_the_demo_twice_offers_carried_suggestions(client):
    first = demo(client)
    assert all(e["status"] == "new" and e["prior"] is None for e in history(client, first).values())
    target = by_title(first)
    approved = approve(client, first, target)
    decision = by_title(approved)["decisions"][-1]

    second = demo(client)
    entries = history(client, second)
    carried = entries[by_title(second)["id"]]
    assert carried["status"] == "carried" and carried["changes"] == []
    assert carried["prior"]["analysis_id"] == first["id"]
    assert carried["prior"]["decision_id"] == decision["id"]
    assert (carried["prior"]["action"], carried["prior"]["reviewer"], carried["prior"]["note"]) == ("approved", "Alex", "Agreed with product.")
    assert carried["prior"]["revision"] == first["snapshot"]["revision"]
    # Undecided prior findings carry nothing.
    others = [e for fid, e in entries.items() if fid != by_title(second)["id"]]
    assert others and all(e["status"] == "new" for e in others)


def test_history_never_writes_decisions_silently(client, settings):
    first = demo(client)
    approve(client, first, by_title(first))
    second = demo(client)
    history(client, second)
    with TestClient(create_app(settings)) as restarted:
        stored = restarted.get(f"/api/analyses/{second['id']}").json()
        assert all(f["status"] == "pending" and f["decisions"] == [] for f in stored["findings"])
        assert history(restarted, stored)[by_title(stored)["id"]]["status"] == "carried"


def test_changed_evidence_marks_the_prior_decision_suspect(client):
    first = demo(client)
    approve(client, first, by_title(first))

    def move(analysis):
        f = next(f for f in analysis.findings if f.title == TITLE)
        e = next(e for e in f.evidence if e.role == "generated_decision")
        e.start_line, e.end_line = e.start_line + 3, e.end_line + 3

    def edit_quote(analysis):
        f = next(f for f in analysis.findings if f.title == TITLE)
        e = next(e for e in f.evidence if e.role == "generated_decision")
        e.quote = "Cancellations close 48 hours before the session."

    for edit, kind in ((move, "moved"), (edit_quote, "quote_changed")):
        rerun = rerun_with(client, first, edit)
        entry = history(client, rerun)[by_title(rerun)["id"]]
        assert entry["status"] == "suspect", kind
        assert entry["prior"]["analysis_id"] == first["id"]
        assert [c["kind"] for c in entry["changes"]] == [kind]
        response = client.post(f"/api/analyses/{rerun['id']}/findings/{by_title(rerun)['id']}/carry-over", json={"reviewer": "Sam"})
        assert response.status_code == 409
        assert by_title(client.get(f"/api/analyses/{rerun['id']}").json())["decisions"] == []


def test_matches_most_recent_decided_run_and_ignores_other_repositories(client):
    first = demo(client)
    approve(client, first, by_title(first), reviewer="Alex")
    second = demo(client)
    second_after = approve(client, second, by_title(second), reviewer="Robin", note="Re-confirmed.")
    other = rerun_with(client, second_after, lambda a: setattr(a.snapshot, "repository", "someone / else"))
    assert all(e["status"] == "new" for e in history(client, other).values())
    third = demo(client)
    prior = history(client, third)[by_title(third)["id"]]["prior"]
    assert (prior["analysis_id"], prior["reviewer"]) == (second["id"], "Robin")
    # Earlier analyses never look forward in time.
    assert history(client, first)[by_title(first)["id"]]["status"] == "new"


def test_carry_over_records_an_explicit_referencing_decision(client):
    first = demo(client)
    approved = approve(client, first, by_title(first))
    prior_id = by_title(approved)["decisions"][-1]["id"]
    second = demo(client)
    fid = by_title(second)["id"]
    url = f"/api/analyses/{second['id']}/findings/{fid}/carry-over"
    assert client.post(url, json={}).status_code == 422
    assert client.post(url, json={"reviewer": "   "}).status_code == 422
    response = client.post(url, json={"reviewer": "Sam", "note": "Still holds."})
    assert response.status_code == 201
    carried = by_title(response.json())
    assert carried["status"] == "approved" and len(carried["decisions"]) == 1
    decision = carried["decisions"][0]
    assert decision["reviewer"] == "Sam" and decision["id"] != prior_id
    assert prior_id in decision["note"] and first["id"] in decision["note"] and "Still holds." in decision["note"]
    # Only this finding changed; the earlier analysis is untouched.
    assert [f["status"] for f in response.json()["findings"] if f["id"] != fid] == ["pending"] * (len(second["findings"]) - 1)
    assert len(by_title(client.get(f"/api/analyses/{first['id']}").json())["decisions"]) == 1
    # New findings have nothing to carry.
    new_id = next(f["id"] for f in second["findings"] if f["id"] != fid)
    assert client.post(f"/api/analyses/{second['id']}/findings/{new_id}/carry-over", json={"reviewer": "Sam"}).status_code == 409
    assert client.post(f"/api/analyses/{second['id']}/findings/nope/carry-over", json={"reviewer": "Sam"}).status_code == 404
    assert client.get("/api/analyses/nope/history").status_code == 404
