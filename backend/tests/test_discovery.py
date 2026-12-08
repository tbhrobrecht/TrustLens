import asyncio
import json

import httpx
import pytest

from trustlens.analysis import AnalysisError, OpenAICompatibleEngine
from trustlens.benchmark_inputs import load_benchmark
from trustlens.discovery import DISCOVERY_VERSION, anchor_for, discover_assumptions, discover_relationships, validate_promotion_proposals, validate_relationships
from trustlens.graph_algorithms import propagation_report
from trustlens.graph_builder import build_graph
from trustlens.ingestion import IngestionError
from trustlens.models import AnalysisOutput, AnalysisRequest, DecisionRequest, PromotionProposal, RelationshipProposal
from trustlens.persistence import Store
from trustlens.pipeline import automatic_analysis


def sample(settings, name="shipping_basis"):
    return load_benchmark(AnalysisRequest(source="benchmark", benchmark_id=name), settings)


def test_discovery_needs_no_fixture_map_and_is_deterministic(settings):
    snapshot = sample(settings)
    relationships, warnings = discover_relationships(snapshot)
    assert [r.kind for r in relationships] == ["IMPLEMENTS", "TESTS"]
    assert relationships == discover_relationships(snapshot)[0]
    assert len(discover_assumptions(snapshot, relationships)) == 1
    assert validate_relationships(relationships, snapshot) == relationships
    assert not warnings
    renamed = snapshot.model_copy(deep=True)
    renamed.repository = "unseen / renamed"
    renamed.source = "github"
    assert [r.model_dump() for r in discover_relationships(renamed)[0]] == [r.model_dump() for r in relationships]


def test_end_to_end_automatic_graph_has_no_curated_edges(settings):
    analysis = asyncio.run(automatic_analysis(sample(settings), settings))
    graph = build_graph(analysis)
    assert analysis.mode == "static" and analysis.discovery_version == DISCOVERY_VERSION
    assert all(edge.provenance != "curated" for edge in graph.edges)
    report = propagation_report(graph, analysis.findings[0].id)
    assert report.max_depth == 3
    assert report.promotions[0].rule == "automatic_unresolved_spec_code_assertion_v1"
    assert [next(e for e in graph.edges if e.id == eid).kind for eid in report.promotions[0].path.edge_ids] == ["PROPAGATES_TO", "IMPLEMENTS", "TESTS"]
    assert all(edge.verification == "hypothesis" for edge in graph.edges if edge.kind in {"IMPLEMENTS", "TESTS"})


@pytest.mark.parametrize("name", ["shipping_authorized", "booking_authorized"])
def test_explicit_authorization_in_requirement_does_not_create_candidate(settings, name):
    analysis = asyncio.run(automatic_analysis(sample(settings, name), settings))
    assert not analysis.findings
    assert len(analysis.relationships) == 2


@pytest.mark.parametrize("name", ["shipping_other_module", "shipping_no_assert", "booking_unrelated_assert"])
def test_generic_references_and_unrelated_tests_are_not_promotions(settings, name):
    analysis = asyncio.run(automatic_analysis(sample(settings, name), settings))
    assert analysis.findings
    assert not propagation_report(build_graph(analysis), analysis.findings[0].id).promotions


@pytest.mark.parametrize("mutation", ["from service import free_shipping\nfree_shipping = lambda *args: True", "from service import free_shipping\nfrom other import free_shipping", "from service import free_shipping\ndef free_shipping(*args): return True", "from service import free_shipping\nimport other as free_shipping"])
def test_rebound_imports_are_not_resolved(settings, mutation):
    snapshot = sample(settings)
    test = next(a for a in snapshot.artifacts if a.kind == "test")
    test.content = mutation + "\n\ndef test_policy():\n    assert free_shipping(120, 90) is True\n"
    relationships, _ = discover_relationships(snapshot)
    assert not any(r.kind == "TESTS" for r in relationships)


