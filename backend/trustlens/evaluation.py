"""Reproducible prediction-first evaluation; ground truth is scorer-only input.

Run from the repository root: python -m trustlens.evaluation --output PATH
"""
import argparse
import asyncio
import hashlib
import json
from pathlib import Path
from time import perf_counter

from .benchmark_inputs import INPUT_ROOT, list_benchmarks, load_benchmark
from .config import ROOT, Settings
from .token_budget import budget_identity
from .discovery import DISCOVERY_VERSION
from .analysis import analysis_prompt
from .graph_algorithms import propagation_report
from .graph_builder import build_graph
from .models import AnalysisRequest
from .persistence import Store
from .persistence_time import utc_now
from .pipeline import automatic_analysis


ALGORITHM_FILES = ("discovery.py", "text_signals.py", "pipeline.py", "analysis.py", "graph_algorithms.py", "graph_builder.py", "graph_models.py", "graph_validation.py", "models.py", "ast_analysis.py", "config.py", "benchmark_inputs.py", "ingestion.py", "pdf_text.py", "pdf_worker.py", "token_budget.py", "compact_analysis.py")


def algorithm_fingerprint() -> dict:
    return {name: hashlib.sha256((Path(__file__).parent / name).read_bytes().replace(b"\r\n", b"\n")).hexdigest() for name in ALGORITHM_FILES}


def input_fingerprint(root: Path) -> dict:
    return {p.relative_to(root).as_posix(): hashlib.sha256(p.read_bytes().replace(b"\r\n", b"\n")).hexdigest() for p in sorted(root.rglob("*")) if p.is_file()}


def verify_freeze(root: Path, manifest: Path):
    frozen = json.loads(manifest.read_text(encoding="utf-8"))
    if frozen["algorithm_sha256"] != algorithm_fingerprint() or frozen["input_sha256"] != input_fingerprint(root):
        raise ValueError("Frozen test inputs or detector changed. Do not retune on exposed test results; create a new prospective test version.")
    return frozen


def anchor_key(anchor) -> str:
    return f"{anchor.path}:{anchor.start_line}:{anchor.end_line}"


def metrics(predicted: list, expected: list) -> dict:
    # Exact set matching, with duplicate predictions reported separately.
    def key(value):
        return json.dumps(value, sort_keys=True)
    p, g = {key(v) for v in predicted}, {key(v) for v in expected}
    tp, fp, fn = len(p & g), len(p - g), len(g - p)
    precision = tp / (tp + fp) if tp + fp else None
    recall = tp / (tp + fn) if tp + fn else None
    f1 = 2 * tp / (2 * tp + fp + fn) if 2 * tp + fp + fn else None
    return {"tp": tp, "fp": fp, "fn": fn, "precision": precision, "recall": recall, "f1": f1, "duplicate_predictions": len(predicted) - len(p), "false_positives": [json.loads(v) for v in sorted(p - g)], "false_negatives": [json.loads(v) for v in sorted(g - p)]}


def score_predictions(predictions: list[dict], annotations: dict) -> dict:
    gold = {entry["id"]: entry for entry in annotations["scenarios"]}
    if len(gold) != len(annotations["scenarios"]) or {p["id"] for p in predictions} != set(gold) or len(predictions) != len(gold):
        raise ValueError("Predictions and annotation IDs must match exactly, without duplicates")
    tasks = ("assumptions", "relationships", "promotions")
    per_scenario = []
    for prediction in predictions:
        per_scenario.append({"id": prediction["id"], **{task: metrics(prediction[task], gold[prediction["id"]][task]) for task in tasks}})
    aggregates = {}
    for task in tasks:
        p = [[row["id"], item] for row in predictions for item in row[task]]
        g = [[row["id"], item] for row in gold.values() for item in row[task]]
        aggregates[task] = metrics(p, g)
    return {"micro": aggregates, "per_scenario": per_scenario}


async def predict_inputs(settings: Settings, method: str, root: Path = INPUT_ROOT, database: str | None = None) -> tuple[list[dict], list[dict]]:
    predictions, errors = [], []
    store = Store(database) if database else None
    for entry in list_benchmarks(root):
        try:
            started = perf_counter()
            snapshot = load_benchmark(AnalysisRequest(source="benchmark", benchmark_id=entry["id"]), settings, root)
            analysis = await automatic_analysis(snapshot, settings, method)
            graph = build_graph(analysis)
            if store:
                store.save(analysis)
            assumptions = [anchor_key(e) for f in analysis.findings for e in f.evidence if e.role == "generated_decision"]
            relationships = [[r.kind, anchor_key(r.source), anchor_key(r.target)] for r in analysis.relationships]
            if method == "llm_only":
                promotions = [[anchor_key(p.specification), anchor_key(p.test)] for p in analysis.semantic_promotions]
            else:
                nodes = {n.id: n for n in graph.nodes}
                promotions = [[anchor_key(nodes[p.path.node_ids[1]].source), anchor_key(nodes[p.path.node_ids[-1]].source)] for finding in analysis.findings for p in propagation_report(graph, finding.id, include_proposed=method == "hybrid").promotions]
            predictions.append({"id": entry["id"], "input_revision": snapshot.revision, "analysis_id": analysis.id, "elapsed_seconds": round(perf_counter() - started, 6), "selected_files": len(snapshot.artifacts), "selected_bytes": sum(a.size_bytes for a in snapshot.artifacts), "warnings": snapshot.warnings, "assumptions": assumptions, "relationships": relationships, "promotions": promotions})
            if method != "static":
                predictions[-1]["llm_run"] = analysis.llm_run.model_dump() if analysis.llm_run else None
                predictions[-1]["semantic_evidence"] = {"findings": [f.model_dump() for f in analysis.findings], "merged_relationships": [r.model_dump() for r in analysis.relationships], "raw_relationship_proposals": [r.model_dump() for r in analysis.semantic_relationships], "direct_promotions": [p.model_dump() for p in analysis.semantic_promotions]}
        except Exception as exc:
            # No response bodies, secrets, source text, or guessed negative label.
            errors.append({"id": entry["id"], "error_type": type(exc).__name__})
    return predictions, errors


