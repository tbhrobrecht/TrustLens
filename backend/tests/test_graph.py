import asyncio
import sqlite3
from uuid import uuid4

import pytest
from pydantic import ValidationError

from trustlens.analysis import DemoEngine
from trustlens.ast_analysis import extract_python
from trustlens.graph_algorithms import promotion_patterns, propagation_report, traverse
from trustlens.graph_builder import build_graph
from trustlens.graph_models import GraphEdge, GraphNode, KnowledgeGraph, SourceRef
from trustlens.graph_validation import validate_graph
from trustlens.ingestion import ingest_demo
from trustlens.models import Analysis, AnalysisRequest, Decision, DecisionRequest, Finding
from trustlens.persistence import Store, utc_now


@pytest.fixture
def analysis(settings):
    snapshot = ingest_demo(AnalysisRequest(), settings)
    findings = asyncio.run(DemoEngine().analyze(snapshot))
    return Analysis(id=str(uuid4()), created_at=utc_now(), mode="deterministic_demo", model=None, snapshot=snapshot, findings=[Finding(**f.model_dump(), id=str(uuid4())) for f in findings])


def test_ast_extracts_nested_structures_and_never_executes(tmp_path):
    marker = tmp_path / "should-not-exist"
    content = f"open({str(marker)!r}, 'w').write('unsafe')\nclass C:\n    def f(self, x):\n        if x:\n            assert x > 0\n"
    structures, warnings = extract_python(content)
    assert [s.kind for s in structures] == ["class", "function", "branch", "assertion"]
    assert structures[-1].parent == structures[-2].key
    assert not warnings and not marker.exists()
    assert extract_python("def broken(:")[1]
    assert extract_python("\n".join(f"def f{i}(): pass" for i in range(5)), limit=2)[1]


def test_graph_has_typed_evidenced_revision_bound_nodes_and_stable_ids(analysis):
    graph = build_graph(analysis)
    assert {"Requirement", "Assumption", "SpecificationElement", "CodeArtifact", "TestArtifact", "Evidence"} <= {n.kind for n in graph.nodes}
    assert all(e.evidence_ids and e.explanation for e in graph.edges)
    assert all(not n.source or n.source.revision == analysis.snapshot.revision for n in graph.nodes)
    assert not any(n.kind == "VerificationResult" for n in graph.nodes)
    rerun = analysis.model_copy(deep=True)
    rerun.id = str(uuid4())
    for finding in rerun.findings:
        finding.id = str(uuid4())
    assert {n.id for n in graph.nodes} == {n.id for n in build_graph(rerun).nodes}
    assert {e.id for e in graph.edges} == {e.id for e in build_graph(rerun).edges}


@pytest.mark.parametrize("failure", ["dangling", "endpoint", "evidence", "quote", "revision", "status", "provenance", "unsupported", "duplicate"])
def test_invalid_graphs_are_rejected(analysis, failure):
    graph = build_graph(analysis)
    edge = graph.edges[0]
    if failure == "dangling":
        edge.target = "missing"
    elif failure == "endpoint":
        edge.kind = "AUTHORIZED_BY"
    elif failure == "evidence":
        edge.evidence_ids = [graph.nodes[0].id]
    elif failure == "quote":
        next(n for n in graph.nodes if n.kind == "Evidence").attributes["quote"] = "invented"
    elif failure == "revision":
        next(n for n in graph.nodes if n.source).source.revision = "other-revision"
    elif failure == "status":
        next(n for n in graph.nodes if n.kind == "Assumption").review_status = "approved"
    elif failure == "provenance":
        edge.provenance = "llm_proposed"
        edge.verification = "observed"
    elif failure == "unsupported":
        edge.evidence_ids = [next(n.id for n in graph.nodes if n.kind == "Evidence" and n.source.path == "requirements.md")]
    else:
        graph.nodes.append(graph.nodes[0])
    with pytest.raises(ValueError):
        validate_graph(graph, analysis)


def test_graph_schema_rejects_unknown_types_and_bad_ranges():
    with pytest.raises(ValidationError):
        GraphNode(id="x", kind="Invented", label="x")
    with pytest.raises(ValidationError):
        SourceRef(path="x", revision="r", start_line=4, end_line=2)
    with pytest.raises(ValidationError):
        GraphEdge(id="x", kind="PROPAGATES_TO", source="a", target="b", provenance="deterministic", verification="hypothesis", confidence=2, rule="r", explanation="x", evidence_ids=["e"])


