"""Requirement ambiguity smells: a deterministic, auditable lexicon lint.

The lexicon follows the language criteria of ISO/IEC/IEEE 29148 (subjective
language, ambiguous adverbs and adjectives, loopholes, open-ended and
non-verifiable terms, superlatives, comparatives, incomplete references) and the
requirements smells of Femmer et al., "Rapid quality assurance with Requirements
Smells" (JSS 2017). It is a heuristic: a hit marks wording a reviewer should
check, not a defect. Smells are linked to findings whose human-requirement
evidence cites the smelly line, because vague wording is what invites a
generator to fill the gap with its own assumption.
"""
import re
from dataclasses import dataclass

from pydantic import Field

from .models import Analysis, Artifact, StrictModel

LEXICON_SOURCE = "Heuristic lexicon after ISO/IEC/IEEE 29148 and Femmer et al. 2017"
MAX_SMELLS = 2000


@dataclass(frozen=True)
class SmellCategory:
    id: str
    label: str
    explanation: str
    terms: tuple[str, ...]


# Terms are regular-expression fragments matched case-insensitively on word
# boundaries. Longer phrases win over shorter overlapping ones ("as needed" over
# "needed"), so order inside a category does not matter.
CATEGORIES: tuple[SmellCategory, ...] = (
    SmellCategory("subjective", "subjective language", "Depends on the reader's judgement; state a measurable acceptance criterion.", (
        r"user[- ]friendly", r"easy to use", r"easy", r"easily", r"simple", r"simply", r"intuitive(?:ly)?", r"appropriate(?:ly)?",
        r"adequate(?:ly)?", r"reasonabl[ey]", r"suitabl[ey]", r"sufficient(?:ly)?", r"efficient(?:ly)?", r"flexibl[ey]", r"robust",
        r"seamless(?:ly)?", r"clean", r"nice", r"modern", r"state[- ]of[- ]the[- ]art", r"best practices?", r"properly", r"correctly",
        r"secure(?:ly)?", r"reliabl[ey]", r"convenient(?:ly)?", r"graceful(?:ly)?",
    )),
    SmellCategory("vague_performance", "unmeasured quality", "Names a quality without a number; give a threshold and unit.", (
        r"fast", r"quick(?:ly)?", r"responsive", r"scalable", r"high[- ]performance", r"performant", r"real[- ]time", r"lightweight",
        r"low latency", r"timely", r"promptly", r"immediately", r"instantly", r"in a timely manner",
    )),
    SmellCategory("vague_quantifier", "vague quantifier", "Leaves the amount open; specify an exact number, range or bound.", (
        r"some", r"several", r"many", r"few", r"various", r"a number of", r"numerous", r"a lot of", r"(?<!\bat\s)most", r"enough",
        r"as needed", r"as necessary", r"as required", r"as appropriate", r"as applicable", r"significant(?:ly)?", r"minimal",
        r"usually", r"normally", r"generally", r"typically", r"often", r"frequently", r"rarely", r"mostly", r"almost",
        r"periodically", r"regularly", r"large", r"recent(?:ly)?",
    )),
    SmellCategory("loophole", "loophole", "Lets the implementation opt out; say when the requirement applies and who decides.", (
        r"if possible", r"where possible", r"as far as possible", r"to the extent possible", r"where applicable", r"if applicable",
        r"if needed", r"if necessary", r"when necessary", r"where necessary", r"if feasible", r"where feasible", r"ideally",
        r"preferably", r"optionally", r"should try to", r"try to", r"attempt to",
    )),
    SmellCategory("open_ended", "open-ended list", "The list is not closed; enumerate every case that is in scope.", (
        r"etc\.?", r"and so on", r"and so forth", r"among others", r"including but not limited to", r"but not limited to",
        r"or similar", r"and the like", r"such as", r"e\.g\.", r"for instance",
    )),
    SmellCategory("superlative", "superlative", "Not verifiable without a reference point; state the target value.", (
        r"best", r"worst", r"optimal(?:ly)?", r"optimum", r"fastest", r"highest", r"lowest", r"maximi[sz]e", r"minimi[sz]e",
        r"as (?:fast|quickly|soon|much|little|few|many) as possible", r"perfect(?:ly)?",
    )),
    SmellCategory("comparative", "comparative without baseline", "Compares to nothing stated; name the baseline and the margin.", (
        r"better", r"faster", r"easier", r"quicker", r"smoother", r"cheaper", r"improved", r"more (?:efficient|secure|reliable|robust|flexible|user[- ]friendly|intuitive)",
        r"less (?:complex|error[- ]prone)",
    )),
    SmellCategory("and_or", "and/or", "Ambiguous conjunction; say whether one, the other, or both are required.", (
        r"and\s*/\s*or",
    )),
    SmellCategory("incomplete", "incomplete or undecided", "Explicitly left open; the generator will have to choose. Record the decision.", (
        r"TBD", r"TBC", r"TBA", r"to be (?:determined|decided|defined|confirmed|agreed|clarified|specified)", r"open questions?",
        r"unspecified", r"undecided", r"unclear", r"not (?:yet )?specified", r"not (?:yet )?decided", r"\?\?\?+", r"FIXME", r"TODO",
    )),
    SmellCategory("open_reference", "incomplete reference", "Points to a source that is not identified; cite the exact document and section.", (
        r"see above", r"see below", r"as (?:described|mentioned|stated|discussed|defined) (?:above|below|elsewhere|earlier|previously)",
        r"the (?:relevant|applicable|appropriate) (?:standards?|regulations?|policy|policies|guidelines?|laws?|rules?)",
        r"applicable (?:standards?|regulations?|laws?|rules?)", r"(?:company|corporate|internal) (?:policy|policies|guidelines?|standards?)",
        r"industry standards?", r"according to (?:the )?(?:spec|specification|standard)s?",
    )),
    SmellCategory("unbounded", "unbounded or absolute", "No limit is stated, or an absolute is not verifiable; set an explicit bound.", (
        r"unlimited", r"any number of", r"indefinitely", r"forever", r"at all times", r"without (?:any )?limits?",
        r"infinite(?:ly)?", r"100\s?%", r"all the time", r"as long as (?:needed|necessary|required)", r"arbitrary(?:ily)?",
    )),
)
BY_ID = {c.id: c for c in CATEGORIES}


