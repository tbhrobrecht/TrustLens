"""Blinded, offline annotation packets and exact-unit reviewer agreement.

Packets read detector inputs only, never annotations or predictions. Reviewers
must work independently before seeing model output or provisional labels.
"""
import argparse
import ast
import hashlib
import json
from pathlib import Path
from typing import Literal

from pydantic import StrictBool

from .benchmark_inputs import INPUT_ROOT, list_benchmarks, load_benchmark
from .config import ROOT, Settings
from .evaluation import input_fingerprint, metrics
from .models import AnalysisRequest, StrictModel


class ReviewIdentity(StrictModel):
    reviewer: str
    independent_of_detector_author: StrictBool
    completed: StrictBool


class ReviewRow(StrictModel):
    id: str
    input_revision: str
    assumptions: list[str]
    relationships: list[tuple[Literal["IMPLEMENTS", "TESTS", "PROPAGATES_TO"], str, str]]
    promotions: list[tuple[str, str]]
    rationale: str
    uncertainties: list[str]


class AnnotationReview(StrictModel):
    version: int
    annotation_status: str
    input_sha256: dict[str, str]
    review: ReviewIdentity
    scenarios: list[ReviewRow]
    adjudication: dict | None = None


def make_packet(root: Path, output: Path, settings: Settings) -> dict:
    if output.exists() and any(output.iterdir()):
        raise ValueError("Use a new empty packet directory; existing reviewer work must not be overwritten")
    output.mkdir(parents=True, exist_ok=True)
    rows = []
    for entry in list_benchmarks(root):
        snapshot = load_benchmark(AnalysisRequest(source="benchmark", benchmark_id=entry["id"]), settings, root)
        lines = [f"# Scenario {entry['id']}", "", "Read all selected requirements before labeling. Do not run repository code.", ""]
        for artifact in snapshot.artifacts:
            lines.extend([f"## {artifact.path} ({artifact.kind})", "", "```text", *[f"{i}: {line}" for i, line in enumerate(artifact.content.splitlines(), 1)], "```", ""])
        (output / (entry["id"] + ".md")).write_text("\n".join(lines), encoding="utf-8")
        rows.append({"id": entry["id"], "input_revision": snapshot.revision, "assumptions": [], "relationships": [], "promotions": [], "rationale": "", "uncertainties": []})
    template = {"version": 2, "annotation_status": "pending_independent_review", "input_sha256": input_fingerprint(root), "review": {"reviewer": "", "independent_of_detector_author": False, "completed": False}, "scenarios": rows}
    (output / "labels.template.json").write_text(json.dumps(template, indent=2) + "\n", encoding="utf-8")
    return template


def validate_review(labels: dict, root: Path, allow_uncertainties=False):
    """Check review completeness, revision binding and source ranges, not truth."""
    AnnotationReview.model_validate(labels)
    expected = {entry["id"] for entry in list_benchmarks(root)}
    rows = labels["scenarios"]
    if {r["id"] for r in rows} != expected or len(rows) != len(expected):
        raise ValueError("Review must cover every scenario exactly once")
    if labels.get("input_sha256") != input_fingerprint(root):
        raise ValueError("Review input hashes do not match")
    for row in rows:
        if not row.get("rationale", "").strip() or row.get("uncertainties") and not allow_uncertainties:
            raise ValueError("Each scenario needs a rationale and resolved uncertainties before scoring")
        if any(not note.strip() for note in row.get("uncertainties",[])):
            raise ValueError("Uncertainty notes must be nonblank")
        snapshot = load_benchmark(AnalysisRequest(source="benchmark", benchmark_id=row["id"]), Settings(_env_file=None), root)
        if row.get("input_revision") != snapshot.revision:
            raise ValueError("Review revision mismatch")
        files = {a.path: a for a in snapshot.artifacts}
        for task in ("assumptions", "relationships", "promotions"):
            if len({json.dumps(unit, sort_keys=True) for unit in row[task]}) != len(row[task]):
                raise ValueError("Review label units must not be duplicated")
        def anchor(value, kinds, syntax=None):
            try:
                path, start, end = value.rsplit(":", 2)
                start, end = int(start), int(end)
            except (ValueError, AttributeError) as exc:
                raise ValueError("Review anchor must be path:start:end") from exc
            artifact = files.get(path)  # noqa: B023 - closure is only called within this iteration
            if artifact is None or artifact.kind not in kinds or not 1 <= start <= end <= len(artifact.content.splitlines()):
                raise ValueError("Review anchor has invalid range or artifact kind")
            if syntax and path.endswith(".py"):
                try:
                    tree = ast.parse(artifact.content)
                except (SyntaxError, ValueError, RecursionError, MemoryError) as exc:
                    raise ValueError("Review syntax anchor cannot be parsed") from exc
                if not any(isinstance(node, syntax) and node.lineno == start and node.end_lineno == end for node in ast.walk(tree)):
                    raise ValueError("Review anchor must cover a complete function/assertion")
        for value in row["assumptions"]:
            anchor(value, {"specification"})
        for kind, left, right in row["relationships"]:
            if kind not in {"IMPLEMENTS", "TESTS", "PROPAGATES_TO"}:
                raise ValueError("Unknown relationship type")
            anchor(left, {"code"} if kind == "IMPLEMENTS" else {"test"} if kind == "TESTS" else {"code", "specification"}, (ast.FunctionDef, ast.AsyncFunctionDef) if kind == "IMPLEMENTS" else ast.Assert if kind == "TESTS" else None)
            anchor(right, {"requirements", "specification"} if kind == "IMPLEMENTS" else {"code"} if kind == "TESTS" else {"code", "test", "other"}, (ast.FunctionDef, ast.AsyncFunctionDef) if kind == "TESTS" else None)
        for spec, test in row["promotions"]:
            anchor(spec, {"specification"})
            anchor(test, {"test"}, ast.Assert)
            implementations = {left for kind, left, right in row["relationships"] if kind == "IMPLEMENTS" and right == spec}
            tested = {right for kind, left, right in row["relationships"] if kind == "TESTS" and left == test}
            if spec not in row["assumptions"] or not implementations & tested:
                raise ValueError("Promotion labels require a labeled assumption and spec/function/assertion witness chain")