def test_real_demo_propagation_returns_chain_and_upstream_requirement(analysis):
    graph = build_graph(analysis)
    report = propagation_report(graph, analysis.findings[0].id)
    nodes = {n.id: n for n in graph.nodes}
    assert report.authorization == "pending"
    assert report.impact_kind == "graph_derived_potential"
    assert report.max_depth == 3
    assert len(report.promotions) == 1
    assert [nodes[n].kind for n in report.promotions[0].path.node_ids] == ["Assumption", "SpecificationElement", "CodeArtifact", "TestArtifact"]
    assert all(p.uncertain for p in report.paths)
    upstream = traverse(graph, report.assumption_node_id, "upstream")
    assert any(nodes[p.node_ids[-1]].kind == "Requirement" for p in upstream.paths)


def test_missing_code_reference_is_not_promotion(analysis):
    graph = build_graph(analysis)
    email_report = propagation_report(graph, analysis.findings[1].id)
    assert email_report.paths
    assert email_report.promotions == []
    graph.edges = [e for e in graph.edges if e.rule != "curated_demo_code_assertion_v1"]
    assert propagation_report(graph, analysis.findings[0].id).promotions == []


def test_reference_without_assertion_and_rejected_state_do_not_match(analysis):
    graph = build_graph(analysis)
    for node in graph.nodes:
        if node.kind == "TestArtifact" and node.attributes.get("structure_kind") == "assertion":
            node.attributes["structure_kind"] = "function"
    assert not propagation_report(graph, analysis.findings[0].id).promotions
    graph = build_graph(analysis)
    next(n for n in graph.nodes if n.kind == "Assumption" and n.finding_id == analysis.findings[0].id).review_status = "rejected"
    assert not propagation_report(graph, analysis.findings[0].id).promotions


def test_llm_links_are_proposals_and_not_silently_used_as_facts(analysis):
    analysis.mode = "llm"
    analysis.snapshot.source = "github"
    graph = build_graph(analysis)
    node = next(n for n in graph.nodes if n.kind == "Assumption")
    assert traverse(graph, node.id).paths == []
    assert traverse(graph, node.id, include_proposed=True).paths
    assert promotion_patterns(graph, node.id) == []
    assert all(e.verification == "hypothesis" for e in graph.edges if e.provenance == "llm_proposed")


def cyclic_graph():
    nodes = [GraphNode(id=n, kind="CodeArtifact", label=n) for n in "abcd"]
    edges = [GraphEdge(id=f"e{i}", kind="PROPAGATES_TO", source=s, target=t, provenance="deterministic", verification="hypothesis", rule="fixture", explanation="fixture", evidence_ids=["evidence"]) for i, (s, t) in enumerate([("a", "b"), ("b", "c"), ("c", "a")])]
    # Algorithm-only topology fixture, not a persistable provenance graph.
    return KnowledgeGraph(analysis_id="fixture", revision="fixture", nodes=nodes, edges=edges)


def test_cycles_disconnected_components_and_bounded_traversal():
    graph = cyclic_graph()
    result = traverse(graph, "a")
    assert [p.node_ids for p in result.paths] == [["a", "b"], ["a", "b", "c"]]
    assert not result.truncated
    assert traverse(graph, "d").paths == []
    assert traverse(graph, "a", max_depth=1).truncated
    assert traverse(graph, "a", max_nodes=1).truncated
    assert traverse(graph, "a", "upstream").paths[0].node_ids == ["a", "c"]
    with pytest.raises(KeyError):
        traverse(graph, "missing")
    with pytest.raises(ValueError):
        traverse(graph, "a", max_depth=100)


