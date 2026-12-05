"""Inter-reviewer agreement over persisted human decisions.

Decisions are append-only; each reviewer's *latest* action per finding is their
rating. Reviewer names are self-declared and unauthenticated, so this is pilot
agreement among session reviewers, not independent annotation.

Krippendorff's alpha (nominal) follows Krippendorff (2011), "Computing
Krippendorff's Alpha-Reliability": alpha = 1 - D_o / D_e computed from the
coincidence matrix of pairable values. Units with fewer than two ratings are
not pairable and are ignored, which handles missing ratings.
"""
from collections import Counter
from collections.abc import Hashable, Mapping, Sequence
from itertools import permutations

from .models import Analysis, ReviewStatus, StrictModel

LABEL = "Pilot agreement among self-declared reviewers, not independent annotation."
CATEGORIES = ("approved", "rejected", "clarify")


def krippendorff_alpha_nominal(units: Mapping[Hashable, Sequence[Hashable]]) -> float | None:
    """Nominal alpha. ``units`` maps each unit to the values it received (missing values omitted).

    Returns None when alpha is undefined: fewer than two pairable values, or no
    expected disagreement (every pairable value is the same category).
    """
    coincidence: Counter = Counter()
    for values in units.values():
        m = len(values)
        if m < 2:
            continue
        for c, k in permutations(values, 2):
            coincidence[(c, k)] += 1 / (m - 1)
    totals: Counter = Counter()
    for (c, _), weight in coincidence.items():
        totals[c] += weight
    n = sum(totals.values())
    if n < 2:
        return None
    observed = sum(w for (c, k), w in coincidence.items() if c != k)
    expected = n * n - sum(t * t for t in totals.values())
    if expected <= 1e-12:
        return None
    return 1 - (n - 1) * observed / expected


class Rating(StrictModel):
    reviewer: str
    action: ReviewStatus
    created_at: str
    note: str


class Disagreement(StrictModel):
    finding_id: str
    number: int
    title: str
    status: ReviewStatus
    ratings: list[Rating]


class AgreementReport(StrictModel):
    analysis_id: str
    metric: str = "krippendorff_alpha_nominal"
    label: str = LABEL
    categories: list[str] = list(CATEGORIES)
    alpha: float | None
    percent_agreement: float | None
    reviewers: list[str]
    rated_findings: int
    multi_reviewer_findings: int
    pairable_values: int
    disagreements: list[Disagreement]
    note: str


def agreement(analysis: Analysis) -> AgreementReport:
    names: dict[str, str] = {}
    units: dict[str, list[str]] = {}
    disagreements: list[Disagreement] = []
    agreeing_pairs = total_pairs = 0
    rated = 0
    for number, finding in enumerate(analysis.findings, start=1):
        latest: dict[str, Rating] = {}
        for decision in finding.decisions:  # Persisted in append order; later wins.
            key = decision.reviewer.strip().casefold()
            names.setdefault(key, decision.reviewer.strip())
            latest[key] = Rating(reviewer=names[key], action=decision.action, created_at=decision.created_at, note=decision.note)
        if not latest:
            continue
        rated += 1
        ratings = sorted(latest.values(), key=lambda r: r.reviewer.casefold())
        if len(ratings) < 2:
            continue
        units[finding.id] = [r.action for r in ratings]
        for i, left in enumerate(ratings):
            for right in ratings[i + 1:]:
                total_pairs += 1
                agreeing_pairs += left.action == right.action
        if len({r.action for r in ratings}) > 1:
            disagreements.append(Disagreement(finding_id=finding.id, number=number, title=finding.title, status=finding.status, ratings=ratings))
    alpha = krippendorff_alpha_nominal(units)
    pairable = sum(len(v) for v in units.values())
    if len(names) < 2:
        note = "Agreement needs at least two reviewers who decided on the same assumption."
    elif not units:
        note = "No assumption has decisions from two or more reviewers yet."
    elif alpha is None:
        note = "Alpha is undefined: every pairable rating uses the same action, so no disagreement is expected by chance."
    else:
        note = f"Nominal alpha over each reviewer's latest action on {len(units)} assumption{'s' if len(units) != 1 else ''}."
    return AgreementReport(analysis_id=analysis.id, alpha=None if alpha is None else round(alpha, 4),
                           percent_agreement=round(agreeing_pairs / total_pairs, 4) if total_pairs else None,
                           reviewers=sorted(names.values(), key=str.casefold), rated_findings=rated, multi_reviewer_findings=len(units),
                           pairable_values=pairable, disagreements=disagreements, note=note)
