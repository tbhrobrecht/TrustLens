"""Assumption-to-assumption dependencies and their recalculation after human decisions.

An assumption B depends on an upstream assumption A when B's generated decision only
makes sense if A holds. Two relations are distinguished:

* ``follows_from``: B is a direct consequence of A. Approving A authorizes B, so B is
  no longer an open assumption; rejecting A invalidates B.
* ``builds_on``: B adds its own choice on top of A. Approving A unblocks B, which
  still needs its own review; rejecting A invalidates B.

States are derived on every read from the append-only decision history and link
records, so a decision anywhere upstream is reflected everywhere downstream at once.
Nothing here edits a finding's own decision history.
"""
from typing import Literal

from pydantic import Field, field_validator

from .models import Analysis, Finding, ReviewStatus, StrictModel, plain_text

Relation = Literal["follows_from", "builds_on"]
ChainState = Literal["open", "blocked", "covered", "invalidated", "approved", "rejected", "clarify"]


class DependencyRequest(StrictModel):
    upstream_id: str = Field(min_length=1, max_length=128)
    downstream_id: str = Field(min_length=1, max_length=128)
    relation: Relation = "builds_on"
    action: Literal["add", "remove"] = "add"
    reviewer: str = Field(min_length=1, max_length=100)
    note: str = Field(default="", max_length=2000)

    @field_validator("reviewer")
    @classmethod
    def nonempty(cls, value: str, info) -> str:
        if not value.strip():
            raise ValueError("A reviewer name is required")
        return plain_text(value.strip(), info=info)


class AssumptionLink(StrictModel):
    id: str
    upstream_id: str
    downstream_id: str
    relation: Relation
    origin: Literal["curated", "inferred", "human"]
    explanation: str
    reviewer: str | None = None


class AssumptionState(StrictModel):
    finding_id: str
    state: ChainState
    still_assumption: bool
    reason: str
    because_of: list[str] = Field(default_factory=list)


class StateChange(StrictModel):
    finding_id: str
    before: ChainState
    after: ChainState


class AssumptionMap(StrictModel):
    links: list[AssumptionLink]
    states: list[AssumptionState]
    # For each undecided finding: what would change downstream if it were approved or rejected.
    impact: dict[str, dict[Literal["approved", "rejected"], list[StateChange]]]


# Explicit fixture annotations for the bundled demo, keyed by finding titles.
DEMO_LINKS: list[tuple[str, str, Relation, str]] = [
    ("A 24-hour cancellation cutoff became policy", "Generated test locks in the 24-hour cutoff", "follows_from",
     "The test only restates the cutoff. If the cutoff is approved the test is authorized; if it is rejected the test must change."),
    ("A 24-hour cancellation cutoff became policy", "Late cancellations are refused with no override", "builds_on",
     "Refusing late cancellations outright is a second choice made on top of the cutoff: an override or fee would also be possible."),
    ("“Notify members” narrowed to email only", "Failed email notifications are dropped silently", "builds_on",
     "Logging and ignoring delivery failures only arises because email is the single channel. It is still its own reliability choice."),
]


def link_id(upstream: str, downstream: str) -> str:
    return f"{upstream}->{downstream}"


def _generated(finding: Finding):
    return [e for e in finding.evidence if e.role == "generated_decision"]


def infer_links(analysis: Analysis) -> list[AssumptionLink]:
    """Curated demo links plus a narrow static rule for other analyses.

    Static rule: B builds on A when B cites, as supporting context, the exact lines A
    cites as its generated decision. A's decision is then part of B's basis.
    """
    by_title = {f.title: f for f in analysis.findings}
    links: list[AssumptionLink] = []
    if analysis.mode == "deterministic_demo":
        for up, down, relation, why in DEMO_LINKS:
            if up in by_title and down in by_title:
                a, b = by_title[up], by_title[down]
                links.append(AssumptionLink(id=link_id(a.id, b.id), upstream_id=a.id, downstream_id=b.id, relation=relation, origin="curated", explanation=why))
        return links
    for a in analysis.findings:
        decisions = {(e.path, e.start_line, e.end_line) for e in _generated(a)}
        for b in analysis.findings:
            if a.id == b.id:
                continue
            if any((e.path, e.start_line, e.end_line) in decisions for e in b.evidence if e.role == "supporting_context") and not creates_cycle(links, a.id, b.id):
                # Findings are visited in their stored order, so the later-inferred edge of a cycle is dropped deterministically.
                links.append(AssumptionLink(id=link_id(a.id, b.id), upstream_id=a.id, downstream_id=b.id, relation="builds_on", origin="inferred", explanation="This assumption cites the upstream assumption's generated decision as part of its own basis. Inferred from shared evidence; remove it if the choices are independent."))
    return links


