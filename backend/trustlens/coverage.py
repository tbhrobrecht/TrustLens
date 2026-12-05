"""Requirement coverage matrix and orphan generated decisions.

Computed from the persisted knowledge graph, never from new inference. Each
Requirement node becomes one row. Linked specification, code and tests are the
nodes reachable from it along trace edges, in the direction the work flows:

    Requirement <-DERIVED_FROM- Assumption -PROPAGATES_TO-> Spec/Code/Test
    Spec <-IMPLEMENTS- Code <-TESTS- Test, and X -PROPAGATES_TO-> Y

Most of these edges are hypotheses (cited by a candidate or proposed by
discovery); coverage is therefore *traced* coverage, not verified behaviour.

An orphan decision is a generated specification element that no approved
requirement authorizes: no assumption that derives from a requirement and whose
latest human decision is an approval propagates to it.
"""
from collections import deque
from typing import Literal

from .graph_models import GraphEdge, GraphNode, KnowledgeGraph
from .models import Analysis, ReviewStatus, StrictModel

VERDICT_RULE = ("Covered: the requirement traces to at least one specification element, one code artifact and one test. "
                "Partial: it traces to some but not all three. Not covered: it traces to none. "
                "Links are graph hypotheses, not verified behaviour.")
MAX_DEPTH = 8
LANES = {"SpecificationElement": "specification", "CodeArtifact": "code", "TestArtifact": "tests"}


class CoverageLink(StrictModel):
    node_id: str
    kind: Literal["SpecificationElement", "CodeArtifact", "TestArtifact"]
    label: str
    path: str | None = None
    start_line: int | None = None
    end_line: int | None = None
    provenance: str


class CoverageFinding(StrictModel):
    finding_id: str
    number: int
    title: str
    status: ReviewStatus


class CoverageRow(StrictModel):
    requirement_id: str
    granularity: Literal["clause", "file"]
    quote: str
    path: str | None = None
    start_line: int | None = None
    end_line: int | None = None
    authorship: str | None = None
    specification: list[CoverageLink]
    code: list[CoverageLink]
    tests: list[CoverageLink]
    findings: list[CoverageFinding]
    verdict: Literal["covered", "partial", "not_covered"]
    needs_review: bool
    missing: list[Literal["specification", "code", "tests"]]


class OrphanDecision(StrictModel):
    node_id: str
    label: str
    path: str | None = None
    start_line: int | None = None
    end_line: int | None = None
    findings: list[CoverageFinding]
    reason: str


class CoverageSummary(StrictModel):
    requirements: int
    covered: int
    partial: int
    not_covered: int
    needs_review: int
    orphans: int


class CoverageReport(StrictModel):
    analysis_id: str
    revision: str
    rule: str = VERDICT_RULE
    orphan_rule: str = "A generated specification element is orphaned when no approved assumption that derives from a requirement propagates to it."
    rows: list[CoverageRow]
    orphans: list[OrphanDecision]
    summary: CoverageSummary


def _is_file(node: GraphNode) -> bool:
    return node.attributes.get("structure_kind") == "file"


def _link(node: GraphNode, edge: GraphEdge) -> CoverageLink:
    ref = node.source
    return CoverageLink(node_id=node.id, kind=node.kind, label=node.label, provenance=edge.provenance,
                        path=ref.path if ref else None, start_line=ref.start_line if ref else None, end_line=ref.end_line if ref else None)


def _order(link: CoverageLink):
    return (link.path or "", link.start_line or 0, link.label)


