"""Automatic static linking and narrow assumption discovery, without fixture maps.

No benchmark annotations, filesystem reads, network, imports, eval or execution.
Semantic equivalence is deliberately conservative: identical Python AST expression.
"""
import ast
import re
from dataclasses import dataclass

from .models import Candidate, DiscoveredRelationship, Evidence, Snapshot, SourceAnchor

DISCOVERY_VERSION = 1
AMBIGUITY = re.compile(r"\b(unspecified|undecided|unclear|tbd|open question|not specified|not decided)\b", re.I)
WORDS = re.compile(r"[a-zA-Z][a-zA-Z_]+")
STOP = {"the", "and", "for", "with", "when", "this", "that", "from", "uses", "use", "function", "human", "generated", "requirement", "specification", "unspecified", "not", "are", "is", "was", "must", "should"}


@dataclass
class Function:
    path: str
    name: str
    node: ast.FunctionDef | ast.AsyncFunctionDef
    anchor: SourceAnchor
    expressions: set[str]


def tokens(text: str) -> set[str]:
    return {part.rstrip("s") for word in WORDS.findall(text.lower()) for part in word.split("_") if len(part) > 2 and part not in STOP}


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


def markdown_lines(snapshot: Snapshot, kind: str):
    for artifact in snapshot.artifacts:
        if artifact.kind != kind:
            continue
        for number, line in enumerate(artifact.content.splitlines(), 1):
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
        named = [fn for fn in matching if re.search(r"\b" + re.escape(fn.name) + r"\b", spec.quote)]
        matching = named or matching
        if len(matching) > 1:
            warnings.append(f"{spec.path}:L{spec.start_line}: ambiguous expression-to-function match; no implementation link emitted.")
        if len(matching) == 1:
            relationships.append(DiscoveredRelationship(kind="IMPLEMENTS", source=matching[0].anchor, target=spec, origin="deterministic", rule="python_expression_match_v1", confidence=0.8, explanation="An inline specification expression has the identical Python AST as a return value or branch condition in this unique function. This is static correspondence, not proof of intent or runtime behavior."))

    # Resolve direct, explicit imports only. Name rebinding is conservatively
    # rejected across the entire module, including local stores and parameters.
    for path, tree in modules.items():
        if next(a.kind for a in snapshot.artifacts if a.path == path) != "test":
            continue
        imports = {}
        counts = {}
        for statement in tree.body:
            if isinstance(statement, ast.ImportFrom) and statement.module and statement.level == 0:
                module_path = statement.module.replace(".", "/")
                for alias in statement.names:
                    local = alias.asname or alias.name
                    counts[local] = counts.get(local, 0) + 1
                    targets = [f for f in functions if f.path in {module_path + ".py", module_path + "/__init__.py"} and f.name == alias.name]
                    if len(targets) == 1:
                        imports[local] = targets[0]
        rebound = {n.id for n in ast.walk(tree) if isinstance(n, ast.Name) and isinstance(n.ctx, ast.Store)} | {n.arg for n in ast.walk(tree) if isinstance(n, ast.arg)} | {n.name for n in ast.walk(tree) if isinstance(n, (ast.FunctionDef, ast.AsyncFunctionDef, ast.ClassDef))}
        rebound |= {alias.asname or alias.name.split(".")[0] for node in ast.walk(tree) if isinstance(node, ast.Import) for alias in node.names}
        rebound |= {alias.asname or alias.name for node in ast.walk(tree) if isinstance(node, ast.ImportFrom) and node not in tree.body for alias in node.names}
        for statement in ast.walk(tree):
            if not isinstance(statement, ast.Assert):
                continue
            for call in ast.walk(statement.test):
                if isinstance(call, ast.Call) and isinstance(call.func, ast.Name):
                    name = call.func.id
                    target = imports.get(name)
                    if target and name not in rebound and counts[name] == 1:
                        try:
                            source = anchor_for(snapshot, path, statement.lineno, statement.end_lineno)
                        except ValueError:
                            continue
                        relationships.append(DiscoveredRelationship(kind="TESTS", source=source, target=target.anchor, origin="deterministic", rule="python_import_assertion_call_v1", confidence=0.9, explanation="This assert expression directly calls the uniquely resolved imported function. Static call syntax is evidenced; test execution, passing, and semantic coverage are not established."))
    unique = {relationship_key(r): r for r in relationships}
    if len(unique) > 100:
        warnings.append("Static relationship limit reached; results are partial.")
    return list(unique.values())[:100], warnings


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
            if left.kind != "test" or right.kind != "code" or not any(n.lineno <= relation.source.start_line and n.end_lineno >= relation.source.end_line for n in assertions):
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
    """Narrow offline baseline: explicit ambiguity + aligned executable spec.

    This intentionally abstains on implicit ambiguities and unaligned prose.
    """
    requirements = list(markdown_lines(snapshot, "requirements"))
    candidates = []
    for relation in relationships:
        if relation.kind != "IMPLEMENTS" or relation.origin != "deterministic":
            continue
        scores = [(len(tokens(req.quote) & tokens(relation.target.quote)), req) for req in requirements]
        scores.sort(key=lambda x: -x[0])
        if not scores or scores[0][0] < 2 or len(scores) > 1 and scores[0][0] == scores[1][0]:
            continue
        requirement = scores[0][1]
        if not AMBIGUITY.search(requirement.quote):
            continue
        supporting = [relation.source] + [r.source for r in relationships if r.kind == "TESTS" and r.target == relation.source]
        evidence = [Evidence(**requirement.model_dump(), role="human_requirement"), Evidence(**relation.target.model_dump(), role="generated_decision"), *[Evidence(**a.model_dump(), role="supporting_context") for a in supporting[:10]]]
        candidates.append(Candidate(title=("Unresolved choice: " + relation.target.quote)[:160], category="behavior", severity="medium", rationale="The best lexical requirement match explicitly leaves a choice unresolved, while the generated specification selects an expression that appears in code. This narrow static rule raises a hypothesis; it does not establish absence of authorization elsewhere.", alternatives=["Ask the requirement owner to authorize this exact interpretation.", "Select a different expression after clarifying the unresolved requirement."], affected_artifacts=list(dict.fromkeys(a.path for a in [relation.target, *supporting])), impact="The selected expression may constrain behavior differently from another interpretation; no experiment was executed.", confidence=0.65, evidence=evidence))
    return candidates[:20]