def test_graph_persistence_approval_reversal_and_restart(settings, analysis):
    store = Store(settings.database)
    store.save(analysis)
    finding = analysis.findings[0]
    initial = store.get_graph(analysis.id)
    store.decide(analysis.id, finding.id, DecisionRequest(action="approved", reviewer="Human", note="Approved for this revision"))
    graph = Store(settings.database).get_graph(analysis.id)
    assert any(e.kind == "AUTHORIZED_BY" for e in graph.edges)
    assert propagation_report(graph, finding.id).promotions == []
    store.decide(analysis.id, finding.id, DecisionRequest(action="clarify", reviewer="Human", note="Reopened for clarification"))
    graph = store.get_graph(analysis.id)
    assert not any(e.kind == "AUTHORIZED_BY" for e in graph.edges)
    assert len([n for n in graph.nodes if n.kind == "HumanDecision"]) == 2
    assert propagation_report(graph, finding.id).promotions
    assert {n.id for n in initial.nodes if n.kind != "HumanDecision"} <= {n.id for n in graph.nodes}
    with sqlite3.connect(settings.database) as db:
        assert db.execute("SELECT COUNT(*) FROM graph_edge_evidence").fetchone()[0] > 0
        assert db.execute("PRAGMA foreign_key_check").fetchall() == []


def test_graph_api_and_original_decision_contract(client):
    analysis = client.post("/api/analyses", json={}).json()
    prefix = f"/api/analyses/{analysis['id']}"
    graph = client.get(prefix + "/graph").json()
    assert graph["analysis_id"] == analysis["id"]
    finding = analysis["findings"][0]
    report = client.get(prefix + f"/findings/{finding['id']}/propagation").json()
    assert report["max_depth"] == 3 and report["promotions"]
    assert client.get(prefix + "/graph/traverse", params={"start": report["assumption_node_id"], "direction": "upstream"}).status_code == 200
    assert client.get(prefix + "/graph/traverse", params={"start": "missing"}).status_code == 404
    assert client.get(prefix + "/graph/traverse", params={"start": report["assumption_node_id"], "max_depth": 100}).status_code == 422
    assert client.get(prefix + "/findings/missing/propagation").status_code == 404
    assert client.get("/api/analyses/missing/graph").status_code == 404
    approved = client.post(prefix + f"/findings/{finding['id']}/decisions", json={"action": "approved", "reviewer": "Alex", "note": "Pilot rule authorized"})
    assert approved.status_code == 201 and approved.json()["findings"][0]["status"] == "approved"
    assert not client.get(prefix + f"/findings/{finding['id']}/propagation").json()["promotions"]


def test_overview_api_returns_complete_persisted_review_without_cross_review_history(client, settings):
    first = client.post("/api/analyses", json={}).json()
    second = client.post("/api/analyses", json={}).json()
    prefix = f"/api/analyses/{first['id']}"
    finding = first["findings"][0]
    for action in ("rejected", "approved"):
        assert client.post(prefix + f"/findings/{finding['id']}/decisions", json={
            "action": action, "reviewer": "Overview regression", "note": "Explicit scoped decision history",
        }).status_code == 201
    assert client.post(prefix + f"/findings/{finding['id']}/verifications", json={
        "experiment": "cancellation-window", "mapping_note": "Controlled fixture correspondence only; no repository execution.",
    }).status_code == 201
    response = client.get(prefix + "/graph")
    assert response.status_code == 200
    graph = response.json()
    persisted = Store(settings.database).get_graph(first["id"])
    assert graph == persisted.model_dump(mode="json")
    assert {"Evidence", "HumanDecision", "VerificationResult"} <= {n["kind"] for n in graph["nodes"]}
    assert sum(n["kind"] == "HumanDecision" for n in graph["nodes"]) == 2
    assert any(e["kind"] == "SUPPORTS" and e["verification"] == "observed" for e in graph["edges"])
    assert any(e["rule"] == "controlled_fixture_correspondence_v1" and e["verification"] == "hypothesis" for e in graph["edges"])
    other = client.get(f"/api/analyses/{second['id']}/graph").json()
    assert other["analysis_id"] == second["id"]
    assert not any(n["kind"] in {"HumanDecision", "VerificationResult"} for n in other["nodes"])