def coverage(graph: KnowledgeGraph, analysis: Analysis) -> CoverageReport:
    nodes = {n.id: n for n in graph.nodes}
    numbers = {f.id: i + 1 for i, f in enumerate(analysis.findings)}
    titles = {f.id: f for f in analysis.findings}

    # Flow adjacency: node -> [(next node, edge)] following the trace direction.
    flow: dict[str, list[tuple[str, GraphEdge]]] = {}
    for edge in graph.edges:
        if edge.kind == "PROPAGATES_TO":
            flow.setdefault(edge.source, []).append((edge.target, edge))
        elif edge.kind in {"IMPLEMENTS", "TESTS", "DERIVED_FROM"}:
            flow.setdefault(edge.target, []).append((edge.source, edge))

    def finding_ref(node: GraphNode) -> CoverageFinding | None:
        finding = titles.get(node.finding_id or "")
        if finding is None:
            return None
        return CoverageFinding(finding_id=finding.id, number=numbers[finding.id], title=finding.title, status=finding.status)

    requirements = [n for n in graph.nodes if n.kind == "Requirement"]
    clause_paths = {n.source.path for n in requirements if n.source and not _is_file(n)}
    rows: list[CoverageRow] = []
    for requirement in requirements:
        is_file = _is_file(requirement)
        # A file row only stands in when the file has no clause-level rows.
        if is_file and requirement.source and requirement.source.path in clause_paths:
            continue
        lanes: dict[str, dict[str, CoverageLink]] = {"specification": {}, "code": {}, "tests": {}}
        findings: dict[str, CoverageFinding] = {}
        seen, queue = {requirement.id}, deque([(requirement.id, 0)])
        while queue:
            current, depth = queue.popleft()
            if depth >= MAX_DEPTH:
                continue
            for target, edge in flow.get(current, []):
                if target in seen or target not in nodes:
                    continue
                seen.add(target)
                node = nodes[target]
                if node.kind == "Requirement":
                    continue  # Never walk into another requirement's trace.
                if node.kind == "Assumption":
                    ref = finding_ref(node)
                    if ref:
                        findings[ref.finding_id] = ref
                elif node.kind in LANES:
                    lanes[LANES[node.kind]][node.id] = _link(node, edge)
                queue.append((target, depth + 1))
        present = {lane for lane, items in lanes.items() if items}
        verdict = "covered" if len(present) == 3 else "partial" if present else "not_covered"
        ref = requirement.source
        ordered_findings = sorted(findings.values(), key=lambda f: f.number)
        rows.append(CoverageRow(
            requirement_id=requirement.id, granularity="file" if is_file else "clause", quote=requirement.label,
            path=ref.path if ref else None, start_line=ref.start_line if ref else None, end_line=ref.end_line if ref else None,
            authorship=str(requirement.attributes["authorship"]) if "authorship" in requirement.attributes else None,
            specification=sorted(lanes["specification"].values(), key=_order), code=sorted(lanes["code"].values(), key=_order),
            tests=sorted(lanes["tests"].values(), key=_order), findings=ordered_findings, verdict=verdict,
            needs_review=any(f.status in {"pending", "clarify"} for f in ordered_findings),
            missing=[lane for lane in ("specification", "code", "tests") if lane not in present]))
    rows.sort(key=lambda r: (r.path or "", r.start_line or 0, r.quote))

    # Orphans: generated specification clauses without an approved, requirement-derived assumption.
    derived = {e.source for e in graph.edges if e.kind == "DERIVED_FROM" and nodes.get(e.target) and nodes[e.target].kind == "Requirement"}
    authorized = {e.source for e in graph.edges if e.kind == "AUTHORIZED_BY"}
    proposers: dict[str, list[GraphNode]] = {}
    for edge in graph.edges:
        source = nodes.get(edge.source)
        if edge.kind == "PROPAGATES_TO" and source and source.kind == "Assumption":
            proposers.setdefault(edge.target, []).append(source)
    orphans: list[OrphanDecision] = []
    for node in graph.nodes:
        if node.kind != "SpecificationElement" or _is_file(node):
            continue
        assumptions = proposers.get(node.id, [])
        if any(a.id in derived and a.id in authorized and a.review_status == "approved" for a in assumptions):
            continue
        refs = sorted({r.finding_id: r for r in map(finding_ref, assumptions) if r}.values(), key=lambda f: f.number)
        if not refs:
            reason = "No assumption or requirement traces to this generated decision."
        elif not any(a.id in derived for a in assumptions):
            reason = "Linked assumptions cite no requirement."
        elif all(r.status == "rejected" for r in refs):
            reason = "Every linked assumption was rejected by a reviewer."
        else:
            reason = "No linked assumption has been approved yet."
        ref = node.source
        orphans.append(OrphanDecision(node_id=node.id, label=node.label, findings=refs, reason=reason,
                                      path=ref.path if ref else None, start_line=ref.start_line if ref else None, end_line=ref.end_line if ref else None))
    orphans.sort(key=lambda o: (o.path or "", o.start_line or 0, o.label))
    summary = CoverageSummary(requirements=len(rows), covered=sum(r.verdict == "covered" for r in rows), partial=sum(r.verdict == "partial" for r in rows),
                              not_covered=sum(r.verdict == "not_covered" for r in rows), needs_review=sum(r.needs_review for r in rows), orphans=len(orphans))
    return CoverageReport(analysis_id=graph.analysis_id, revision=graph.revision, rows=rows, orphans=orphans, summary=summary)