async def evaluate(output: Path, settings: Settings, method: str = "static", input_root: Path = INPUT_ROOT, annotation_path: Path = ROOT / "benchmarks/annotations/ground_truth.json", database: str | None = None, split: str = "development", freeze_path: Path | None = None, require_independent: bool = False) -> dict:
    if method not in {"static", "hybrid", "llm_only"} or split not in {"development", "test"}:
        raise ValueError("Unknown evaluation method or split")
    if split == "test" and freeze_path is None:
        raise ValueError("Test evaluation requires a frozen detector/input manifest")
    frozen = verify_freeze(input_root, freeze_path) if freeze_path else None
    output.parent.mkdir(parents=True, exist_ok=True)
    header = {"created_at": utc_now(), "method": method, "discovery_version": DISCOVERY_VERSION, "benchmark": frozen.get("test_version", "prospective-test") if frozen else input_root.name, "split": split, "freeze_sha256": hashlib.sha256(freeze_path.read_bytes()).hexdigest() if frozen else None, "algorithm_sha256": algorithm_fingerprint(), "input_sha256": input_fingerprint(input_root), "model": settings.llm_model if method != "static" else None, "budget": {**budget_identity(settings, method != "static"), "max_files": min(30, settings.max_files), "max_file_bytes": settings.max_file_bytes, "max_total_bytes": settings.max_total_bytes, "max_output_tokens": settings.llm_max_output_tokens, "temperature": settings.llm_temperature, "calls_per_scenario": 0 if method == "static" else 1, "retries": 0, "timeout_seconds": settings.llm_timeout_seconds}, "prompt_sha256": hashlib.sha256(analysis_prompt(settings).encode()).hexdigest()}
    if method != "static" and not settings.llm_configured:
        result = {**header, "status": "skipped", "reason": "LLM is not configured; no provider calls or substitute predictions were made.", "metrics": None}
        output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
        return result
    predictions, errors = await predict_inputs(settings, method, input_root, database)
    # Commit predictions BEFORE opening the annotation path. Detectors can run
    # with the annotations folder completely unavailable.
    prediction_path = output.with_suffix(".predictions.json")
    prediction_bytes = (json.dumps({"method": method, "predictions": predictions, "errors": errors}, indent=2) + "\n").encode()
    prediction_path.write_bytes(prediction_bytes)
    if errors:
        result = {**header, "status": "incomplete", "errors": errors, "metrics": None}
    else:
        raw_labels = annotation_path.read_bytes()
        labels = json.loads(raw_labels)
        independent = bool(labels.get("review", {}).get("independent_of_detector_author") is True and labels.get("review", {}).get("reviewer", "").strip() and labels.get("review", {}).get("completed") is True)
        if independent:
            from .benchmark_review import validate_independent_review
            validate_independent_review(labels, input_root)
        if require_independent and not independent:
            result = {**header, "status": "awaiting_independent_review", "reason": "Labels lack a completed, explicitly independent reviewer attestation. Predictions retained; no independent scores claimed.", "annotation_status": labels["annotation_status"], "annotation_sha256": hashlib.sha256(raw_labels).hexdigest(), "metrics": None}
        else:
            result = {**header, "status": "completed", "scenarios": len(predictions), "annotation_status": labels["annotation_status"], "independent_review_attested": independent, "annotation_sha256": hashlib.sha256(raw_labels).hexdigest(), "metrics": score_predictions(predictions, labels)}
    result.update({"prediction_file": prediction_path.name, "prediction_sha256": hashlib.sha256(prediction_bytes).hexdigest(), "scope": "Exact-anchor " + split + " metrics. Synthetic, single-author unless independently reviewed; no generalization or behavioral execution implied."})
    output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--method", choices=["static", "hybrid", "llm_only"], default="static")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--database", default=None)
    parser.add_argument("--split", choices=["development", "test"], default="development")
    parser.add_argument("--annotations", type=Path, default=None, help="Scorer-only labels; never supplied to inference")
    parser.add_argument("--require-independent", action="store_true")
    parser.add_argument("--input-root", type=Path, default=None, help="Explicit evaluation-only input root; not accepted by the API")
    parser.add_argument("--freeze", type=Path, default=None)
    args = parser.parse_args()
    test = args.split == "test"
    result = asyncio.run(evaluate(args.output, Settings(), args.method, input_root=args.input_root or (ROOT / "benchmarks/test_inputs" if test else INPUT_ROOT), annotation_path=args.annotations or ROOT / ("benchmarks/annotations/test-v1.json" if test else "benchmarks/annotations/ground_truth.json"), database=args.database, split=args.split, freeze_path=args.freeze or (ROOT / "benchmarks/test-freeze-v1.json" if test else None), require_independent=args.require_independent))
    print(json.dumps({"status": result["status"], "method": args.method, "scenarios": result.get("scenarios"), "micro": result.get("metrics", {}).get("micro") if result.get("metrics") else None}, indent=2))
    raise SystemExit(1 if result["status"] in {"incomplete", "awaiting_independent_review"} else 0)


if __name__ == "__main__":
    main()