def test_legacy_migration_is_additive_idempotent_and_backfills_lazily(tmp_path, analysis):
    database = str(tmp_path / "legacy.sqlite3")
    legacy_decision = Decision(id=str(uuid4()), action="approved", reviewer="Legacy reviewer", note="Existing human authorization", created_at=utc_now())
    with sqlite3.connect(database) as db:
        db.executescript("CREATE TABLE analyses (id TEXT PRIMARY KEY, created_at TEXT NOT NULL, payload TEXT NOT NULL); CREATE TABLE decisions (sequence INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, analysis_id TEXT NOT NULL REFERENCES analyses(id), finding_id TEXT NOT NULL, created_at TEXT NOT NULL, payload TEXT NOT NULL);")
        db.execute("INSERT INTO analyses VALUES (?, ?, ?)", (analysis.id, analysis.created_at, analysis.model_dump_json()))
        db.execute("INSERT INTO decisions (id, analysis_id, finding_id, created_at, payload) VALUES (?, ?, ?, ?, ?)", (legacy_decision.id, analysis.id, analysis.findings[0].id, legacy_decision.created_at, legacy_decision.model_dump_json()))
    store = Store(database)
    legacy = Store(database).get(analysis.id)
    assert legacy.findings[0].status == "approved"
    assert legacy.findings[0].decisions == [legacy_decision]
    with sqlite3.connect(database) as db:
        original = db.execute("SELECT payload FROM analyses").fetchone()[0]
        assert db.execute("SELECT COUNT(*) FROM graph_snapshots").fetchone()[0] == 0
        assert db.execute("SELECT version FROM schema_migrations ORDER BY version").fetchall() == [(1,), (2,), (3,), (4,)]
    graph = store.get_graph(analysis.id)
    assert any(e.kind == "AUTHORIZED_BY" for e in graph.edges)
    assert propagation_report(graph, analysis.findings[0].id).promotions == []
    with sqlite3.connect(database) as db:
        assert db.execute("SELECT payload FROM analyses").fetchone()[0] == original
        assert db.execute("SELECT COUNT(*) FROM graph_snapshots").fetchone()[0] == 1
        assert db.execute("PRAGMA integrity_check").fetchone()[0] == "ok"


def test_decision_and_graph_update_roll_back_together(settings, analysis, monkeypatch):
    store = Store(settings.database)
    store.save(analysis)
    def fail_write(*args):
        raise RuntimeError("Simulated graph persistence failure")
    monkeypatch.setattr(store, "_write_graph", fail_write)
    with pytest.raises(RuntimeError):
        store.decide(analysis.id, analysis.findings[0].id, DecisionRequest(action="approved", reviewer="Human", note="Intentional approval"))
    assert store.get(analysis.id).findings[0].status == "pending"
    assert store.get(analysis.id).findings[0].decisions == []


def test_supporting_requirement_citations_are_context_not_downstream_code(analysis):
    analysis.mode = "llm"
    extra = analysis.findings[0].evidence[0].model_copy(update={"role": "supporting_context"})
    analysis.findings[0].evidence.append(extra)
    graph = build_graph(analysis)
    assert not any(e.kind == "PROPAGATES_TO" and next(n for n in graph.nodes if n.id == e.target).kind == "Requirement" for e in graph.edges)


def test_forged_authorization_and_altered_decision_provenance_are_rejected(settings, analysis):
    store = Store(settings.database)
    store.save(analysis)
    store.decide(analysis.id, analysis.findings[0].id, DecisionRequest(action="approved", reviewer="Human", note="Intentional approval"))
    current = store.get(analysis.id)
    graph = store.get_graph(analysis.id)
    next(n for n in graph.nodes if n.kind == "HumanDecision").attributes["reviewer"] = "Invented reviewer"
    with pytest.raises(ValueError, match="persisted decision"):
        validate_graph(graph, current)
    graph = store.get_graph(analysis.id)
    next(e for e in graph.edges if e.kind == "AUTHORIZED_BY").provenance = "deterministic"
    with pytest.raises(ValueError):
        validate_graph(graph, current)
    graph = store.get_graph(analysis.id)
    graph.edges = [e for e in graph.edges if e.kind != "AUTHORIZED_BY"]
    with pytest.raises(ValueError, match="exactly one"):
        validate_graph(graph, current)


def test_newer_database_schema_is_not_modified(tmp_path):
    database = str(tmp_path / "future.sqlite3")
    store = Store(database)
    with store.connect() as db:
        db.execute("INSERT INTO schema_migrations VALUES (5, 'Future schema')")
    with pytest.raises(ValueError, match="newer"):
        Store(database)

