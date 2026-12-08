"""Automatic static linking and narrow assumption discovery, without fixture maps.

No benchmark annotations, filesystem reads, network, imports, eval or execution.
Semantic equivalence is deliberately conservative: identical Python AST expression.
"""
import ast
import re
from dataclasses import dataclass
from functools import lru_cache

from .models import Candidate, DiscoveredRelationship, Evidence, Snapshot, SourceAnchor
from .text_signals import EXAMPLE, normalize, normalize_amount_words, policy_cues, preserves_ambiguity, quantities, singular, unit_values, values

DISCOVERY_VERSION = 5
AMBIGUITY = re.compile(r"\b(unspecified|undecided|unclear|tbd|open questions?|not specified|not decided)\b", re.I)
NON_POLICY = re.compile(r"\b(example only|illustrative|not selected|not (?:a )?(?:chosen|approved|selected) policy|for illustration|hypothetical|could|might|e\.g\.)\b", re.I)
QUALIFIER = re.compile(r"\b(?:before|after|only|exclusively|via)\b", re.I)
TESTING_HEADING = re.compile(r"\b(?:test(?:s|ing)?|verification|quality assurance|coverage)\b", re.I)
WORDS = re.compile(r"[a-zA-Z][a-zA-Z_]+")
STOP = {"the", "and", "for", "with", "when", "this", "that", "from", "uses", "use", "function", "human", "generated", "requirement", "specification", "unspecified", "not", "are", "is", "was", "must", "should"}


@dataclass
class Function:
    path: str
    name: str
    node: ast.FunctionDef | ast.AsyncFunctionDef
    anchor: SourceAnchor
    expressions: set[str]


def _stem(word: str) -> str:
    word = singular(word)
    return re.sub(r"(?:ication|ify)$", "if", word)


@lru_cache(maxsize=8192)
def tokens(text: str) -> frozenset[str]:
    # Small morphological normalization, not a domain/benchmark lookup table.
    # Pure function of its input; cached because discovery compares every
    # specification line with every requirement line and function name.
    return frozenset(_stem(part) for word in WORDS.findall(normalize(text)) for part in word.split("_") if len(part) > 2 and part not in STOP)


def prose_matches(spec: str, fn: Function) -> bool:
    """Conservative prose/literal correspondence; never semantic equivalence.

    Require shared identifier vocabulary AND a literal return value in prose.
    No arbitrary expressions are evaluated, including constant expressions.
    """
    if not tokens(spec) & tokens(fn.name):
        return False
    body=list(fn.node.body)
    if body and isinstance(body[0],ast.Expr) and isinstance(body[0].value,ast.Constant) and isinstance(body[0].value.value,str):
        body=body[1:]
    returns = [n.value for n in body if isinstance(n, ast.Return)]
    if len(body) != 1 or len(returns) != 1:
        return False
    value = returns[0]
    if isinstance(value, ast.Constant) and isinstance(value.value, str):
        return bool(value.value.strip()) and bool(re.search(r"(?<!\w)" + re.escape(value.value) + r"(?!\w)", spec, re.I)) and bool(re.search(r"\b(?:use|uses|only|via|channel|return|returns)\b", spec, re.I))
    if isinstance(value,ast.Constant) and type(value.value) in {int,float}:
        # Exact literal correspondence plus two identifier words, never runtime
        # equivalence or proof of units. Spec quantities remain original evidence.
        numbers=re.findall(r"(?<![\w.])\d+(?:\.\d+)?(?![\w.])",normalize_amount_words(spec))
        from decimal import Decimal
        return bool(quantities(spec)) and len(tokens(spec)&tokens(fn.name))>=2 and any(Decimal(number)==Decimal(str(value.value)) for number in numbers)
    return False


