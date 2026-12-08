"""Auditable, domain-independent lexical signals; not semantic entailment."""
import ast
import re
from decimal import Decimal

# Small explicit vocabulary normalization. Unknown paraphrases still abstain.
PARAPHRASES = ((r"\belectronic[ -]mail\b|\be-mail\b", "email"), (r"\bexclusively\b", "only"), (r"\bprior to\b", "before"), (r"\bsubsequent to\b", "after"))
UNITS = {"second": 1, "minute": 60, "hour": 3600, "day": 86400, "week": 604800}
EXAMPLE = re.compile(r"\b(?:for example|walkthrough|sample only|illustrative|example only|not (?:a )?(?:selected|approved|chosen) policy|not a policy decision|for illustration|hypothetical)\b", re.I)
OPEN = re.compile(r"\b(?:remain\w*|still|left|not yet|to be)\b.*\b(?:unspecified|undecided|unclear|open|decided|determined)\b", re.I)
SMALL = dict(zip("zero one two three four five six seven eight nine ten eleven twelve thirteen fourteen fifteen sixteen seventeen eighteen nineteen".split(),range(20)))
TENS = dict(zip("twenty thirty forty fifty sixty seventy eighty ninety".split(),range(20,100,10)))
UNIT_PATTERN = r"seconds?|minutes?|hours?|days?|weeks?|attempts?|retries|items?|bytes?"
NUMBER_WORD = "|".join([*SMALL,*TENS,"hundred","and"])
WORD_AMOUNT = re.compile(r"\b((?:"+NUMBER_WORD+r")(?:[ -]+(?:"+NUMBER_WORD+r")){0,6})\s+("+UNIT_PATTERN+r")\b",re.I)


def word_number(text: str) -> int | None:
    """Conventional nonnegative integer words through 999; unknown grammar abstains."""
    words=text.lower().replace("-"," ").split()
    hundreds=0
    if len(words)>=2 and words[0] in SMALL and 1<=SMALL[words[0]]<=9 and words[1]=="hundred":
        hundreds=100*SMALL[words[0]]
        words=words[2:]
        if words and words[0]=="and":
            words=words[1:]
            if not words:
                return None
    if not words:
        return hundreds if hundreds else None
    if len(words)==1 and words[0] in SMALL:
        return hundreds+SMALL[words[0]]
    if len(words)==1 and words[0] in TENS:
        return hundreds+TENS[words[0]]
    if len(words)==2 and words[0] in TENS and words[1] in SMALL and 1<=SMALL[words[1]]<=9:
        return hundreds+TENS[words[0]]+SMALL[words[1]]
    return None


def normalize_amount_words(text: str) -> str:
    def replace(match):
        if re.search(r"\b(?:or|between|from|to|about|approximately|roughly)\s*$",text[:match.start()],re.I):
            return match.group()
        value=word_number(match.group(1))
        return str(value)+" "+match.group(2) if value is not None else match.group()
    return WORD_AMOUNT.sub(replace,text)


def singular(word: str) -> str:
    if len(word)>4 and word.endswith("ies"):
        return word[:-3]+"y"
    if word.endswith(("ches","shes","sses","xes","zes")):
        return word[:-2]
    if len(word)>3 and word.endswith("s") and not word.endswith(("ss","us","is")):
        return word[:-1]
    return word


def normalize(text: str) -> str:
    for pattern, replacement in PARAPHRASES:
        text = re.sub(pattern, replacement, text, flags=re.I)
    return text.lower()


def quantities(text: str) -> set[tuple[str, str]]:
    """Time units normalize exactly; other named counts retain their unit.

    Inline expressions can expose a unit in a variable suffix. No expression is
    evaluated. Naked numeric constants are excluded to avoid unrelated IDs.
    """
    text=normalize_amount_words(text)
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


# Words that turn a description into a policy: limits, exclusivity, irreversible or
# automatic actions, conditions and exclusions. Topic nouns (fee, fine) are excluded
# because restatements of a requirement use them too.
POLICY_CUE = re.compile(r"\b(?:only|exclusively|never|always|at most|at least|up to|no more than|maximum|minimum|capped|blocked|locked|rejected|deleted|purged|silently|automatically|by default|permanently|expires?|instead of|rather than|not to|not accepted|if|unless)\b", re.I)
MULTIPLES = {"once": "1", "twice": "2", "double": "x2", "triple": "x3", "half": "x0.5"}
LIST_MARKER = re.compile(r"^\s*(?:[-*+]|\d+[.)])\s+")


# Numbers that label or reference things rather than commit to a value: URLs, colours,
# dates and timestamps, versions, years, and cross-references ("Requirements 1.1, 1.2").
NOT_VALUES = re.compile(r"\b\d{4}-\d{2}-\d{2}(?:t[\d:.]+z?)?\b|https?://\S+|\b[a-z][\w.-]*:\d{2,5}\b|#[0-9a-f]{3,8}\b|\b\d{4}-\d{2}-\d{2}(?:t[\d:.]+z?)?\b|\bv?\d+\.\d+\.\d+\b|\b(?:19|20)\d{2}\b"
                        r"|\b(?:requirements?|req|reqs|propert(?:y|ies)|steps?|phases?|sections?|tasks?|stor(?:y|ies)|criteri(?:on|a)|figures?|tables?|examples?|scenarios?|cases?|tests?|versions?|iso|rfc|utf|sha|level|tier|milestone|sprint|issue|pr)\s*[-#]?\s*\d[\d.]*(?:\s*(?:,|and|or|-)\s*\d[\d.]*)*", re.I)
CONDITION = re.compile(r"\b(?:if|unless|when|whenever|while|where)\b", re.I)


def values(text: str) -> set[str]:
    """Every number a sentence commits to, unit-free: digits, clock times, number
    words and multiples. Comparing values (not units) tolerates "24 hours" vs "24 h"."""
    text = NOT_VALUES.sub(" ", LIST_MARKER.sub("", normalize(text)))
    found = set(re.findall(r"\b\d{1,2}:\d{2}\b", text))
    text = re.sub(r"\b\d{1,2}:\d{2}\b", " ", text)
    found |= {f"{Decimal(n).normalize():f}" for n in re.findall(r"(?<![\w.])\d+(?:\.\d+)?(?![\w.]*\d)", text)}
    for word in re.findall(r"[a-z]+", text):
        if word in SMALL:
            found.add(str(SMALL[word]))
        elif word in TENS:
            found.add(str(TENS[word]))
        elif word in MULTIPLES:
            found.add(MULTIPLES[word])
    return found


def policy_cues(text: str, human: bool = False) -> set[str]:
    """A specification's "if"/"unless" is one condition cue. On the requirement side any
    condition word covers it, so "if" is not new against a requirement written "WHEN ..."."""
    cues = {m.group().lower() for m in POLICY_CUE.finditer(normalize(text))}
    condition = CONDITION.search(text) if human else cues & {"if", "unless"}
    return (cues - {"if", "unless"}) | ({"if"} if condition else set())


def unit_values(text: str) -> set[str]:
    """Numbers that belong to a unit quantity ("21 days", "three weeks")."""
    text = normalize_amount_words(normalize(text))
    return {f"{Decimal(n).normalize():f}" for n in re.findall(r"\b(\d+(?:\.\d+)?)\s*(?:" + UNIT_PATTERN + r")\b", text, re.I)}
