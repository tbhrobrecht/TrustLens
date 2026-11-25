"""Pure snapshot-to-graph pipeline. No network, model calls, or code execution."""
import hashlib

from .ast_analysis import extract_python
from .graph_models import GraphEdge, GraphNode, KnowledgeGraph, SourceRef
from .graph_validation import validate_graph
from .models import Analysis, Evidence
from .controlled_experiments import VerificationAttachment

BUILDER_VERSION = 5
# Explicit research fixture annotations, not inferred runtime dependencies. Each
# association is emitted only if all four exact source anchors exist in evidence.
DEMO_CHAINS = {
    "Reservations can be cancelled up to 24 hours before the start time.": (
        "    if reservation.starts_at - now < timedelta(hours=24):",
        '    assert cancellation_policy(hours_before=23) == "reject"',
    ),
    "Notifications are sent by email only.": (
        None,  # Original demo finding has no code citation: retain this gap.
        '    assert notification_channels() == ["email"]',
    ),
    "Cancelled reservations are permanently retained for reporting.": (
        "    return list(reservations)  # Preserve all history indefinitely",
        '    assert retention_days(status="cancelled") is None',
    ),
}


def build_graph(analysis: Analysis, verifications: list[VerificationAttachment] | None = None) -> KnowledgeGraph:
    snapshot = analysis.snapshot
    nodes: dict[str, GraphNode] = {}
    edges: dict[str, GraphEdge] = {}
    warnings = ["Semantic links are hypotheses. AST structure is not execution or proof of authorization."]
    structures_by_path: dict[str, list[GraphNode]] = {}
    file_nodes: dict[str, GraphNode] = {}

    def identity(kind: str, *parts: str) -> str:
        value = "\0".join((snapshot.repository, snapshot.revision, kind, *parts))
        return kind.lower() + "-" + hashlib.sha256(value.encode()).hexdigest()[:24]

    def source(path: str, start: int, end: int):
        return SourceRef(path=path, revision=snapshot.revision, start_line=start, end_line=end)

    def add_node(kind, key, label, ref=None, **kwargs):
        node = GraphNode(id=identity(kind, key), kind=kind, label=label, source=ref, **kwargs)
        nodes[node.id] = node
        return node

    def cite(path, start, end, quote):
        key = f"{path}:{start}:{end}"
        artifact = next(a for a in snapshot.artifacts if a.path == path)
        pages = [p.page for p in artifact.pages if p.start_line <= end and p.end_line >= start]
        page_label = f" · PDF p.{pages[0]}" + (f"–{pages[-1]}" if pages[-1] != pages[0] else "") if pages else ""
        return add_node("Evidence", key, f"{path}:L{start}–{end}{page_label}", source(path, start, end), attributes={"quote": quote, **({"pdf_pages": pages, "source_sha256": artifact.source_sha256} if pages else {})})

    def link(kind, left, right, evidence, rule, explanation, provenance="deterministic", verification="hypothesis", confidence=None, value_expectation=None):
        edge_id = identity("Edge", kind, left.id, right.id, rule)
        edges[edge_id] = GraphEdge(id=edge_id, kind=kind, source=left.id, target=right.id, evidence_ids=list(dict.fromkeys(e.id for e in evidence)), rule=rule, explanation=explanation, provenance=provenance, verification=verification, confidence=confidence, value_expectation=value_expectation)

    total_structures = 0
    for artifact in snapshot.artifacts:
        kind = {"requirements": "Requirement", "specification": "SpecificationElement", "code": "CodeArtifact", "test": "TestArtifact"}.get(artifact.kind, "DocumentationArtifact")
        lines = artifact.content.splitlines()
        file_node = add_node(kind, "file:" + artifact.path, artifact.path, source(artifact.path, 1, len(lines)) if lines else None, attributes={"structure_kind": "file", "classification": "filename_heuristic"})
        file_nodes[artifact.path] = file_node
        if artifact.media_type == "application/pdf":
            file_node.attributes.update({"source_format": "pdf", "source_sha256": artifact.source_sha256,
                                         "extraction_method": artifact.extraction_method,
                                         "pdf_pages": [p.model_dump() for p in artifact.pages],
                                         "classification": "document_name_heuristic_unverified"})
        structures_by_path[artifact.path] = []
        if not artifact.path.endswith(".py"):
            continue
        parsed, notices = extract_python(artifact.content, limit=min(60, max(0, 400 - total_structures)))
        warnings.extend(f"{artifact.path}: {notice}" for notice in notices)
        total_structures += len(parsed)
        parents = {}
        for item in parsed:
            # Syntax classification is observed; test-ness still follows fixture/file context.
            node_kind = "TestArtifact" if artifact.kind == "test" else "CodeArtifact"
            node = add_node(node_kind, f"{artifact.path}:{item.key}", item.name, source(artifact.path, item.start, item.end), attributes={"structure_kind": item.kind, "ast_extracted": True})
            if item.kind == "assertion":
                from .discovery import value_assertion
                node.attributes["value_expectation"] = value_assertion("\n".join(lines[item.start - 1:item.end]))
            parents[item.key] = node
            structures_by_path[artifact.path].append(node)
            anchor = cite(artifact.path, item.start, item.start, lines[item.start - 1])
            link("REFERENCES", parents.get(item.parent, file_node), node, [anchor], "python_ast_containment_v1", "Python AST directly contains this syntactic structure; no runtime dependency is asserted.", "observed", "observed")

    def target_for(evidence: Evidence):
        matching = [n for n in structures_by_path[evidence.path] if n.source.start_line <= evidence.start_line and n.source.end_line >= evidence.end_line]
        return min(matching, key=lambda n: (n.source.end_line - n.source.start_line, -n.source.start_line)) if matching else file_nodes[evidence.path]

    for finding in analysis.findings:
        # Content-based key avoids random finding UUIDs changing graph identity on rerun.
        assumption = add_node("Assumption", finding.title + "\0" + "\0".join(f"{e.path}:{e.start_line}:{e.quote}" for e in finding.evidence), finding.title, finding_id=finding.id, review_status=finding.status, attributes={"mode": analysis.mode, "impact_kind": "predicted", "confidence": finding.confidence})
        provenance = "llm_proposed" if analysis.mode in {"llm", "hybrid"} else "curated" if analysis.mode == "deterministic_demo" else "deterministic"
        citations = []
        spec_nodes = []
        supporting = []
        for evidence in finding.evidence:
            anchor = cite(evidence.path, evidence.start_line, evidence.end_line, evidence.quote)
            citations.append(anchor)
            if evidence.role == "human_requirement":
                requirement = add_node("Requirement", f"clause:{evidence.path}:{evidence.start_line}:{evidence.end_line}", evidence.quote, anchor.source, attributes={"authorship": "curated_demo" if analysis.mode == "deterministic_demo" else "input_declaration_unverified" if analysis.mode == "static" else "llm_proposed"})
                link("DERIVED_FROM", assumption, requirement, [anchor], "candidate_requirement_citation_v1", "The candidate cites this text as its human requirement; semantic interpretation and authorship remain reviewable.", provenance, confidence=finding.confidence)
            elif evidence.role == "generated_decision":
                spec = add_node("SpecificationElement", f"clause:{evidence.path}:{evidence.start_line}:{evidence.end_line}", evidence.quote, anchor.source)
                spec_nodes.append((spec, anchor, evidence))
                link("PROPAGATES_TO", assumption, spec, [anchor], "candidate_generated_decision_v1", "The candidate identifies this generated decision as a representation of the assumption.", provenance, confidence=finding.confidence)
            else:
                artifact_node = target_for(evidence)
                supporting.append((artifact_node, anchor, evidence))
                if artifact_node.kind != "Requirement":
                    link("PROPAGATES_TO", assumption, artifact_node, [anchor], "candidate_supporting_citation_v1", "This candidate cites the artifact as potential downstream context; this is not a verified semantic dependency.", provenance, confidence=finding.confidence)
            link("SUPPORTS", anchor, assumption, [anchor], "exact_candidate_citation_v1", "Exact quoted lines are attached to this hypothesis. Text existence does not prove its interpretation.", "observed", "observed")

        if analysis.mode == "deterministic_demo" and snapshot.source == "demo":
            for spec, spec_anchor, spec_evidence in spec_nodes:
                chain = DEMO_CHAINS.get(spec_evidence.quote)
                if not chain:
                    continue
                code_quote, test_quote = chain
                code = next((entry for entry in supporting if entry[0].kind == "CodeArtifact" and entry[2].quote == code_quote and entry[2].path == "src/bookings.py"), None)
                test = next((entry for entry in supporting if entry[0].kind == "TestArtifact" and entry[0].attributes.get("structure_kind") == "assertion" and entry[2].quote == test_quote and entry[2].path == "tests/test_bookings.py"), None)
                if code:
                    link("PROPAGATES_TO", spec, code[0], [spec_anchor, code[1]], "curated_demo_spec_code_v1", "Fixture annotation aligns this exact specification rule with this AST-located code anchor. Semantic correspondence remains a hypothesis.", "curated")
                    edges.pop(identity("Edge", "PROPAGATES_TO", assumption.id, code[0].id, "candidate_supporting_citation_v1"), None)
                if code and test:
                    link("PROPAGATES_TO", code[0], test[0], [code[1], test[1]], "curated_demo_code_assertion_v1", "Fixture annotation identifies the same policy in code and a generated assertion. The test's helper is unresolved; no execution or real call relationship is claimed.", "curated")
                    edges.pop(identity("Edge", "PROPAGATES_TO", assumption.id, test[0].id, "candidate_supporting_citation_v1"), None)
        for decision in finding.decisions:
            decision_node = add_node("HumanDecision", decision.id, f"{decision.reviewer}: {decision.action}", finding_id=finding.id, attributes={"decision_id": decision.id, "action": decision.action, "reviewer": decision.reviewer, "note": decision.note, "created_at": decision.created_at, "revision": snapshot.revision})
            link("REFERENCES", decision_node, assumption, citations, "persisted_human_decision_v1", "An explicit human decision event references this assumption and its original evidence.", "human_confirmed", "human_confirmed")
            if finding.status == "approved" and finding.decisions[-1].id == decision.id:
                link("AUTHORIZED_BY", assumption, decision_node, citations, "latest_explicit_approval_v1", "The latest persisted human action explicitly approves this assumption for this analysis revision.", "human_confirmed", "human_confirmed")

    if analysis.discovery_version:
        from .discovery import validate_relationships
        validate_relationships(analysis.relationships, snapshot)

        def resolve(anchor, kind):
            if kind == "SpecificationElement" or kind == "Requirement":
                return add_node(kind, f"clause:{anchor.path}:{anchor.start_line}:{anchor.end_line}", anchor.quote, source(anchor.path, anchor.start_line, anchor.end_line))
            matching = [n for n in structures_by_path[anchor.path] if n.kind == kind and n.source.start_line <= anchor.start_line and n.source.end_line >= anchor.end_line and n.attributes.get("structure_kind") == ("assertion" if kind == "TestArtifact" else "function")]
            return min(matching, key=lambda n: n.source.end_line - n.source.start_line) if matching else file_nodes[anchor.path]

        kinds = {"IMPLEMENTS": ("CodeArtifact", "SpecificationElement"), "TESTS": ("TestArtifact", "CodeArtifact")}
        for relation in analysis.relationships:
            left_kind, right_kind = kinds.get(relation.kind, (file_nodes[relation.source.path].kind, file_nodes[relation.target.path].kind))
            if relation.kind == "IMPLEMENTS" and next(a.kind for a in snapshot.artifacts if a.path == relation.target.path) == "requirements":
                right_kind = "Requirement"
            left, right = resolve(relation.source, left_kind), resolve(relation.target, right_kind)
            anchors = [cite(a.path, a.start_line, a.end_line, a.quote) for a in (relation.source, relation.target)]
            expectation = None
            if relation.kind == "TESTS":
                import ast
                from .discovery import value_assertion
                name = right.label
                aliases = {name}
                try:
                    module = ast.parse(next(a.content for a in snapshot.artifacts if a.path == relation.source.path))
                    aliases |= {alias.asname or alias.name for n in module.body if isinstance(n, ast.ImportFrom) for alias in n.names if alias.name == name}
                except (SyntaxError, ValueError, RecursionError, MemoryError):
                    pass
                expectation = any(value_assertion(relation.source.quote, alias) for alias in aliases)
            link(relation.kind, left, right, anchors, relation.rule, relation.explanation, "llm_proposed" if relation.origin == "llm_inferred" else "deterministic", confidence=relation.confidence, value_expectation=expectation)
        # Remove direct context shortcuts only when a discovered multi-hop chain
        # actually reaches the same node from a candidate's specification.
        flow = {}
        for edge in edges.values():
            if edge.kind in {"IMPLEMENTS", "TESTS"}:
                flow.setdefault(edge.target, set()).add(edge.source)
        for assumption in [n for n in nodes.values() if n.kind == "Assumption"]:
            starts = [e.target for e in edges.values() if e.source == assumption.id and e.rule == "candidate_generated_decision_v1"]
            reachable, stack = set(), list(starts)
            while stack:
                for target in flow.get(stack.pop(), set()):
                    if target not in reachable:
                        reachable.add(target); stack.append(target)
            for key, edge in list(edges.items()):
                if edge.source == assumption.id and edge.rule == "candidate_supporting_citation_v1" and edge.target in reachable:
                    del edges[key]
    for record in verifications or []:
        assumption = next((n for n in nodes.values() if n.kind == "Assumption" and n.finding_id == record.finding_id), None)
        if assumption is None or record.analysis_id != analysis.id or record.revision != snapshot.revision:
            raise ValueError("Verification attachment does not match analysis/finding/revision")
        observed = add_node("VerificationResult", record.result.id, record.result.experiment + ": controlled observations", finding_id=record.finding_id, attributes={"attachment": record.model_dump(mode="json"), "evidence_kind": "observed_controlled_execution", "mapping_provenance": "curated_fixture_correspondence"})
        finding = next(f for f in analysis.findings if f.id == record.finding_id)
        anchors = [cite(e.path, e.start_line, e.end_line, e.quote) for e in finding.evidence]
        link("SUPPORTS", observed, assumption, anchors, "controlled_fixture_correspondence_v1", "Observed differences in fixed first-party variants support investigating this explicitly mapped choice. The mapping is curated; neither repository behavior nor authorization is verified.", "curated")
    return validate_graph(KnowledgeGraph(analysis_id=analysis.id, revision=snapshot.revision, nodes=list(nodes.values()), edges=list(edges.values()), warnings=warnings), analysis, verifications)