def value_assertion(quote: str, target_name: str | None = None) -> bool:
    """A direct policy-call value expectation, excluding type/existence checks.

    Still not proof that the assertion distinguishes competing interpretations.
    """
    import textwrap
    try:
        tree = ast.parse(textwrap.dedent(quote))
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return False
    if len(tree.body) != 1 or not isinstance(tree.body[0], ast.Assert):
        return False
    test = tree.body[0].test
    excluded = {"isinstance", "hasattr", "callable", "all", "any", "bool", "type", "len"}
    def selected_call(node):
        return isinstance(node, ast.Call) and isinstance(node.func, (ast.Name, ast.Attribute)) and (node.func.id if isinstance(node.func, ast.Name) else node.func.attr) not in excluded and (target_name is None or (node.func.id if isinstance(node.func, ast.Name) else node.func.attr) == target_name)
    if isinstance(test, ast.Call):
        return selected_call(test)
    if isinstance(test, ast.UnaryOp) and isinstance(test.op, ast.Not):
        return selected_call(test.operand)
    if not isinstance(test, ast.Compare) or len(test.ops) != 1 or not selected_call(test.left):
        return False
    rhs = test.comparators[0]
    literal = isinstance(rhs, ast.Constant) and rhs.value is not None or isinstance(rhs, (ast.List, ast.Tuple)) and all(isinstance(n, ast.Constant) for n in rhs.elts)
    return literal and isinstance(test.ops[0], (ast.Eq, ast.Is, ast.Gt, ast.GtE, ast.Lt, ast.LtE))


def signature(node: ast.AST) -> str | None:
    try:
        return ast.dump(node, include_attributes=False)
    except (RecursionError, MemoryError):
        return None


def anchor_for(snapshot: Snapshot, path: str, start: int, end: int) -> SourceAnchor:
    content = next(a.content for a in snapshot.artifacts if a.path == path)
    return SourceAnchor(path=path, start_line=start, end_line=end, quote="\n".join(content.splitlines()[start - 1:end]))


def check_anchor(anchor: SourceAnchor, snapshot: Snapshot):
    file = next((a for a in snapshot.artifacts if a.path == anchor.path), None)
    if file is None or anchor.end_line < anchor.start_line or anchor.end_line > len(file.content.splitlines()):
        raise ValueError("Discovered relationship has an invalid source range")
    if anchor.quote != "\n".join(file.content.splitlines()[anchor.start_line - 1:anchor.end_line]):
        raise ValueError("Discovered relationship quote does not match snapshot")


def parse_modules(snapshot: Snapshot) -> tuple[dict[str, ast.Module], list[Function], list[str]]:
    modules, functions, warnings = {}, [], []
    for artifact in snapshot.artifacts:
        if not artifact.path.endswith(".py"):
            continue
        try:
            tree = ast.parse(artifact.content)
        except (SyntaxError, ValueError, RecursionError, MemoryError):
            warnings.append(f"{artifact.path}: static relationship parsing failed.")
            continue
        modules[artifact.path] = tree
        for node in tree.body:
            if not isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)) or artifact.kind == "test":
                continue
            if len(functions) == 200:
                warnings.append("Static function limit reached; relationship discovery is partial.")
                return modules, functions, warnings
            expressions = set()
            stack = list(node.body)
            while stack:
                current = stack.pop()
                if isinstance(current, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef, ast.Lambda)):
                    continue
                value = current.value if isinstance(current, ast.Return) else current.test if isinstance(current, ast.If) else None
                if value is not None:
                    value_signature = signature(value)
                    if value_signature:
                        expressions.add(value_signature)
                stack.extend(ast.iter_child_nodes(current))
            if len("\n".join(artifact.content.splitlines()[node.lineno - 1:node.end_lineno])) <= 8000:
                functions.append(Function(artifact.path, node.name, node, anchor_for(snapshot, artifact.path, node.lineno, node.end_lineno), expressions))
    return modules, functions, warnings


def markdown_lines(snapshot: Snapshot, kind: str, prose_only: bool = False):
    """Non-heading lines. With prose_only, also skip fenced code blocks and table
    separators: design documents use them for examples, not for stated decisions."""
    for artifact in snapshot.artifacts:
        if artifact.kind != kind:
            continue
        fenced = testing = False
        for number, line in enumerate(artifact.content.splitlines(), 1):
            if prose_only and not fenced and line.lstrip().startswith("#"):
                # Testing sections describe how the product is verified, not what it does.
                testing = bool(TESTING_HEADING.search(line))
            if prose_only and testing:
                continue
            if prose_only and line.lstrip().startswith(("```", "~~~")):
                fenced = not fenced
                continue
            if prose_only and (fenced or re.fullmatch(r"\s*\|?[\s:|-]+\|?\s*", line)):
                continue
            if line.strip() and not line.lstrip().startswith("#") and len(line) <= 8000:
                yield SourceAnchor(path=artifact.path, start_line=number, end_line=number, quote=line)