def compare_reviews(left: dict, right: dict) -> dict:
    a, b = ({r["id"]: r for r in labels["scenarios"]} for labels in (left, right))
    if len(a) != len(left["scenarios"]) or len(b) != len(right["scenarios"]) or set(a) != set(b) or left.get("input_sha256") != right.get("input_sha256"):
        raise ValueError("Review inputs must match")
    result = {"scope": "Symmetric exact-unit pairwise F1, not accuracy or adjudicated ground truth", "tasks": {}, "unresolved_uncertainty_counts":{"left":sum(len(row.get("uncertainties",[])) for row in a.values()),"right":sum(len(row.get("uncertainties",[])) for row in b.values())}}
    for task in ("assumptions", "relationships", "promotions"):
        score = metrics([[key, unit] for key, r in a.items() for unit in r[task]], [[key, unit] for key, r in b.items() for unit in r[task]])
        result["tasks"][task] = {"pairwise_f1": score["f1"], "left_only": score["false_positives"], "right_only": score["false_negatives"]}
        x, y = [bool(a[key][task]) for key in a], [bool(b[key][task]) for key in a]
        n = len(x)
        observed = sum(i == j for i, j in zip(x, y, strict=True)) / n if n else None
        px, py = sum(x) / n if n else 0, sum(y) / n if n else 0
        expected = px * py + (1 - px) * (1 - py)
        result["tasks"][task]["scenario_presence_agreement"] = {"n": n, "observed_agreement": observed, "cohen_kappa": (observed - expected) / (1 - expected) if n and expected != 1 else None, "scope": "Any labeled unit present per scenario; not unit-level kappa or detector accuracy"}
    return result