def test_ambiguous_implementation_match_abstains_and_warns(settings):
    snapshot = sample(settings)
    code = next(a for a in snapshot.artifacts if a.kind == "code")
    code.content += "\ndef other(subtotal, total):\n    return subtotal > 100\n"
    spec = next(a for a in snapshot.artifacts if a.kind == "specification")
    spec.content = "# Specification\nFree shipping qualifies orders when `subtotal > 100`.\n"
    relationships, warnings = discover_relationships(snapshot)
    assert not any(r.kind == "IMPLEMENTS" for r in relationships)
    assert any("ambiguous" in w for w in warnings)


@pytest.mark.parametrize("failure", ["quote", "range", "type"])
def test_relationships_reject_invented_sources_or_endpoints(settings, failure):
    snapshot = sample(settings)
    relation = discover_relationships(snapshot)[0][0]
    if failure == "quote":
        relation.source.quote = "invented"
    elif failure == "range":
        relation.source.end_line = 999
    else:
        relation.kind = "TESTS"
    with pytest.raises(ValueError):
        validate_relationships([relation], snapshot)


def test_llm_structured_relations_are_validated_and_provenance_is_server_assigned(settings):
    snapshot = sample(settings)
    relations = discover_relationships(snapshot)[0]
    candidates = discover_assumptions(snapshot, relations)
    proposed = [RelationshipProposal(**{k: v for k, v in r.model_dump().items() if k not in {"origin", "rule"}}) for r in relations]
    output = AnalysisOutput(findings=candidates, relationships=proposed, promotions=[PromotionProposal(specification=relations[0].target, test=relations[1].source, explanation="The unresolved specification is asserted downstream.")])
    settings.llm_model, settings.llm_api_key = "mock-model", "mock-key"
    def handler(request):
        body = json.loads(request.content)
        assert "relationships" in body["response_format"]["json_schema"]["schema"]["properties"]
        assert "annotations" not in body["messages"][1]["content"]
        return httpx.Response(200, json={"choices": [{"message": {"content": output.model_dump_json()}}]})
    engine = OpenAICompatibleEngine(settings, httpx.MockTransport(handler))
    analysis = asyncio.run(automatic_analysis(snapshot, settings, "llm_only", engine))
    assert all(r.origin == "llm_inferred" for r in analysis.relationships)
    assert len(analysis.semantic_promotions) == 1
    graph = build_graph(analysis)
    assert not propagation_report(graph, analysis.findings[0].id).promotions
    assert propagation_report(graph, analysis.findings[0].id, include_proposed=True).promotions
    hybrid = asyncio.run(automatic_analysis(snapshot, settings, "hybrid", engine))
    assert all(r.origin == "deterministic" for r in hybrid.relationships)
    output.relationships[0].source.quote = "invented"
    with pytest.raises(AnalysisError):
        asyncio.run(engine.analyze_bundle(snapshot))


def test_missing_llm_configuration_has_no_silent_fallback(settings):
    with pytest.raises(AnalysisError, match="requires"):
        asyncio.run(automatic_analysis(sample(settings), settings, "hybrid"))


def test_automatic_discovery_does_not_execute_snapshot_code(settings, tmp_path):
    snapshot = sample(settings)
    marker = tmp_path / "must-not-exist"
    code = next(a for a in snapshot.artifacts if a.kind == "code")
    code.content = f"open({str(marker)!r}, 'w').write('executed')\n" + code.content
    analysis = asyncio.run(automatic_analysis(snapshot, settings))
    assert analysis.relationships and not marker.exists()