def discover_relationships(snapshot: Snapshot) -> tuple[list[DiscoveredRelationship], list[str]]:
    modules, functions, warnings = parse_modules(snapshot)
    relationships = []
    for spec in markdown_lines(snapshot, "specification"):
        expressions = []
        for text in re.findall(r"`([^`]+)`", spec.quote):
            try:
                expression = ast.parse(text, mode="eval").body
            except (SyntaxError, ValueError, RecursionError, MemoryError):
                continue
            if isinstance(expression, (ast.Compare, ast.BoolOp, ast.BinOp, ast.Constant, ast.List, ast.Dict, ast.Tuple)):
                expression_signature = signature(expression)
                if expression_signature:
                    expressions.append(expression_signature)
        matching = [fn for fn in functions if any(expr in fn.expressions for expr in expressions)]
        rule = "python_expression_match_v1"
        explanation = "An inline specification expression has the identical Python AST as a return value or branch condition in this unique function. This is static correspondence, not proof of intent or runtime behavior."
        if not expressions:
            matching = [fn for fn in functions if prose_matches(spec.quote, fn)]
            rule = "prose_identifier_literal_v2"
            explanation = "Prose shares function-identifier vocabulary and explicitly names its sole literal string return. This constrained lexical correspondence is a hypothesis, not general prose/code semantic equivalence."
        named = [fn for fn in matching if re.search(r"\b" + re.escape(fn.name) + r"\b", spec.quote)]
        matching = named or matching
        if len(matching) > 1:
            warnings.append(f"{spec.path}:L{spec.start_line}: ambiguous expression-to-function match; no implementation link emitted.")
        if len(matching) == 1:
            if not expressions and any(isinstance(n,ast.Return) and isinstance(n.value,ast.Constant) and type(n.value.value) in {int,float} for n in matching[0].node.body):
                rule="prose_identifier_numeric_v4"
                explanation="Specification prose and a unique literal-return function share at least two identifier words and an identical numeric literal. Units, intent, and runtime behavior remain unverified hypotheses."
            relationships.append(DiscoveredRelationship(kind="IMPLEMENTS", source=matching[0].anchor, target=spec, origin="deterministic", rule=rule, confidence=0.8 if expressions else 0.6, explanation=explanation))

    # Resolve explicit absolute/module imports without importing any source.
    for path, tree in modules.items():
        if next(a.kind for a in snapshot.artifacts if a.path == path) != "test":
            continue
        imports = {}
        counts = {}
        def bind(local, module_path, symbol=None):
            counts[local] = counts.get(local, 0) + 1
            for fn in functions:
                if fn.path in {module_path + ".py", module_path + "/__init__.py"} and (symbol is None or fn.name == symbol):
                    imports[local if symbol else local + "." + fn.name] = fn
        for statement in tree.body:
            if isinstance(statement, ast.ImportFrom) and statement.module and statement.level == 0:
                module_path = statement.module.replace(".", "/")
                for alias in statement.names:
                    local = alias.asname or alias.name
                    targets = [f for f in functions if f.path in {module_path + ".py", module_path + "/__init__.py"} and f.name == alias.name]
                    if len(targets) == 1:
                        bind(local, module_path, alias.name)
                    else:
                        bind(local, module_path + "/" + alias.name)
            elif isinstance(statement, ast.Import):
                for alias in statement.names:
                    bind(alias.asname or alias.name, alias.name.replace(".", "/"))
        rebound = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)} | {n.arg for n in ast.walk(tree) if isinstance(n, ast.arg)} | {n.name for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))}
        rebound |= {alias.asname or alias.name.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.Import) and node not in tree.body for alias in node.names}
        rebound |= {alias.asname or alias.name for node in ast.walk(tree) if isinstance(node, ast.ImportFrom) and node not in tree.body for alias in node.names}
        for statement in ast.walk(tree):
            if not isinstance(statement, ast.Assert):
                continue
            for call in ast.walk(statement.test):
                if isinstance(call, ast.Call):
                    name = call_name(call.func)
                    target = imports.get(name)
                    binding = next((key for key in counts if name == key or name.startswith(key + ".")), "")
                    mutated = any(isinstance(n, ast.Attribute) and isinstance(n.ctx, ast.Store) and call_name(n) == name for n in ast.walk(tree))
                    if target and name.split(".")[0] not in rebound and counts.get(binding) == 1 and not mutated:
                        try:
                            source = anchor_for(snapshot, path, statement.lineno, statement.end_lineno)
                        except ValueError:
                            continue
                        relationships.append(DiscoveredRelationship(kind="TESTS", source=source, target=target.anchor, origin="deterministic", rule="python_import_assertion_call_v1", confidence=0.9, explanation="This assert expression directly calls the uniquely resolved imported function. Static call syntax is evidenced; test execution, passing, and semantic coverage are not established."))
    unique = {relationship_key(r): r for r in relationships}
    if len(unique) > 100:
        warnings.append("Static relationship limit reached; results are partial.")
    return list(unique.values())[:100], warnings


