"""Auditable, domain-independent lexical signals; not semantic entailment."""
import ast
import re
from decimal import Decimal

# Small explicit vocabulary normalization. Unknown paraphrases still abstain.
PARAPHRASES = ((r"\belectronic[ -]mail\b|\be-mail\b", "email"), (r"\bexclusively\b", "only"), (r"\bprior to\b", "before"), (r"\bsubsequent to\b", "after"))
UNITS = {"second": 1, "minute": 60, "hour": 3600, "day": 86400, "week": 604800}
EXAMPLE = re.compile(r"\b(?:for example|walkthrough|sample only|illustrative|example only|not (?:a )?(?:selected|approved|chosen) policy|not a policy decision|for illustration|hypothetical)\b", re.I)
OPEN = re.compile(r"\b(?:remain\w*|still|left|not yet|to be)\b.*\b(?:unspecified|undecided|unclear|open|decided|determined)\b", re.I)


def normalize(text: str) -> str:
    for pattern, replacement in PARAPHRASES:
        text = re.sub(pattern, replacement, text, flags=re.I)
    return text.lower()


def quantities(text: str) -> set[tuple[str, str]]:
    """Time units normalize exactly; other named counts retain their unit.

    Inline expressions can expose a unit in a variable suffix. No expression is
    evaluated. Naked numeric constants are excluded to avoid unrelated IDs.
    """
    found = set()
    def add(number, unit):
        unit = unit.lower().rstrip("s")
        value = Decimal(str(number))
        found.add((str((value * UNITS.get(unit, 1)).normalize()), "second" if unit in UNITS else unit))
    for number, unit in re.findall(r"\b(\d+(?:\.\d+)?)\s*(seconds?|minutes?|hours?|days?|weeks?|attempts?|retries|items?|bytes?)\b", text, re.I):
        add(number, "retry" if unit.lower() == "retries" else unit)
    for expression in re.findall(r"`([^`]+)`", text):
        try:
            tree = ast.parse(expression, mode="eval").body
        except (SyntaxError, ValueError, RecursionError, MemoryError):
            continue
        if isinstance(tree, ast.Compare) and isinstance(tree.left, ast.Name):
            unit = tree.left.id.split("_")[-1].rstrip("s")
            if unit in UNITS:
                for rhs in tree.comparators:
                    if isinstance(rhs, ast.Constant) and type(rhs.value) in {int, float}:
                        add(rhs.value, unit)
    return found


def preserves_ambiguity(text: str) -> bool:
    # A clause explicitly retaining an open decision is not itself a resolution.
    # A further restrictive/value-bearing clause prevents suppression.
    if not OPEN.search(text):
        return False
    remainder = OPEN.sub("", text)
    return not quantities(text) and not re.search(r"`|\bonly\b|\b(?:before|after)\b", remainder, re.I)
