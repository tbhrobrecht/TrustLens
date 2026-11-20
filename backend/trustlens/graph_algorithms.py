"""LLM-independent adjacency traversal and interpretable promotion patterns."""
from collections import defaultdict, deque

from .graph_models import GraphPath, KnowledgeGraph, Promotion, PropagationReport, TraversalResult

PROPAGATION_EDGES = {"PROPAGATES_TO", "IMPLEMENTS", "TESTS"}
DEPENDENCY_EDGES = {"PROPAGATES_TO", "DERIVED_FROM", "INTRODUCES_ASSUMPTION", "IMPLEMENTS", "TESTS", "DEPENDS_ON", "REFERENCES"}
REVERSE_FLOW = {"DERIVED_FROM", "IMPLEMENTS", "TESTS", "DEPENDS_ON"}


def traverse(graph: KnowledgeGraph, start: str, direction: str = "downstream", max_depth: int = 12, max_nodes: int = 500, include_proposed: bool = False, edge_kinds: set[str] | None = None) -> TraversalResult:
    if direction not in {"upstream", "downstream"} or not 1 <= max_depth <= 20 or not 1 <= max_nodes <= 500:
        raise ValueError("Invalid traversal bounds or direction")
    if not any(n.id == start for n in graph.nodes):
        raise KeyError(start)
    adjacency = defaultdict(list)
    for edge in graph.edges:
        if edge.kind not in (edge_kinds if edge_kinds is not None else DEPENDENCY_EDGES):
            continue
        if edge.provenance == "llm_proposed" and not include_proposed:
            continue
        # Normalize dependency semantics to origin → dependent. Stored edge
        # directions retain their conventional meaning (code IMPLEMENTS spec).
        left, right = (edge.target, edge.source) if edge.kind in REVERSE_FLOW else (edge.source, edge.target)
        if direction == "upstream":
            left, right = right, left
        adjacency[left].append((right, edge))
    for outgoing in adjacency.values():
        outgoing.sort(key=lambda pair: (pair[0], pair[1].id))
    visited = {start}
    queue = deque([(start, [start], [], False)])
    paths = []
    truncated = False
    while queue:
        current, node_ids, edge_ids, uncertain = queue.popleft()
        for target, edge in adjacency[current]:
            if target in visited:
                continue
            if len(edge_ids) >= max_depth or len(visited) >= max_nodes:
                truncated = True
                continue
            visited.add(target)
            path = GraphPath(node_ids=node_ids + [target], edge_ids=edge_ids + [edge.id], depth=len(edge_ids) + 1, uncertain=uncertain or edge.verification == "hypothesis")
            paths.append(path)
            queue.append((target, path.node_ids, path.edge_ids, path.uncertain))
    return TraversalResult(start=start, direction=direction, paths=paths, truncated=truncated)


def promotion_patterns(graph: KnowledgeGraph, assumption_id: str, include_proposed: bool = False) -> list[Promotion]:
    """Match assumption → spec → code → asserting test, not arbitrary references.

    A generated assertion is expected behavior, never a measured passing test.
    Pattern joins enumerate at most 100 witnesses and deduplicate by terminal test.
    """
    nodes = {n.id: n for n in graph.nodes}
    assumption = nodes[assumption_id]
    if assumption.kind != "Assumption" or assumption.review_status not in {"pending", "clarify"}:
        return []
    outgoing = defaultdict(list)
    for edge in graph.edges:
        if edge.kind == "PROPAGATES_TO" and edge.provenance != "llm_proposed" and edge.rule in {"candidate_generated_decision_v1", "curated_demo_spec_code_v1", "curated_demo_code_assertion_v1"}:
            outgoing[edge.source].append(edge)
    promotions = []
    seen = set()
    for first in outgoing[assumption_id]:
        if nodes[first.target].kind != "SpecificationElement":
            continue
        for second in outgoing[first.target]:
            if nodes[second.target].kind != "CodeArtifact":
                continue
            for third in outgoing[second.target]:
                test = nodes[third.target]
                if test.kind != "TestArtifact" or test.attributes.get("structure_kind") != "assertion" or test.id in seen:
                    continue
                seen.add(test.id)
                path = GraphPath(node_ids=[assumption_id, first.target, second.target, third.target], edge_ids=[first.id, second.id, third.id], depth=3, uncertain=True)
                promotions.append(Promotion(rule="unresolved_policy_repeated_as_test_expectation_v1", finding_id=assumption.finding_id, path=path, evidence_ids=list(dict.fromkeys(eid for edge in (first, second, third) for eid in edge.evidence_ids)), explanation="An unresolved assumption is repeated in a specification, code anchor, and generated test assertion through explicit fixture annotations. This is potential promotion into expected behavior, not proof of human approval or a passing test."))
                if len(promotions) == 100:
                    return promotions
    # Automatic pattern uses discovered typed relations, not fixture text/rules:
    # assumption -> spec <- IMPLEMENTS code <- TESTS assertion.
    implementations, tests = defaultdict(list), defaultdict(list)
    candidate_edges = []
    for edge in graph.edges:
        if edge.provenance == "llm_proposed" and not include_proposed:
            continue
        if edge.kind == "IMPLEMENTS":
            implementations[edge.target].append(edge)
        elif edge.kind == "TESTS":
            tests[edge.target].append(edge)
        elif edge.source == assumption_id and edge.rule == "candidate_generated_decision_v1":
            candidate_edges.append(edge)
    for first in candidate_edges:
        if nodes[first.target].kind != "SpecificationElement":
            continue
        for implementation in implementations[first.target]:
            for test_edge in tests[implementation.source]:
                test = nodes[test_edge.source]
                if test.kind != "TestArtifact" or test.attributes.get("structure_kind") != "assertion" or not test.attributes.get("value_expectation") or test.id in seen:
                    continue
                seen.add(test.id)
                chain = (first, implementation, test_edge)
                promotions.append(Promotion(rule="automatic_unresolved_spec_code_assertion_v1", finding_id=assumption.finding_id, path=GraphPath(node_ids=[assumption_id, first.target, implementation.source, test.id], edge_ids=[e.id for e in chain], depth=3, uncertain=True), evidence_ids=list(dict.fromkeys(eid for edge in chain for eid in edge.evidence_ids)), explanation="An unresolved candidate links to a generated specification, a discovered implementation relation, and a test assertion targeting that code. Relationships remain hypotheses; source/syntax validation establishes neither authorization nor a passing test."))
                if len(promotions) >= 100:
                    return promotions
    return promotions


def propagation_report(graph: KnowledgeGraph, finding_id: str, include_proposed: bool = False) -> PropagationReport:
    assumption = next((n for n in graph.nodes if n.kind == "Assumption" and n.finding_id == finding_id), None)
    if assumption is None:
        raise KeyError(finding_id)
    traversal = traverse(graph, assumption.id, include_proposed=include_proposed, edge_kinds=PROPAGATION_EDGES)
    nodes = {n.id: n for n in graph.nodes}
    artifacts = sorted({nodes[p.node_ids[-1]].source.path for p in traversal.paths if nodes[p.node_ids[-1]].source})
    return PropagationReport(finding_id=finding_id, assumption_node_id=assumption.id, authorization=assumption.review_status, paths=traversal.paths, affected_artifacts=artifacts, max_depth=max((p.depth for p in traversal.paths), default=0), truncated=traversal.truncated, promotions=promotion_patterns(graph, assumption.id, include_proposed), clarification_question=f"Do you authorize this interpretation for revision {graph.revision[:12]}: {assumption.label}? If not, which alternative should replace it?")

