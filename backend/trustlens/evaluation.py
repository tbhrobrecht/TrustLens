"""Reproducible prediction-first evaluation; ground truth is scorer-only input.

Run from the repository root: python -m trustlens.evaluation --output PATH
"""
import argparse
import asyncio
import hashlib
import json
from pathlib import Path

from .benchmark_inputs import INPUT_ROOT, list_benchmarks, load_benchmark
from .config import ROOT, Settings
from .discovery import DISCOVERY_VERSION
from .graph_algorithms import propagation_report
from .graph_builder import build_graph
from .models import AnalysisRequest
from .persistence import Store
from .persistence_time import utc_now
from .pipeline import automatic_analysis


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
            predictions.append({"id": entry["id"], "input_revision": snapshot.revision, "analysis_id": analysis.id, "assumptions": assumptions, "relationships": relationships, "promotions": promotions})
        except Exception as exc:
            # No response bodies, secrets, source text, or guessed negative label.
            errors.append({"id": entry["id"], "error_type": type(exc).__name__})
    return predictions, errors


async def evaluate(output: Path, settings: Settings, method: str = "static", input_root: Path = INPUT_ROOT, annotation_path: Path = ROOT / "benchmarks/annotations/ground_truth.json", database: str | None = None) -> dict:
    output.parent.mkdir(parents=True, exist_ok=True)
    header = {"created_at": utc_now(), "method": method, "discovery_version": DISCOVERY_VERSION, "benchmark": "synthetic-development-v1", "model": settings.llm_model if method != "static" else None}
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
        result = {**header, "status": "completed", "scenarios": len(predictions), "annotation_status": labels["annotation_status"], "annotation_sha256": hashlib.sha256(raw_labels).hexdigest(), "metrics": score_predictions(predictions, labels)}
    result.update({"prediction_file": prediction_path.name, "prediction_sha256": hashlib.sha256(prediction_bytes).hexdigest(), "scope": "Exact-anchor development-set metrics; no held-out generalization or behavioral execution claimed."})
    output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--method", choices=["static", "hybrid", "llm_only"], default="static")
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--database", default=None)
    args = parser.parse_args()
    result = asyncio.run(evaluate(args.output, Settings(), args.method, database=args.database))
    print(json.dumps({"status": result["status"], "method": args.method, "scenarios": result.get("scenarios"), "micro": result.get("metrics", {}).get("micro") if result.get("metrics") else None}, indent=2))
    raise SystemExit(1 if result["status"] == "incomplete" else 0)


if __name__ == "__main__":
    main()