def creates_cycle(links: list[AssumptionLink], upstream: str, downstream: str) -> bool:
    if upstream == downstream:
        return True
    children: dict[str, list[str]] = {}
    for link in links:
        children.setdefault(link.upstream_id, []).append(link.downstream_id)
    stack, seen = [downstream], set()
    while stack:
        node = stack.pop()
        if node == upstream:
            return True
        if node not in seen:
            seen.add(node)
            stack.extend(children.get(node, []))
    return False


def merge_links(inferred: list[AssumptionLink], records: list[DependencyRequest], finding_ids: set[str]) -> list[AssumptionLink]:
    """Apply human add/remove records, in order, over automatically proposed links."""
    links = {link.id: link for link in inferred if link.upstream_id in finding_ids and link.downstream_id in finding_ids}
    for record in records:
        key = link_id(record.upstream_id, record.downstream_id)
        if record.action == "remove":
            links.pop(key, None)
        elif record.upstream_id in finding_ids and record.downstream_id in finding_ids and not creates_cycle([v for k, v in links.items() if k != key], record.upstream_id, record.downstream_id):
            links[key] = AssumptionLink(id=key, upstream_id=record.upstream_id, downstream_id=record.downstream_id, relation=record.relation, origin="human", reviewer=record.reviewer, explanation=record.note.strip() or "Linked by a reviewer.")
    return list(links.values())


def recalculate(findings: list[Finding], links: list[AssumptionLink], overrides: dict[str, ReviewStatus] | None = None) -> dict[str, AssumptionState]:
    status = {f.id: (overrides or {}).get(f.id, f.status) for f in findings}
    upstream: dict[str, list[AssumptionLink]] = {}
    for link in links:
        upstream.setdefault(link.downstream_id, []).append(link)
    memo: dict[str, AssumptionState] = {}

    def resolve(fid: str, trail: frozenset[str]) -> AssumptionState:
        if fid in memo:
            return memo[fid]
        if fid in trail:  # Defensive: cycles are refused on write.
            return AssumptionState(finding_id=fid, state="open", still_assumption=True, reason="Circular dependency; review directly.")
        ups = [(link, resolve(link.upstream_id, trail | {fid})) for link in upstream.get(fid, [])]
        dead = [link.upstream_id for link, s in ups if s.state in {"rejected", "invalidated"}]
        waiting = [link.upstream_id for link, s in ups if s.state in {"open", "blocked", "clarify"}]
        authorizing = [link.upstream_id for link, s in ups if link.relation == "follows_from" and s.state in {"approved", "covered"}]
        own = status[fid]
        if own == "rejected":
            result = AssumptionState(finding_id=fid, state="rejected", still_assumption=False, reason="Rejected by a reviewer.")
        elif own == "approved" and dead:
            result = AssumptionState(finding_id=fid, state="invalidated", still_assumption=False, reason="Approved, but it rests on a rejected assumption. Re-review it after the rework.", because_of=dead)
        elif own == "approved":
            result = AssumptionState(finding_id=fid, state="approved", still_assumption=False, reason="Approved by a reviewer.")
        elif dead:
            result = AssumptionState(finding_id=fid, state="invalidated", still_assumption=False, reason="Built on a rejected assumption, so it no longer stands on its own. Rework the generated artifact instead of reviewing it.", because_of=dead)
        elif own == "clarify":
            result = AssumptionState(finding_id=fid, state="clarify", still_assumption=True, reason="Clarification requested.")
        elif waiting:
            result = AssumptionState(finding_id=fid, state="blocked", still_assumption=True, reason="Depends on an assumption that is still undecided. Decide that one first.", because_of=waiting)
        elif authorizing:
            result = AssumptionState(finding_id=fid, state="covered", still_assumption=False, reason="Follows directly from an approved assumption, so that approval authorizes it.", because_of=authorizing)
        elif ups:
            result = AssumptionState(finding_id=fid, state="open", still_assumption=True, reason="Everything it builds on is approved. It still adds its own choice, so it needs review.", because_of=[link.upstream_id for link, _ in ups])
        else:
            result = AssumptionState(finding_id=fid, state="open", still_assumption=True, reason="Needs review.")
        memo[fid] = result
        return result

    return {f.id: resolve(f.id, frozenset()) for f in findings}


def assumption_map(analysis: Analysis, records: list[DependencyRequest]) -> AssumptionMap:
    links = merge_links(infer_links(analysis), records, {f.id for f in analysis.findings})
    current = recalculate(analysis.findings, links)
    impact: dict[str, dict] = {}
    downstream = {link.upstream_id for link in links}
    for finding in analysis.findings:
        if finding.id not in downstream or finding.status in {"approved", "rejected"}:
            continue
        impact[finding.id] = {}
        for action in ("approved", "rejected"):
            projected = recalculate(analysis.findings, links, {finding.id: action})
            impact[finding.id][action] = [StateChange(finding_id=fid, before=current[fid].state, after=s.state) for fid, s in projected.items() if fid != finding.id and s.state != current[fid].state]
    return AssumptionMap(links=links, states=list(current.values()), impact=impact)