def review_hash(labels: dict) -> str:
    return hashlib.sha256(json.dumps(labels, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def attested(labels: dict) -> bool:
    review = labels.get("review", {})
    return isinstance(review, dict) and review.get("independent_of_detector_author") is True and review.get("completed") is True and isinstance(review.get("reviewer"), str) and bool(review["reviewer"].strip())


def prepare_adjudication(left: dict, right: dict, root: Path) -> dict:
    for labels in (left, right):
        validate_review(labels, root, allow_uncertainties=True)
        if not attested(labels):
            raise ValueError("Completed independent review attestations are required")
    if left["review"]["reviewer"].strip().casefold() == right["review"]["reviewer"].strip().casefold():
        raise ValueError("Two distinct reviewer IDs are required")
    comparison = compare_reviews(left, right)
    decisions = []
    for task, result in comparison["tasks"].items():
        for side, key in (("left", "left_only"), ("right", "right_only")):
            for ident, unit in result[key]:
                decisions.append({"id": ident, "task": task, "unit": unit, "source": side, "include": None, "reason": ""})
    uncertainties=[{"id":row["id"],"reviewer":labels["review"]["reviewer"],"index":i,"uncertainty":note,"resolution":""} for labels in (left,right) for row in labels["scenarios"] for i,note in enumerate(row.get("uncertainties",[]))]
    return {"source_reviews": [left, right], "source_review_sha256": [review_hash(left), review_hash(right)], "decisions": decisions, "uncertainty_resolutions":uncertainties,"additions":[], "case_rationales": {r["id"]: "" for r in left["scenarios"]}, "adjudicator": {"reviewer": "", "independent_of_detector_author": False, "completed": False}}


def finalize_adjudication(package: dict, root: Path) -> dict:
    left, right = package["source_reviews"]
    expected = prepare_adjudication(left, right, root)
    if package["source_review_sha256"] != expected["source_review_sha256"] or not attested({"review": package["adjudicator"]}):
        raise ValueError("Original review hashes and explicit adjudicator attestation are required")
    def key(row):
        return json.dumps([row["id"], row["task"], row["unit"], row["source"]], sort_keys=True)
    if len(package["decisions"]) != len(expected["decisions"]) or {key(r) for r in package["decisions"]} != {key(r) for r in expected["decisions"]}:
        raise ValueError("Every disagreement must be resolved exactly once")
    if any(type(row["include"]) is not bool or not row["reason"].strip() for row in package["decisions"]):
        raise ValueError("Each disagreement requires an explicit include/exclude and reason")
    if set(package["case_rationales"]) != set(expected["case_rationales"]):
        raise ValueError("Adjudication rationale IDs must match the reviewed cases")
    def uncertainty_key(row):
        return json.dumps([row["id"],row["reviewer"],row["index"],row["uncertainty"]])
    resolutions=package.get("uncertainty_resolutions",[])
    if len(resolutions)!=len(expected["uncertainty_resolutions"]) or {uncertainty_key(row) for row in resolutions}!={uncertainty_key(row) for row in expected["uncertainty_resolutions"]} or any(not row["resolution"].strip() for row in resolutions):
        raise ValueError("Every reviewer uncertainty needs an explicit retained resolution")
    output = json.loads(json.dumps(left))
    right_rows = {r["id"]: r for r in right["scenarios"]}
    for row in output["scenarios"]:
        row["rationale"] = package["case_rationales"].get(row["id"], "")
        row["uncertainties"]=[]
        for task in ("assumptions", "relationships", "promotions"):
            rhs = {json.dumps(v, sort_keys=True) for v in right_rows[row["id"]][task]}
            row[task] = [v for v in row[task] if json.dumps(v, sort_keys=True) in rhs]
            row[task].extend(d["unit"] for d in package["decisions"] if d["id"] == row["id"] and d["task"] == task and d["include"])
    rows={row["id"]:row for row in output["scenarios"]}
    for addition in package.get("additions",[]):
        ident,task=addition["id"],addition["task"]
        if ident not in rows or task not in {"assumptions","relationships","promotions"} or not addition["reason"].strip():
            raise ValueError("Novel adjudicator units require a valid case/task and reason")
        prior={json.dumps(unit,sort_keys=True) for labels in (left,right) for row in labels["scenarios"] if row["id"]==ident for unit in row[task]}
        if json.dumps(addition["unit"],sort_keys=True) in prior:
            raise ValueError("Resolve existing review units through the disagreement decisions")
        rows[ident][task].append(addition["unit"])
    output.update({"review": package["adjudicator"], "annotation_status": "independent_adjudication_attested", "adjudication": package})
    output = json.loads(json.dumps(output))
    validate_review(output, root)
    return output


def validate_independent_review(labels: dict, root: Path):
    if not attested(labels):
        raise ValueError("Independent completed reviewer attestation missing")
    validate_review(labels, root)
    if "adjudication" in labels:
        reconstructed = finalize_adjudication(labels["adjudication"], root)
        if reconstructed != labels:
            raise ValueError("Adjudicated labels disagree with retained review/decision audit")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=["development", "test"], default="test")
    parser.add_argument("--output", type=Path, required=True)
    group = parser.add_mutually_exclusive_group()
    group.add_argument("--compare", nargs=2, type=Path, metavar=("LEFT", "RIGHT"))
    group.add_argument("--prepare-adjudication", nargs=2, type=Path, metavar=("LEFT", "RIGHT"))
    group.add_argument("--finalize-adjudication", type=Path)
    parser.add_argument("--input-root", type=Path)
    args = parser.parse_args()
    root = args.input_root or (INPUT_ROOT if args.split == "development" else ROOT / "benchmarks/test_inputs")
    if args.prepare_adjudication or args.finalize_adjudication:
        if args.prepare_adjudication:
            left, right = [json.loads(p.read_text(encoding="utf-8")) for p in args.prepare_adjudication]
            result = prepare_adjudication(left, right, root)
        else:
            result = finalize_adjudication(json.loads(args.finalize_adjudication.read_text(encoding="utf-8")), root)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    elif args.compare:
        left, right = [json.loads(path.read_text(encoding="utf-8")) for path in args.compare]
        validate_review(left, root, allow_uncertainties=True)
        validate_review(right, root, allow_uncertainties=True)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(compare_reviews(left, right), indent=2) + "\n", encoding="utf-8")
    else:
        make_packet(root, args.output, Settings())


if __name__ == "__main__":
    main()
