"""Bounded static Python parsing. Never import or execute repository code."""
import ast
from dataclasses import dataclass


@dataclass(frozen=True)
class Structure:
    key: str
    parent: str | None
    name: str
    kind: str
    start: int
    end: int


def extract_python(content: str, limit: int = 60) -> tuple[list[Structure], list[str]]:
    try:
        tree = ast.parse(content)
    except (SyntaxError, ValueError, RecursionError, MemoryError):
        return [], ["Python parsing failed; source retained without inferred structure."]
    structures: list[Structure] = []
    warnings = []
    # Explicit stack avoids recursion failures on deeply nested untrusted input.
    stack: list[tuple[ast.AST, str | None]] = [(tree, None)]
    while stack:
        node, parent = stack.pop()
        kind = None
        name = ""
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            kind, name = "function", node.name
        elif isinstance(node, ast.ClassDef):
            kind, name = "class", node.name
        elif isinstance(node, (ast.If, ast.Match)):
            kind, name = "branch", f"{type(node).__name__} at line {node.lineno}"
        elif isinstance(node, ast.Assert):
            kind, name = "assertion", f"assert at line {node.lineno}"
        if kind:
            if len(structures) >= limit:
                warnings.append(f"Python structure limit ({limit}) reached; structure graph is partial.")
                break
            key = f"{parent or 'module'}/{kind}:{name}:{node.lineno}"
            structures.append(Structure(key, parent, name, kind, node.lineno, node.end_lineno or node.lineno))
            parent = key
        stack.extend((child, parent) for child in reversed(list(ast.iter_child_nodes(node))))
    return structures, warnings

