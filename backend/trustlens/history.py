"""Decision carry-over and suspect detection across reviews of one repository.

Modelled on suspect links in requirements tools: a prior human decision is only
offered again when the finding is recognisably the same. If its evidence is
byte-identical the decision is "carried" (a suggestion); if the evidence moved
or changed it is "suspect". Nothing here writes a decision: accepting a carried
decision is an explicit, separately recorded human action.
"""
import hashlib
import json
import re
from typing import Literal

from pydantic import BaseModel, Field

from .models import Analysis, Evidence, Finding

HistoryStatus = Literal["new", "carried", "suspect"]


class PriorDecision(BaseModel):
    analysis_id: str
    analysis_created_at: str
    revision: str
    branch: str
    finding_id: str
    decision_id: str
    action: Literal["approved", "rejected", "clarify"]
    reviewer: str
    note: str
    created_at: str


class EvidenceChange(BaseModel):
    kind: Literal["moved", "quote_changed", "added", "removed"]
    role: str
    path: str
    before: str | None = None
    after: str | None = None


class FindingHistory(BaseModel):
    finding_id: str
    status: HistoryStatus
    fingerprint: str
    evidence_hash: str
    prior: PriorDecision | None = None
    changes: list[EvidenceChange] = Field(default_factory=list)


class AnalysisHistory(BaseModel):
    analysis_id: str
    repository: str
    compared_analyses: int
    findings: list[FindingHistory]


class CarryOverRequest(BaseModel):
    reviewer: str = Field(min_length=1, max_length=100)
    note: str = Field(default="", max_length=500)


def _space(text: str) -> str:
    return re.sub(r"\s+", " ", text).strip()


def _digest(value) -> str:
    return hashlib.sha256(json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode()).hexdigest()


def identity(finding: Finding) -> str:
    """Looser match: same question about the same places, quotes may differ."""
    return _digest([_space(finding.title).lower(), finding.category, sorted({(e.role, e.path) for e in finding.evidence})])


def fingerprint(finding: Finding) -> str:
    """Stable across runs and line moves: title, category and normalized quotes."""
    return _digest([_space(finding.title).lower(), finding.category, sorted({(e.role, e.path, _space(e.quote)) for e in finding.evidence})])


def evidence_hash(finding: Finding) -> str:
    """Exact evidence: any changed line range or quote byte changes this hash."""
    return _digest(sorted((e.role, e.path, e.start_line, e.end_line, e.quote) for e in finding.evidence))


def _lines(e: Evidence) -> str:
    return f"L{e.start_line}" if e.start_line == e.end_line else f"L{e.start_line}-{e.end_line}"


def evidence_changes(before: list[Evidence], after: list[Evidence]) -> list[EvidenceChange]:
    old, new = list(before), list(after)
    changes: list[EvidenceChange] = []
    for exact in (True, False):
        for e in list(new):
            match = next((o for o in old if o.role == e.role and o.path == e.path and (o.quote == e.quote if exact else _space(o.quote) == _space(e.quote))), None)
            if match is None:
                continue
            old.remove(match); new.remove(e)
            if match.quote != e.quote:
                changes.append(EvidenceChange(kind="quote_changed", role=e.role, path=e.path, before=match.quote, after=e.quote))
            elif (match.start_line, match.end_line) != (e.start_line, e.end_line):
                changes.append(EvidenceChange(kind="moved", role=e.role, path=e.path, before=_lines(match), after=_lines(e)))
    for e in list(new):
        match = next((o for o in old if o.role == e.role and o.path == e.path), None)
        if match is not None:
            old.remove(match); new.remove(e)
            changes.append(EvidenceChange(kind="quote_changed", role=e.role, path=e.path, before=match.quote, after=e.quote))
    changes += [EvidenceChange(kind="added", role=e.role, path=e.path, after=_lines(e)) for e in new]
    changes += [EvidenceChange(kind="removed", role=o.role, path=o.path, before=_lines(o)) for o in old]
    return changes


def _prior(analysis: Analysis, finding: Finding) -> PriorDecision:
    d = finding.decisions[-1]
    return PriorDecision(analysis_id=analysis.id, analysis_created_at=analysis.created_at, revision=analysis.snapshot.revision, branch=analysis.snapshot.branch, finding_id=finding.id, decision_id=d.id, action=d.action, reviewer=d.reviewer, note=d.note, created_at=d.created_at)


def analysis_history(current: Analysis, earlier: list[Analysis]) -> AnalysisHistory:
    """`earlier` must be newest first. Only decided prior findings are considered."""
    entries = []
    for finding in current.findings:
        fp, eh, ident = fingerprint(finding), evidence_hash(finding), identity(finding)
        entry = FindingHistory(finding_id=finding.id, status="new", fingerprint=fp, evidence_hash=eh)
        # Prefer an exact fingerprint match in the most recent run; fall back to the
        # looser identity so a materially edited quote still surfaces as suspect.
        for matches in (lambda f: fingerprint(f) == fp, lambda f: identity(f) == ident):
            hit = next(((a, f) for a in earlier for f in a.findings if f.decisions and matches(f)), None)
            if hit is None:
                continue
            analysis, prior = hit
            same = evidence_hash(prior) == eh
            entry = FindingHistory(finding_id=finding.id, status="carried" if same else "suspect", fingerprint=fp, evidence_hash=eh, prior=_prior(analysis, prior), changes=[] if same else evidence_changes(prior.evidence, finding.evidence))
            break
        entries.append(entry)
    return AnalysisHistory(analysis_id=current.id, repository=current.snapshot.repository, compared_analyses=len(earlier), findings=entries)


def carry_note(prior: PriorDecision, note: str) -> str:
    head = f"Carried over prior decision {prior.decision_id} from analysis {prior.analysis_id} (revision {prior.revision[:12]}) by {prior.reviewer} on {prior.created_at[:10]}; evidence unchanged."
    body = f" Prior note: {prior.note}"
    extra = f" Reviewer note: {note.strip()}" if note.strip() else ""
    room = 2000 - len(head) - len(extra)
    if len(body) > room:
        body = body[: max(room - 1, 0)] + "…"
    return head + body + extra
