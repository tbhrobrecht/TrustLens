"""Score saved predictions against later reviews, without rerunning inference."""
import argparse
import hashlib
import json
from pathlib import Path

from .benchmark_inputs import list_benchmarks, load_benchmark
from .benchmark_review import attested, validate_independent_review
from .config import Settings
from .evaluation import input_fingerprint, score_predictions
from .models import AnalysisRequest


def rescore(prediction_path: Path, root: Path, output: Path, labels_path: Path | None = None, require_independent=True):
    raw = prediction_path.read_bytes()
    artifact = json.loads(raw)
    groups = artifact["predictions"]
    if isinstance(groups, list):
        groups = {artifact.get("method", "saved"): groups}
    revisions = {e["id"]: load_benchmark(AnalysisRequest(source="benchmark", benchmark_id=e["id"]), Settings(_env_file=None), root).revision for e in list_benchmarks(root)}
    # Verify every stored revision before labels are opened; no provider/detector.
    for rows in groups.values():
        if len({r["id"] for r in rows}) != len(rows):
            raise ValueError("Prediction scenario IDs must not be duplicated")
        if any(r["id"] not in revisions or r.get("input_revision") != revisions[r["id"]] for r in rows):
            raise ValueError("Prediction input revision does not match selected sources")
    raw_labels = labels_path.read_bytes() if labels_path else None
    labels = json.loads(raw_labels) if raw_labels else None
    independent = bool(labels and attested(labels))
    if independent:
        validate_independent_review(labels, root)
    results = {}
    errors = artifact.get("errors", [])
    for name, rows in groups.items():
        relevant_errors = errors.get("semantic" if name in {"llm_only", "hybrid"} else "static", []) if isinstance(errors, dict) else errors
        status = "incomplete" if relevant_errors else "skipped_no_predictions" if not rows else "awaiting_independent_review" if labels is None or require_independent and not independent else "completed"
        if rows and len(rows) != len(revisions):
            status = "incomplete"
        results[name] = {"status": status, "metrics": score_predictions(rows, labels) if status == "completed" else None}
    result = {"prediction_sha256": hashlib.sha256(raw).hexdigest(), "input_sha256": input_fingerprint(root), "annotation_sha256": hashlib.sha256(raw_labels).hexdigest() if raw_labels else None, "independent_review_attested": independent, "annotation_status": labels.get("annotation_status") if labels else None, "inference_rerun": False, "variants": results}
    output.parent.mkdir(parents=True, exist_ok=True)
    with output.open("x", encoding="utf-8") as handle:
        handle.write(json.dumps(result, indent=2) + "\n")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--predictions", type=Path, required=True)
    parser.add_argument("--input-root", type=Path, required=True)
    parser.add_argument("--annotations", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--allow-provisional", action="store_true")
    args = parser.parse_args()
    result = rescore(args.predictions, args.input_root, args.output, args.annotations, not args.allow_provisional)
    print(json.dumps({k:v["status"] for k,v in result["variants"].items()}, indent=2))
    raise SystemExit(1 if any(v["status"] in {"incomplete", "awaiting_independent_review"} for v in result["variants"].values()) else 0)


if __name__ == "__main__":
    main()