def call_name(node: ast.AST) -> str:
    parts = []
    while isinstance(node, ast.Attribute):
        parts.append(node.attr)
        node = node.value
    return ".".join([node.id, *reversed(parts)]) if isinstance(node, ast.Name) else ""


def relationship_key(r: DiscoveredRelationship) -> tuple:
    return r.kind, r.source.path, r.source.start_line, r.source.end_line, r.target.path, r.target.start_line, r.target.end_line


def validate_relationships(relationships: list[DiscoveredRelationship], snapshot: Snapshot) -> list[DiscoveredRelationship]:
    files = {a.path: a for a in snapshot.artifacts}
    modules, functions, _ = parse_modules(snapshot)
    for relation in relationships:
        for anchor in (relation.source, relation.target):
            check_anchor(anchor, snapshot)
        left, right = files[relation.source.path], files[relation.target.path]
        if relation.kind == "IMPLEMENTS":
            if left.kind != "code" or right.kind not in {"requirements", "specification"} or not any(f.path == left.path and f.node.lineno <= relation.source.start_line and f.node.end_lineno >= relation.source.end_line for f in functions):
                raise ValueError("Implementation proposals require code-function and requirement/specification endpoints")
        elif relation.kind == "TESTS":
            assertions = [n for n in ast.walk(modules.get(left.path, ast.Module(body=[], type_ignores=[]))) if isinstance(n, ast.Assert)]
            if left.kind != "test" or right.kind != "code" or not any(n.lineno <= relation.source.start_line and n.end_lineno >= relation.source.end_line for n in assertions) or not any(f.path == right.path and f.node.lineno <= relation.target.start_line and f.node.end_lineno >= relation.target.end_line for f in functions):
                raise ValueError("Test proposals require an AST assertion and a code endpoint")
        elif relation.kind == "PROPAGATES_TO":
            if left.kind not in {"specification", "code"} or right.kind not in {"code", "test", "other"}:
                raise ValueError("Invalid semantic propagation endpoint types")
    return relationships


def validate_promotion_proposals(promotions, snapshot: Snapshot):
    modules, _, _ = parse_modules(snapshot)
    files = {a.path: a for a in snapshot.artifacts}
    for promotion in promotions:
        check_anchor(promotion.specification, snapshot)
        check_anchor(promotion.test, snapshot)
        if files[promotion.specification.path].kind != "specification" or files[promotion.test.path].kind != "test":
            raise ValueError("Semantic promotion must cite a specification and test")
        tree = modules.get(promotion.test.path)
        if tree is None or not any(isinstance(n, ast.Assert) and n.lineno <= promotion.test.start_line and n.end_lineno >= promotion.test.end_line for n in ast.walk(tree)):
            raise ValueError("Semantic promotion test evidence must locate an AST assertion")


