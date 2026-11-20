"""Deterministic referential, endpoint, source, and authorization consistency checks."""
from .graph_models import KnowledgeGraph
from .models import Analysis

ARTIFACTS = {"Requirement", "SpecificationElement", "CodeArtifact", "TestArtifact", "DocumentationArtifact"}
FLOW = {"SpecificationElement", "CodeArtifact", "TestArtifact", "DocumentationArtifact"}
ALLOWED = {
    "DERIVED_FROM": ({"Assumption"}, {"Requirement"}),
    "INTRODUCES_ASSUMPTION": ({"Requirement", "SpecificationElement"}, {"Assumption"}),
    "IMPLEMENTS": ({"CodeArtifact"}, {"Requirement", "SpecificationElement"}),
    "TESTS": ({"TestArtifact"}, {"CodeArtifact", "SpecificationElement"}),
    "SUPPORTS": ({"Evidence", "VerificationResult"}, ARTIFACTS | {"Assumption"}),
    "CONTRADICTS": ({"Evidence", "VerificationResult"}, ARTIFACTS | {"Assumption"}),
    "DEPENDS_ON": (FLOW, FLOW),
    "PROPAGATES_TO": ({"Assumption"} | FLOW, FLOW),
    "REFERENCES": (ARTIFACTS | {"HumanDecision"}, ARTIFACTS | {"Assumption", "Evidence"}),
    "AUTHORIZED_BY": ({"Assumption"}, {"HumanDecision"}),
}


def validate_graph(graph: KnowledgeGraph, analysis: Analysis, verifications=None) -> KnowledgeGraph:
    if graph.analysis_id != analysis.id or graph.revision != analysis.snapshot.revision:
        raise ValueError("Graph must belong to the analysis revision")
    nodes = {n.id: n for n in graph.nodes}
    findings = {f.id: f for f in analysis.findings}
    files = {a.path: a.content.splitlines() for a in analysis.snapshot.artifacts}
    observed = {r.result.id: r for r in verifications or []}
    if len(nodes) != len(graph.nodes) or len({e.id for e in graph.edges}) != len(graph.edges):
        raise ValueError("Duplicate graph identity")
    for node in graph.nodes:
        if node.finding_id is not None and node.finding_id not in findings:
            raise ValueError("Unknown finding context")
        if node.source:
            ref = node.source
            if ref.start_line < 1 or ref.end_line < ref.start_line or ref.revision != graph.revision or ref.path not in files or ref.end_line > len(files[ref.path]):
                raise ValueError("Graph source is outside the snapshot revision or line range")
        if node.kind == "Evidence":
            if not node.source or node.attributes.get("quote") != "\n".join(files[node.source.path][node.source.start_line - 1:node.source.end_line]):
                raise ValueError("Graph evidence must match exact snapshot lines")
        if node.kind == "Assumption":
            if not node.finding_id or node.review_status != findings[node.finding_id].status:
                raise ValueError("Graph authorization state disagrees with human decision history")
        if node.kind == "HumanDecision":
            decision = next((d for f in analysis.findings if f.id == node.finding_id for d in f.decisions if d.id == node.attributes.get("decision_id")), None)
            if decision is None or any(node.attributes.get(key) != value for key, value in {"action": decision.action, "reviewer": decision.reviewer, "note": decision.note, "created_at": decision.created_at, "revision": graph.revision}.items()):
                raise ValueError("Human decision must originate in persisted decision history")
        if node.kind == "VerificationResult":
            payload = node.attributes.get("attachment", {})
            record = observed.get(payload.get("result", {}).get("id"))
            if record is None or record.analysis_id != analysis.id or record.revision != graph.revision or record.finding_id != node.finding_id or payload != record.model_dump(mode="json") or node.source is not None:
                raise ValueError("Observed verification must originate in independent stored experiment results")
    for edge in graph.edges:
        if edge.source not in nodes or edge.target not in nodes:
            raise ValueError("Graph edge has a dangling endpoint")
        left, right = nodes[edge.source], nodes[edge.target]
        source_kinds, target_kinds = ALLOWED[edge.kind]
        if left.kind not in source_kinds or right.kind not in target_kinds:
            raise ValueError(f"Invalid {edge.kind} endpoint types")
        if left.kind == "VerificationResult" and (edge.kind != "SUPPORTS" or right.kind != "Assumption" or left.finding_id != right.finding_id or edge.provenance != "curated" or edge.verification != "hypothesis"):
            raise ValueError("Controlled observations cannot verify repository semantics or authorize findings")
        if any(e not in nodes or nodes[e].kind != "Evidence" for e in edge.evidence_ids):
            raise ValueError("Every relationship must cite existing Evidence nodes")
        anchors = [nodes[e].source for e in edge.evidence_ids]
        for endpoint in (left, right):
            ref = endpoint.source
            if ref and not any(a.path == ref.path and a.start_line <= ref.end_line and a.end_line >= ref.start_line for a in anchors):
                raise ValueError("Relationship evidence must cover each source endpoint")
        if edge.kind in {"DERIVED_FROM", "INTRODUCES_ASSUMPTION", "IMPLEMENTS", "TESTS", "DEPENDS_ON", "PROPAGATES_TO", "CONTRADICTS"} and edge.verification != "hypothesis":
            raise ValueError("Static semantic relationships remain hypotheses until an explicit edge-confirmation workflow exists")
        if edge.provenance == "llm_proposed" and edge.verification != "hypothesis":
            raise ValueError("LLM proposals cannot be verified relationships")
        if edge.verification == "human_confirmed" and edge.provenance != "human_confirmed":
            raise ValueError("Human confirmation cannot be inferred")
        if edge.provenance == "human_confirmed" and not (edge.kind == "AUTHORIZED_BY" or edge.kind == "REFERENCES" and left.kind == "HumanDecision" and right.finding_id == left.finding_id):
            raise ValueError("Human confirmation must originate in an explicit matching decision event")
        if edge.kind == "AUTHORIZED_BY":
            finding = findings.get(left.finding_id)
            if not finding or not finding.decisions or finding.status != "approved" or right.attributes.get("decision_id") != finding.decisions[-1].id:
                raise ValueError("Authorization must reference the latest explicit approval")
            if edge.provenance != "human_confirmed" or right.finding_id != left.finding_id:
                raise ValueError("Authorization context must match")
    for node in graph.nodes:
        if node.kind == "Assumption" and node.review_status == "approved":
            if sum(e.source == node.id and e.kind == "AUTHORIZED_BY" for e in graph.edges) != 1:
                raise ValueError("Approved assumptions require exactly one current authorization edge")
    return graph

