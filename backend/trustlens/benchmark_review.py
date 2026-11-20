"""Blinded, offline annotation packets and exact-unit reviewer agreement.

Packets read detector inputs only, never annotations or predictions. Reviewers
must work independently before seeing model output or provisional labels.
"""
import argparse
import json
from pathlib import Path

from .benchmark_inputs import INPUT_ROOT, list_benchmarks, load_benchmark
from .config import ROOT, Settings
from .evaluation import input_fingerprint, metrics
from .models import AnalysisRequest


def make_packet(root: Path, output: Path, settings: Settings) -> dict:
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


def validate_review(labels: dict, root: Path):
    """Check review completeness, revision binding and source ranges, not truth."""
    expected = {entry["id"] for entry in list_benchmarks(root)}
    rows = labels["scenarios"]
    if {r["id"] for r in rows} != expected or len(rows) != len(expected):
        raise ValueError("Review must cover every scenario exactly once")
    if labels.get("input_sha256") != input_fingerprint(root):
        raise ValueError("Review input hashes do not match")
    for row in rows:
        if not row.get("rationale", "").strip() or row.get("uncertainties"):
            raise ValueError("Each scenario needs a rationale and resolved uncertainties before scoring")
        snapshot = load_benchmark(AnalysisRequest(source="benchmark", benchmark_id=row["id"]), Settings(_env_file=None), root)
        if row.get("input_revision") != snapshot.revision:
            raise ValueError("Review revision mismatch")
        files = {a.path: a for a in snapshot.artifacts}
        def anchor(value, kinds):
            path, start, end = value.rsplit(":", 2)
            artifact = files.get(path)
            if artifact is None or artifact.kind not in kinds or not 1 <= int(start) <= int(end) <= len(artifact.content.splitlines()):
                raise ValueError("Review anchor has invalid range or artifact kind")
        for value in row["assumptions"]:
            anchor(value, {"specification"})
        for kind, left, right in row["relationships"]:
            if kind not in {"IMPLEMENTS", "TESTS", "PROPAGATES_TO"}:
                raise ValueError("Unknown relationship type")
            anchor(left, {"code"} if kind == "IMPLEMENTS" else {"test"} if kind == "TESTS" else {"code", "specification"})
            anchor(right, {"requirements", "specification"} if kind == "IMPLEMENTS" else {"code"} if kind == "TESTS" else {"code", "test", "other"})
        for spec, test in row["promotions"]:
            anchor(spec, {"specification"})
            anchor(test, {"test"})


def compare_reviews(left: dict, right: dict) -> dict:
    a, b = ({r["id"]: r for r in labels["scenarios"]} for labels in (left, right))
    if set(a) != set(b) or left.get("input_sha256") != right.get("input_sha256"):
        raise ValueError("Review inputs must match")
    result = {"scope": "Symmetric exact-unit pairwise F1, not accuracy or adjudicated ground truth", "tasks": {}}
    for task in ("assumptions", "relationships", "promotions"):
        score = metrics([[key, unit] for key, r in a.items() for unit in r[task]], [[key, unit] for key, r in b.items() for unit in r[task]])
        result["tasks"][task] = {"pairwise_f1": score["f1"], "left_only": score["false_positives"], "right_only": score["false_negatives"]}
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--split", choices=["development", "test"], default="test")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--compare", nargs=2, type=Path, metavar=("LEFT", "RIGHT"))
    args = parser.parse_args()
    root = INPUT_ROOT if args.split == "development" else ROOT / "benchmarks/test_inputs"
    if args.compare:
        left, right = [json.loads(path.read_text(encoding="utf-8")) for path in args.compare]
        validate_review(left, root)
        validate_review(right, root)
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(compare_reviews(left, right), indent=2) + "\n", encoding="utf-8")
    else:
        make_packet(root, args.output, Settings())


if __name__ == "__main__":
    main()
