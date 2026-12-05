from trustlens.coverage import coverage
from trustlens.graph_models import GraphEdge, GraphNode, KnowledgeGraph, SourceRef
from trustlens.models import Analysis, Evidence, Finding, Snapshot


def _demo(client):
    analysis = client.post("/api/analyses", json={"source": "demo"}).json()
    return analysis, {f["title"]: f["id"] for f in analysis["findings"]}


def test_demo_coverage_rows_trace_spec_code_and_tests(client):
    analysis, ids = _demo(client)
    response = client.get(f"/api/analyses/{analysis['id']}/coverage")
    assert response.status_code == 200
    body = response.json()
    assert "Covered:" in body["rule"] and "hypotheses" in body["rule"]
    rows = {r["start_line"]: r for r in body["rows"]}
    # The file-level requirements node is replaced by its three cited clauses.
    assert sorted(rows) == [4, 6, 9] and all(r["granularity"] == "clause" and r["path"] == "requirements.md" for r in rows.values())
    cancel = rows[4]
    assert cancel["quote"].startswith("Members can reserve a desk")
    assert cancel["verdict"] == "covered" and cancel["missing"] == []
    assert {f["finding_id"] for f in cancel["findings"]} == {ids["A 24-hour cancellation cutoff became policy"], ids["Generated test locks in the 24-hour cutoff"], ids["Late cancellations are refused with no override"]}
    assert ("generated/specification.md", 3) in {(l["path"], l["start_line"]) for l in cancel["specification"]}
    assert any(l["path"] == "src/bookings.py" for l in cancel["code"])
    assert any(l["path"] == "tests/test_bookings.py" for l in cancel["tests"])
    assert all(r["needs_review"] for r in rows.values())
    # Rows never borrow another requirement's findings.
    assert ids["A 24-hour cancellation cutoff became policy"] not in {f["finding_id"] for f in rows[6]["findings"]}
    assert body["summary"] == {"requirements": 3, "covered": 3, "partial": 0, "not_covered": 0, "needs_review": 3, "orphans": 6}


def test_orphan_decisions_follow_human_approval(client):
    analysis, ids = _demo(client)
    url = f"/api/analyses/{analysis['id']}"
    orphans = {(o["path"], o["start_line"]): o for o in client.get(url + "/coverage").json()["orphans"]}
    assert ("generated/specification.md", 3) in orphans
    assert orphans[("generated/specification.md", 3)]["reason"] == "No linked assumption has been approved yet."
    assert all(o["path"] != "generated/specification.md" or o["start_line"] != 1 for o in orphans.values()), "file nodes are not decisions"

    cutoff, email = ids["A 24-hour cancellation cutoff became policy"], ids["“Notify members” narrowed to email only"]
    client.post(f"{url}/findings/{cutoff}/decisions", json={"action": "approved", "reviewer": "Ana", "note": "Policy confirmed"})
    client.post(f"{url}/findings/{email}/decisions", json={"action": "rejected", "reviewer": "Ana", "note": "Also SMS"})
    body = client.get(url + "/coverage").json()
    orphans = {(o["path"], o["start_line"]): o for o in body["orphans"]}
    assert ("generated/specification.md", 3) not in orphans
    assert orphans[("generated/specification.md", 5)]["reason"] == "Every linked assumption was rejected by a reviewer."
    assert body["summary"]["orphans"] == 5
    row = next(r for r in body["rows"] if r["start_line"] == 4)
    assert next(f for f in row["findings"] if f["finding_id"] == cutoff)["status"] == "approved"

    # A later non-approval revokes authorization again.
    client.post(f"{url}/findings/{cutoff}/decisions", json={"action": "clarify", "reviewer": "Ana", "note": "Wait for PO"})
    assert ("generated/specification.md", 3) in {(o["path"], o["start_line"]) for o in client.get(url + "/coverage").json()["orphans"]}


def test_coverage_unknown_analysis_is_404(client):
    assert client.get("/api/analyses/missing/coverage").status_code == 404


def _ref(path, line):
    return SourceRef(path=path, revision="r1", start_line=line, end_line=line)


def _edge(i, kind, source, target, provenance="deterministic"):
    return GraphEdge(id=f"e{i}", kind=kind, source=source, target=target, provenance=provenance, verification="hypothesis", rule="test_rule", explanation="test", evidence_ids=["ev"])


def test_verdicts_partial_not_covered_and_file_rows():
    evidence = [Evidence(path="req.md", start_line=1, end_line=1, quote="R1", role="human_requirement"), Evidence(path="spec.md", start_line=2, end_line=2, quote="S", role="generated_decision")]
    finding = Finding(id="f1", title="Assumes X", category="policy", severity="low", rationale="r", alternatives=["a"], affected_artifacts=["spec.md"], impact="i", confidence=0.5, evidence=evidence)
    analysis = Analysis(id="a1", created_at="now", mode="static", model=None, findings=[finding],
                        snapshot=Snapshot(repository="repo", branch="main", revision="r1", source="local", scope="", artifacts=[], warnings=[]))
    nodes = [
        GraphNode(id="req1", kind="Requirement", label="R1", source=_ref("req.md", 1)),
        GraphNode(id="req2", kind="Requirement", label="R2", source=_ref("req.md", 2)),
        GraphNode(id="reqfile", kind="Requirement", label="req.md", source=_ref("req.md", 1), attributes={"structure_kind": "file"}),
        GraphNode(id="other", kind="Requirement", label="other.md", source=_ref("other.md", 1), attributes={"structure_kind": "file"}),
        GraphNode(id="asm", kind="Assumption", label="Assumes X", finding_id="f1", review_status="pending"),
        GraphNode(id="spec", kind="SpecificationElement", label="S", source=_ref("spec.md", 2)),
        GraphNode(id="lonely", kind="SpecificationElement", label="Unlinked rule", source=_ref("spec.md", 9)),
        GraphNode(id="code", kind="CodeArtifact", label="impl", source=_ref("app.py", 3)),
        GraphNode(id="test", kind="TestArtifact", label="test_impl", source=_ref("test_app.py", 4)),
    ]
    edges = [
        _edge(1, "DERIVED_FROM", "asm", "req1"),
        _edge(2, "PROPAGATES_TO", "asm", "spec"),
        _edge(3, "IMPLEMENTS", "code", "spec", "llm_proposed"),
        # Code shared by two requirements counts for both; req2 has no specification.
        _edge(4, "IMPLEMENTS", "code", "req2"),
        _edge(5, "TESTS", "test", "code"),
    ]
    report = coverage(KnowledgeGraph(analysis_id="a1", revision="r1", nodes=nodes, edges=edges), analysis)
    rows = {r.requirement_id: r for r in report.rows}
    assert set(rows) == {"req1", "req2", "other"}, "file row kept only when its file has no clause rows"
    assert rows["req1"].verdict == "covered" and rows["req1"].code[0].provenance == "llm_proposed"
    assert rows["req1"].needs_review and rows["req1"].findings[0].number == 1
    assert rows["req2"].verdict == "partial" and rows["req2"].missing == ["specification"] and not rows["req2"].findings
    assert rows["other"].verdict == "not_covered" and rows["other"].granularity == "file" and rows["other"].missing == ["specification", "code", "tests"]
    orphans = {o.node_id: o for o in report.orphans}
    assert orphans["lonely"].reason == "No assumption or requirement traces to this generated decision." and orphans["lonely"].findings == []
    assert orphans["spec"].reason == "No linked assumption has been approved yet."
    assert report.summary.model_dump() == {"requirements": 3, "covered": 1, "partial": 1, "not_covered": 1, "needs_review": 1, "orphans": 2}