def _compile(category: SmellCategory) -> re.Pattern:
    # Phrases tolerate any whitespace run; lookarounds keep terms from matching
    # inside longer words ("fast" in "breakfast").
    terms = "|".join(f"(?:{term.replace(' ', r'\s+')})" for term in category.terms)
    return re.compile(rf"(?<!\w)(?:{terms})(?!\w)", re.IGNORECASE)


PATTERNS = [(category, _compile(category)) for category in CATEGORIES]
FENCE = re.compile(r"^\s*(```|~~~)")


class RequirementSmell(StrictModel):
    id: str
    path: str
    line: int = Field(ge=1)
    column: int = Field(ge=1, description="1-based column of the first character")
    end_column: int = Field(ge=1, description="1-based column after the last character (SARIF convention)")
    term: str
    category: str
    label: str
    explanation: str
    page: int | None = None
    finding_ids: list[str] = Field(default_factory=list)


class SmellReport(StrictModel):
    source: str = LEXICON_SOURCE
    scanned_paths: list[str]
    smells: list[RequirementSmell]
    truncated: bool = False


def line_smells(text: str) -> list[tuple[int, int, str, SmellCategory]]:
    """Non-overlapping hits as (start, end, term, category); longest match wins at a position."""
    hits = [(m.start(), m.end(), m.group(0), category) for category, pattern in PATTERNS for m in pattern.finditer(text) if m.group(0).strip()]
    hits.sort(key=lambda h: (h[0], -(h[1] - h[0])))
    result, last_end = [], -1
    for hit in hits:
        if hit[0] >= last_end:
            result.append(hit)
            last_end = hit[1]
    return result


def _page(artifact: Artifact, line: int) -> int | None:
    return next((p.page for p in artifact.pages if p.start_line <= line <= p.end_line), None)


def requirement_artifacts(analysis: Analysis) -> list[Artifact]:
    """Requirements-kind files, the selected baseline, and any file cited as a human requirement."""
    wanted = {e.path for f in analysis.findings for e in f.evidence if e.role == "human_requirement"}
    if analysis.assessment:
        wanted.update(analysis.assessment.requirement_paths)
    return [a for a in analysis.snapshot.artifacts if a.kind == "requirements" or a.path in wanted]


def detect(analysis: Analysis, limit: int = MAX_SMELLS) -> SmellReport:
    artifacts = requirement_artifacts(analysis)
    cited = [(f.id, e) for f in analysis.findings for e in f.evidence if e.role == "human_requirement"]
    smells: list[RequirementSmell] = []
    truncated = False
    for artifact in artifacts:
        fenced = False
        for number, text in enumerate(artifact.content.splitlines(), start=1):
            if FENCE.match(text):
                fenced = not fenced
                continue
            if fenced:
                continue
            for start, end, term, category in line_smells(text):
                if len(smells) >= limit:
                    truncated = True
                    break
                findings = sorted({fid for fid, e in cited if e.path == artifact.path and e.start_line <= number <= e.end_line})
                smells.append(RequirementSmell(
                    id=f"{artifact.path}:{number}:{start + 1}", path=artifact.path, line=number, column=start + 1, end_column=end + 1,
                    term=term, category=category.id, label=category.label, explanation=category.explanation,
                    page=_page(artifact, number), finding_ids=findings,
                ))
    return SmellReport(scanned_paths=[a.path for a in artifacts], smells=smells, truncated=truncated)
