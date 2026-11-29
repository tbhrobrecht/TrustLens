import asyncio
import hashlib
import json
from pathlib import Path

import pytest

from trustlens.benchmark_inputs import INPUT_ROOT, load_benchmark
from trustlens.benchmark_review import compare_reviews, make_packet, validate_review
from trustlens.counterfactual import run_experiment
from trustlens.discovery import discover_assumptions, discover_relationships, value_assertion
from trustlens.evaluation import algorithm_fingerprint, evaluate, input_fingerprint, verify_freeze
from trustlens.graph_algorithms import propagation_report
from trustlens.graph_builder import build_graph
from trustlens.models import AnalysisRequest, Artifact, DecisionRequest, Snapshot
from trustlens.pipeline import automatic_analysis


def repository(requirement, specification, code, test=""):
    files = [("requirements.md", requirement, "requirements"), ("specification.md", specification, "specification"), ("policy.py", code, "code"), ("tests/test_policy.py", test, "test")]
    return Snapshot(repository="unseen-repository", revision="rev", branch="main", source="github", scope="", warnings=[], artifacts=[Artifact(path=p, content=c, kind=k, size_bytes=len(c.encode())) for p, c, k in files])


def test_candidate_is_independent_of_implementation_and_domain():
    snap = repository("Reports may be exported; the export format is unspecified.", "Report exports use XML only.", "def unrelated():\n    return 7\n")
    relations, _ = discover_relationships(snap)
    findings = discover_assumptions(snap, relations)
    assert len(findings) == 1 and len(findings[0].evidence) == 2
    assert not relations


def test_implicit_qualifier_and_authorization_elsewhere():
    snap = repository("Report exports support customer workflows.", "Report exports support customer workflows only after verification.", "")
    assert len(discover_assumptions(snap, [])) == 1
    snap.artifacts[0].content += "\nReport exports support customer workflows only after verification."
    assert not discover_assumptions(snap, [])


@pytest.mark.parametrize("phrase", ["Illustrative:", "Example only, not selected policy:", "For illustration:", "Hypothetical:"])
def test_illustrative_spec_does_not_establish_policy(phrase):
    snap = repository("Report export format is unspecified.", phrase + " Report exports use XML only.", "")
    assert not discover_assumptions(snap, [])


def test_prose_link_requires_identifier_and_exact_literal_and_unique_target():
    snap = repository("Report export format is unspecified.", "Report export format uses XML only.", 'def export_format():\n    return "XML"\n')
    relations, _ = discover_relationships(snap)
    assert len(relations) == 1 and relations[0].rule == "prose_identifier_literal_v2"
    snap.artifacts[1].content = "Report export format uses XMLish only."
    assert not discover_relationships(snap)[0]
    snap.artifacts[1].content = "Report export format uses XML only."
    snap.artifacts[2].content += '\ndef other_export_format():\n    return "XML"\n'
    assert not discover_relationships(snap)[0]


@pytest.mark.parametrize("quote", ['assert isinstance(check(10), bool)', 'assert check(10) is not None', 'assert len(check(10)) > 0', 'assert True', 'assert hasattr(check(10), "value")'])
def test_non_specific_assertions_are_not_value_expectations(quote):
    assert not value_assertion(quote)


def test_type_check_keeps_test_relationship_but_not_promotion(settings):
    snap = repository("Report export format is unspecified.", 'Function `export_format` returns `"XML"` for report exports.', 'def export_format():\n    return "XML"\n', 'from policy import export_format\ndef test_format():\n    assert isinstance(export_format(), str)\n')
    result = asyncio.run(automatic_analysis(snap, settings))
    assert result.findings and {r.kind for r in result.relationships} == {"IMPLEMENTS", "TESTS"}
    assert not propagation_report(build_graph(result), result.findings[0].id).promotions


def test_frozen_test_fails_closed_on_input_or_detector_change(tmp_path, monkeypatch):
    root = tmp_path / "inputs"
    root.mkdir()
    file = root / "index.json"
    file.write_text("[]")
    manifest = tmp_path / "freeze.json"
    manifest.write_text(json.dumps({"algorithm_sha256": algorithm_fingerprint(), "input_sha256": input_fingerprint(root)}))
    verify_freeze(root, manifest)
    file.write_text("[{}]")
    with pytest.raises(ValueError, match="Frozen"):
        verify_freeze(root, manifest)
    file.write_text("[]")
    monkeypatch.setattr("trustlens.evaluation.algorithm_fingerprint", lambda: {})
    with pytest.raises(ValueError, match="Frozen"):
        verify_freeze(root, manifest)


def test_independent_scores_cannot_be_claimed_with_provisional_labels(settings, tmp_path):
    report = asyncio.run(evaluate(tmp_path / "review.json", settings, require_independent=True))
    assert report["status"] == "awaiting_independent_review" and report["metrics"] is None
    assert (tmp_path / "review.predictions.json").exists()


def test_test_split_requires_freeze_before_inference(settings, tmp_path):
    with pytest.raises(ValueError, match="frozen"):
        asyncio.run(evaluate(tmp_path / "bad.json", settings, split="test"))