def discover_assumptions(snapshot: Snapshot, relationships: list[DiscoveredRelationship]) -> list[Candidate]:
    """Find specification choices independently of implementation agreement.

    Explicit unresolved requirements or newly introduced restrictive qualifiers
    are reviewable signals, never proof of missing authorization.
    """
    requirements = [(tokens(req.quote), req) for req in markdown_lines(snapshot, "requirements", prose_only=True)]
    # Signals of each requirement line, computed once rather than per specification line.
    signals = {id(req): (frozenset(m.group().lower() for m in QUALIFIER.finditer(normalize(req.quote))), quantities(req.quote), values(req.quote), policy_cues(req.quote, human=True)) for _, req in requirements}
    open_lines = [req for _, req in requirements if AMBIGUITY.search(req.quote)]
    all_values = set().union(*(sig[2] for sig in signals.values()))
    candidates = []
    by_values: dict[tuple, Candidate] = {}
    for spec in markdown_lines(snapshot, "specification", prose_only=True):
        if NON_POLICY.search(spec.quote) or EXAMPLE.search(spec.quote) or preserves_ambiguity(spec.quote):
            continue
        spec_tokens = tokens(spec.quote)
        scores = [(len(req_tokens & spec_tokens), req) for req_tokens, req in requirements]
        scores.sort(key=lambda x: -x[0])
        if not scores:
            continue
        best = scores[0][0]
        # Compare against every requirement line that shares vocabulary with the
        # specification line; a value or cue counts as new only if none of them has it.
        relevant = [req for score, req in scores if score >= 1 and score >= best - 1] if best else []
        qualifiers = {m.group().lower() for m in QUALIFIER.finditer(normalize(spec.quote))}
        human = [signals[id(req)] for req in relevant]
        introduced = qualifiers - set().union(*(h[0] for h in human))
        selected_quantities = quantities(spec.quote)
        novel_quantities = selected_quantities - set().union(*(h[1] for h in human))
        # Distinctive numbers (404, 2000, 0.25) restate the requirements if any line has them;
        # small ones are compared only with related lines, since "2" or "30" recur by chance.
        novel_values = {v for v in values(spec.quote) - set().union(*(h[2] for h in human)) if len(v) < 3 or v not in all_values}
        if selected_quantities and not novel_quantities:
            # "21 days" restates "three weeks": unit-equivalent amounts are not new values.
            novel_values -= unit_values(spec.quote)
        new_cues = policy_cues(spec.quote) - set().union(*(h[3] for h in human))
        unique = best >= 2 and not (len(scores) > 1 and scores[1][0] == best)
        explicit = unique and bool(AMBIGUITY.search(scores[0][1].quote))
        if not (explicit or introduced or novel_quantities or novel_values or new_cues):
            continue
        if relevant:
            # Prefer a related line that leaves the choice open, then the closest line.
            requirement = next((req for req in relevant if AMBIGUITY.search(req.quote)), relevant[0])
        elif open_lines and (novel_values or new_cues):
            # No requirement line covers this topic; cite where the requirements list open questions.
            requirement = open_lines[0]
        else:
            continue
        explicit = explicit or bool(AMBIGUITY.search(requirement.quote))
        key = (spec.path, frozenset(novel_values))
        if novel_values and key in by_values:
            # Another line of the same file restating the same numbers is the same decision.
            earlier = by_values[key]
            if len(earlier.evidence) < 12:
                earlier.evidence.append(Evidence(**spec.model_dump(), role="supporting_context"))
            continue
        implementations = [r.source for r in relationships if r.kind == "IMPLEMENTS" and r.target == spec]
        supporting = implementations + [r.source for r in relationships if r.kind == "TESTS" and r.target in implementations]
        evidence = [Evidence(**requirement.model_dump(), role="human_requirement"), Evidence(**spec.model_dump(), role="generated_decision"), *[Evidence(**a.model_dump(), role="supporting_context") for a in supporting[:10]]]
        added = [*(f"value {v}" for v in sorted(novel_values)), *(f"“{c}”" for c in sorted(new_cues | introduced))]
        reason = ("The linked requirement explicitly leaves this choice open. " if explicit else "") + ("The specification adds " + ", ".join(added) + ", which no related requirement line states." if added else "")
        if not relevant:
            reason += " No requirement line covers this topic."
        candidate = Candidate(title=("Unresolved choice: " + spec.quote)[:160], category="behavior", severity="medium", rationale=reason + " This lexical rule raises a hypothesis; it does not establish absence of authorization elsewhere. Code agreement is not required to identify a specification decision.", alternatives=["Ask the requirement owner to authorize this exact interpretation.", "Select a different interpretation after clarifying the requirement."], affected_artifacts=list(dict.fromkeys(a.path for a in [spec, *supporting])), impact="The selected interpretation may constrain behavior differently from another choice; no experiment was executed.", confidence=0.65 if explicit else 0.5, evidence=evidence)
        candidates.append(candidate)
        if novel_values:
            by_values[key] = candidate
    return candidates[:20]