def test_benchmark_api_returns_only_inputs_and_persists_automatic_graph(client, settings):
    listing = client.get("/api/benchmarks").json()
    assert len(listing) == 12 and all(set(entry) == {"id", "domain"} for entry in listing)
    result = client.post("/api/analyses", json={"source": "benchmark", "benchmark_id": "shipping_basis"})
    assert result.status_code == 201
    analysis = result.json()
    assert analysis["mode"] == "static" and len(analysis["findings"]) == 1
    assert not any("ground_truth" in a["path"] or "annotations" in a["path"] for a in analysis["snapshot"]["artifacts"])
    graph = client.get(f"/api/analyses/{analysis['id']}/graph").json()
    assert any(e["kind"] == "IMPLEMENTS" for e in graph["edges"])
    store = Store(settings.database)
    loaded = store.get(analysis["id"])
    assert len(loaded.relationships) == 2
    approved = store.decide(analysis["id"], loaded.findings[0].id, DecisionRequest(action="approved", reviewer="Test reviewer", note="Synthetic test approval"))
    assert not propagation_report(store.get_graph(analysis["id"]), approved.findings[0].id).promotions
    assert client.post("/api/analyses", json={"source": "benchmark", "benchmark_id": "../annotations"}).status_code == 422


def test_unknown_benchmark_or_annotation_scope_cannot_read_labels(settings):
    with pytest.raises(IngestionError):
        load_benchmark(AnalysisRequest(source="benchmark", benchmark_id="../annotations"), settings)
    with pytest.raises(IngestionError):
        load_benchmark(AnalysisRequest(source="benchmark", benchmark_id="shipping_basis", scope="annotations"), settings)


def test_semantic_promotion_cannot_substitute_nonasserting_text(settings):
    snapshot = sample(settings)
    relations = discover_relationships(snapshot)[0]
    proposal = PromotionProposal(specification=relations[0].target, test=anchor_for(snapshot, "tests/test_service.py", 1, 1), explanation="An invalid proposed test witness")
    with pytest.raises(ValueError, match="AST assertion"):
        validate_promotion_proposals([proposal], snapshot)


def test_legacy_json_and_cached_graph_upgrade_preserve_human_decision(client, settings):
    analysis = client.post("/api/analyses", json={"source": "demo"}).json()
    finding = analysis["findings"][0]
    prefix = f"/api/analyses/{analysis['id']}"
    client.post(prefix + f"/findings/{finding['id']}/decisions", json={"action": "approved", "reviewer": "Existing reviewer", "note": "Existing approval"}).raise_for_status()
    legacy = dict(analysis)
    for field in ("relationships", "discovery_version", "semantic_promotions"):
        del legacy[field]
    raw = json.dumps(legacy)
    store = Store(settings.database)
    with store.connect() as db:
        db.execute("UPDATE analyses SET payload=? WHERE id=?", (raw, analysis["id"]))
        db.execute("UPDATE graph_snapshots SET builder_version=1 WHERE analysis_id=?", (analysis["id"],))
    restored = store.get(analysis["id"])
    assert restored.findings[0].status == "approved" and not restored.relationships
    graph = store.get_graph(analysis["id"])
    assert any(e.kind == "AUTHORIZED_BY" for e in graph.edges)
    assert any(e.provenance == "curated" for e in graph.edges)
    assert not any(e.kind in {"IMPLEMENTS", "TESTS"} for e in graph.edges)
    with store.connect() as db:
        assert db.execute("SELECT payload FROM analyses WHERE id=?", (analysis["id"],)).fetchone()[0] == raw


def test_hybrid_keeps_rule_findings_when_the_llm_adds_none(settings):
    class EmptyEngine:
        last_run = None

        async def analyze_bundle(self, snapshot):
            return AnalysisOutput(findings=[])

    configured = settings.model_copy(update={"llm_model": "unit-model", "llm_api_key": "k"})
    snapshot = load_benchmark(AnalysisRequest(source="benchmark", benchmark_id="shipping_basis"), configured)
    static = asyncio.run(automatic_analysis(snapshot, configured, "static"))
    hybrid = asyncio.run(automatic_analysis(snapshot, configured, "hybrid", EmptyEngine()))
    assert static.findings
    decision = lambda a: sorted((e.path, e.start_line) for f in a.findings for e in f.evidence if e.role == "generated_decision")  # noqa: E731
    assert decision(hybrid) == decision(static)
