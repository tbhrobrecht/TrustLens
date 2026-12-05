"""Scoping: group assumptions by the product area they affect.

Areas are inferred from the assumption's wording, its generated decision and the
files it touches, then reviewers can move an assumption to another area or create
their own. Inference is a keyword heuristic, labelled as such; a reviewer's choice
always wins and is kept in an append-only log.
"""
import hashlib
import re

from pydantic import Field, field_validator

from .models import Analysis, Finding, StrictModel, plain_text

# (id, label, keywords). Keywords match word starts, so "notif" matches "notification".
AREAS: list[tuple[str, str, tuple[str, ...]]] = [
    ("security", "Security & access", ("secur", "auth", "password", "token", "secret", "permission", "access", "login", "encrypt", "signature", "sign", "signer", "hmac", "csrf", "session", "key", "credential", "salt", "hash", "verify", "tamper")),
    ("customer", "Customer interface", ("notif", "email", "message", "member", "customer", "user", "display", "page", "screen", "sms", "channel", "inform", "ui")),
    ("data", "Data & privacy", ("retain", "retention", "store", "storage", "database", "history", "record", "delet", "personal", "privacy", "report", "persist", "archive", "serial")),
    ("rules", "Business rules", ("cancel", "cutoff", "deadline", "policy", "price", "fee", "shipping", "threshold", "quota", "limit", "discount", "booking", "reservation", "qualif", "eligib", "order", "refund", "hour", "override")),
    ("reliability", "Reliability & operations", ("fail", "retry", "timeout", "log", "error", "outage", "fallback", "utc", "timezone", "expire", "expir", "age", "clock", "drop")),
]
CATEGORY_FALLBACK = {"security": "security", "data": "data", "reliability": "reliability", "behavior": "customer", "policy": "rules"}
LABELS = {area: label for area, label, _ in AREAS}
PATTERNS = {area: re.compile(r"\b(?:" + "|".join(map(re.escape, words)) + r")", re.IGNORECASE) for area, _, words in AREAS}


ID_MAX = 128


def slug(label: str) -> str:
    # Unicode-aware: "日本語" and "Ελληνικά" keep distinct ids instead of collapsing to "other".
    return re.sub(r"[\W_]+", "-", label.casefold()).strip("-")[:40]


def normalize(label: str) -> str:
    return " ".join(label.casefold().split())


def resolve_area(label: str, known: dict[str, str]) -> tuple[str, str]:
    """Map a reviewer's label to an area id and display label.

    `known` maps normalized labels to area ids already in use. A label that names an
    existing area (built-in or human) joins it; a new label gets a slug, or a short
    hash when the slug is empty or already belongs to a different label.
    """
    key = normalize(label)
    if key in known:
        return known[key], label
    area = slug(label)
    taken = set(known.values())
    if not area or area in taken or area in LABELS:
        area = "area-" + hashlib.sha256(key.encode()).hexdigest()[:8]
    known[key] = area
    return area, label


class AreaRequest(StrictModel):
    label: str = Field(min_length=1, max_length=40)
    reviewer: str = Field(min_length=1, max_length=100)

    @field_validator("label", "reviewer")
    @classmethod
    def nonempty(cls, value: str, info) -> str:
        if not value.strip():
            raise ValueError("A non-empty area and reviewer are required")
        return plain_text(value.strip(), info=info)


class AreaRecord(AreaRequest):
    finding_id: str = Field(min_length=1, max_length=ID_MAX)


class AreaAssignment(StrictModel):
    finding_id: str
    area: str
    label: str
    origin: str  # "inferred" or "human"
    reason: str


class AreaSummary(StrictModel):
    id: str
    label: str
    count: int
    open: int


class AreaMap(StrictModel):
    areas: list[AreaSummary]
    assignments: list[AreaAssignment]


def infer(finding: Finding) -> AreaAssignment:
    decision = " ".join(e.quote for e in finding.evidence if e.role == "generated_decision")
    paths = " ".join(e.path for e in finding.evidence if e.role != "human_requirement")
    scores: dict[str, int] = {}
    hits: dict[str, set[str]] = {}
    for area, pattern in PATTERNS.items():
        for text, weight in ((finding.title, 3), (decision, 2), (paths, 2), (finding.rationale + " " + finding.impact, 1)):
            found = {m.group(0).lower() for m in pattern.finditer(text)}
            if found:
                scores[area] = scores.get(area, 0) + weight * len(found)
                hits.setdefault(area, set()).update(found)
    if scores:
        # Ties go to the category's natural area, then to the order above.
        fallback = CATEGORY_FALLBACK.get(finding.category)
        best = max(scores, key=lambda a: (scores[a], a == fallback, -list(LABELS).index(a)))
        words = ", ".join(sorted(hits[best])[:4])
        return AreaAssignment(finding_id=finding.id, area=best, label=LABELS[best], origin="inferred", reason=f"Inferred from wording: {words}.")
    area = CATEGORY_FALLBACK.get(finding.category, "rules")
    return AreaAssignment(finding_id=finding.id, area=area, label=LABELS[area], origin="inferred", reason=f"Inferred from its {finding.category} category.")


def area_map(analysis: Analysis, records: list[AreaRecord]) -> AreaMap:
    assigned = {f.id: infer(f) for f in analysis.findings}
    known = {normalize(label): area for area, label in LABELS.items()}
    display = dict(LABELS)
    for record in records:
        if record.finding_id in assigned:
            area, label = resolve_area(record.label, known)
            label = display.setdefault(area, label)
            assigned[record.finding_id] = AreaAssignment(finding_id=record.finding_id, area=area, label=label, origin="human", reason=f"Set by {record.reviewer}.")
    status = {f.id: f.status for f in analysis.findings}
    summary: dict[str, AreaSummary] = {}
    for item in assigned.values():
        entry = summary.setdefault(item.area, AreaSummary(id=item.area, label=item.label, count=0, open=0))
        entry.count += 1
        entry.open += status[item.finding_id] in {"pending", "clarify"}
    order = list(LABELS)
    areas = sorted(summary.values(), key=lambda a: (order.index(a.id) if a.id in order else len(order), a.label.lower()))
    return AreaMap(areas=areas, assignments=list(assigned.values()))
