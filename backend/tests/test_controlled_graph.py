import json
from unittest.mock import patch

import pytest

from trustlens.controlled_experiments import run_controlled
from trustlens.graph_validation import validate_graph
from trustlens.persistence import Store


@pytest.mark.parametrize("name,count,differences", [("shipping-basis",6,2), ("cancellation-window",6,3), ("retention-window",5,2)])
def test_fixed_experiments_have_reproducible_observed_boundaries(name, count, differences):
    result = run_controlled(name)
    assert len(result.observations) == count and result.differing_cases == differences
    assert result.evidence_kind == "observed_controlled_execution"
    repeat = run_controlled(name)
    assert repeat.observations == result.observations and repeat.input_sha256 == result.input_sha256
    assert repeat.source_sha256 == result.source_sha256
    with pytest.raises(ValueError):
        run_controlled("path/to/untrusted.py")


def test_observations_are_persisted_separately_and_never_authorize(client, settings):
    analysis = client.post("/api/analyses", json={"source":"benchmark", "benchmark_id":"shipping_basis"}).json()
    finding = analysis["findings"][0]
    base = f"/api/analyses/{analysis['id']}/findings/{finding['id']}"
    store = Store(settings.database)
    with store.connect() as db:
        original = db.execute("SELECT payload FROM analyses WHERE id=?", (analysis["id"],)).fetchone()[0]
    response = client.post(base + "/verifications", json={"experiment":"shipping-basis", "mapping_note":"Synthetic test correspondence: pre/post-discount choice. Not repository execution."})
    assert response.status_code == 201
    record = response.json()
    assert record["result"]["differing_cases"] == 2
    assert client.get(base + "/verifications").json() == [record]
    assert Store(settings.database).verifications(analysis["id"], finding["id"])[0].result.id == record["result"]["id"]
    graph = store.get_graph(analysis["id"])
    assert any(n.kind == "VerificationResult" for n in graph.nodes)
    edge = next(e for e in graph.edges if e.rule == "controlled_fixture_correspondence_v1")
    assert edge.provenance == "curated" and edge.verification == "hypothesis"
    assert store.get(analysis["id"]).findings[0].status == "pending"
    with pytest.raises(ValueError, match="stored experiment"):
        validate_graph(graph, store.get(analysis["id"]))
    assert client.post(base + "/decisions", json={"action":"approved", "reviewer":"Regression test", "note":"Synthetic explicit approval"}).status_code == 201
    assert any(n.kind == "VerificationResult" for n in store.get_graph(analysis["id"]).nodes)
    with store.connect() as db:
        assert db.execute("SELECT payload FROM analyses WHERE id=?", (analysis["id"],)).fetchone()[0] == original
        db.execute("UPDATE graph_snapshots SET builder_version=3 WHERE analysis_id=?", (analysis["id"],))
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
    assert any(n.kind == "VerificationResult" for n in Store(settings.database).get_graph(analysis["id"]).nodes)
    assert client.post(base + "/verifications", json={"experiment":"arbitrary-import", "mapping_note":"Cannot execute."}).status_code == 422
    assert client.post(base + "/verifications", json={"experiment":"shipping-basis", "mapping_note":" "}).status_code == 422
    assert client.post(base + "/verifications", json={"experiment":"shipping-basis", "mapping_note":"Test", "code":"raise RuntimeError()"}).status_code == 422


def test_failed_graph_write_rolls_back_independent_observation(client, settings):
    analysis = client.post("/api/analyses", json={"source":"demo"}).json()
    from trustlens.controlled_experiments import VerificationRequest
    store = Store(settings.database)
    with patch.object(Store, "_write_graph", side_effect=ValueError("Simulated failure")):
        with pytest.raises(ValueError):
            store.run_verification(analysis["id"], analysis["findings"][0]["id"], VerificationRequest(experiment="cancellation-window", mapping_note="Test fixture mapping"))
    assert not store.verifications(analysis["id"], analysis["findings"][0]["id"])