def test_blind_packets_never_read_gold_or_predictions(settings, tmp_path, monkeypatch):
    original = Path.open
    def guard(path, *args, **kwargs):
        if "annotations" in path.parts or "results" in path.parts:
            raise AssertionError("Blind packet attempted to read answers")
        return original(path, *args, **kwargs)
    monkeypatch.setattr(Path, "open", guard)
    labels = make_packet(INPUT_ROOT, tmp_path, settings)
    assert len(labels["scenarios"]) == 12
    assert all(not row["assumptions"] and not row["rationale"] for row in labels["scenarios"])
    with pytest.raises(ValueError, match="rationale"):
        validate_review(labels, INPUT_ROOT)
    for row in labels["scenarios"]:
        row["rationale"] = "Synthetic test review; no independent research validation asserted."
    validate_review(labels, INPUT_ROOT)
    other = json.loads(json.dumps(labels))
    other["scenarios"][0]["assumptions"] = ["specification.md:2:2"]
    comparison = compare_reviews(labels, other)
    assert comparison["tasks"]["assumptions"]["pairwise_f1"] == 0
    other["scenarios"][0]["assumptions"] = ["missing.md:2:2"]
    with pytest.raises(ValueError, match="anchor"):
        validate_review(other, INPUT_ROOT)


def test_controlled_counterfactual_observes_boundaries_without_repository_execution():
    result = run_experiment()
    rows = {r.case: r for r in result.observations}
    assert result.evidence_kind == "observed_controlled_execution"
    assert len(rows) == 6 and result.differing_cases == 2
    assert not rows["boundary"].before_discount and not rows["boundary"].after_discount
    assert rows["discount_crosses"].before_discount and not rows["discount_crosses"].after_discount
    assert rows["discount_reaches_boundary"].differs
    assert rows["still_above"].after_discount
    assert result.source_sha256 == hashlib.sha256(Path("backend/trustlens/counterfactual.py").read_bytes()).hexdigest()
    repeat = run_experiment()
    assert repeat.observations == result.observations and repeat.input_sha256 == result.input_sha256


def test_llm_budget_is_shared_and_explicit(settings):
    import httpx

    from trustlens.analysis import OpenAICompatibleEngine
    captured = []
    def handler(request):
        captured.append(json.loads(request.content))
        return httpx.Response(200, json={"choices": [{"message": {"content": '{"findings":[],"relationships":[],"promotions":[]}'}}]})
    settings.llm_model, settings.llm_api_key = "test-only", "test-only"
    snap = load_benchmark(AnalysisRequest(source="benchmark", benchmark_id="shipping_basis"), settings)
    engine = OpenAICompatibleEngine(settings, httpx.MockTransport(handler))
    asyncio.run(automatic_analysis(snap, settings, "llm_only", engine))
    asyncio.run(automatic_analysis(snap, settings, "hybrid", engine))
    assert captured[0] == captured[1]
    assert captured[0]["temperature"] == 0 and captured[0]["max_tokens"] == 6000


def test_input_hashes_and_revisions_ignore_checkout_line_endings(settings, tmp_path):
    root = tmp_path / "inputs"
    (root / "case").mkdir(parents=True)
    (root / "index.json").write_bytes(b'[{"id":"case","domain":"example"}]\n')
    source = root / "case/requirements.md"
    source.write_bytes(b"# Human requirements\nExample requirement.\n")
    before = input_fingerprint(root)
    revision = load_benchmark(AnalysisRequest(source="benchmark", benchmark_id="case"), settings, root).revision
    source.write_bytes(source.read_bytes().replace(b"\n", b"\r\n"))
    assert input_fingerprint(root) == before
    assert load_benchmark(AnalysisRequest(source="benchmark", benchmark_id="case"), settings, root).revision == revision


def test_graph_builder_upgrade_keeps_original_predictions_and_explicit_approval(settings, monkeypatch):
    from trustlens.persistence import Store
    analysis = asyncio.run(automatic_analysis(load_benchmark(AnalysisRequest(source="benchmark", benchmark_id="shipping_basis"), settings), settings))
    store = Store(settings.database)
    store.save(analysis)
    finding = analysis.findings[0]
    store.decide(analysis.id, finding.id, DecisionRequest(action="approved", reviewer="Automated regression fixture", note="Synthetic approval, not a research review"))
    with store.connect() as db:
        original = db.execute("SELECT payload FROM analyses WHERE id=?", (analysis.id,)).fetchone()[0]
        db.execute("UPDATE graph_snapshots SET builder_version=2 WHERE analysis_id=?", (analysis.id,))
    def never_detect(*args):
        raise AssertionError("Backfill must not rerun detection")
    monkeypatch.setattr("trustlens.pipeline.discover_assumptions", never_detect)
    graph = store.get_graph(analysis.id)
    assert any(e.kind == "AUTHORIZED_BY" for e in graph.edges)
    assert not propagation_report(graph, finding.id).promotions
    assert any(n.attributes.get("value_expectation") for n in graph.nodes)
    with store.connect() as db:
        assert db.execute("SELECT payload FROM analyses WHERE id=?", (analysis.id,)).fetchone()[0] == original
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert not db.execute("PRAGMA foreign_key_check").fetchall()
