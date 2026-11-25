"""Prediction-first paired component ablations; no annotations enter inference.

All static variants share candidates. Citation-only removes promotion joins, not
the discovery used to collect candidate context. Counterfactuals are separate
measurements and never substituted for assumption/promotions predictions.
"""
import argparse
import asyncio
import hashlib
import json
import random
from pathlib import Path

from .benchmark_inputs import INPUT_ROOT, list_benchmarks, load_benchmark
from .config import ROOT, Settings
from .token_budget import budget_identity
from .controlled_experiments import REGISTRY, run_controlled
from .discovery import value_assertion
from .evaluation import anchor_key, input_fingerprint, score_predictions
from .graph_algorithms import propagation_report
from .graph_builder import build_graph
from .models import AnalysisRequest
from .pipeline import automatic_analysis
from .persistence_time import utc_now

STATIC_VARIANTS = ("static_full", "citation_only", "without_value_guard", "without_prose_links")


def source_fingerprint():
    return {p.name: hashlib.sha256(p.read_bytes().replace(b"\r\n", b"\n")).hexdigest() for p in sorted(Path(__file__).parent.glob("*.py"))}


def frozen_budget(settings,include_llm=False):
    return {**budget_identity(settings, include_llm),"max_files":min(30,settings.max_files),"max_file_bytes":settings.max_file_bytes,"max_total_bytes":settings.max_total_bytes,"temperature":settings.llm_temperature,"max_output_tokens":settings.llm_max_output_tokens,"include_llm":include_llm,"model":settings.llm_model if include_llm else None,"provider_sha256":hashlib.sha256(settings.llm_base_url.rstrip("/").encode()).hexdigest() if include_llm else None,"timeout_seconds":settings.llm_timeout_seconds,"context_window":settings.llm_context_window,"output_scope":settings.llm_output_scope,"extra_body_sha256":hashlib.sha256(json.dumps(settings.llm_extra_body, sort_keys=True).encode()).hexdigest(),"retries":0}


def ablate(analysis, variant):
    graph = build_graph(analysis)
    relationships = list(analysis.relationships)
    if variant == "without_value_guard":
        graph.edges = [e.model_copy(update={"value_expectation": True}) if e.kind == "TESTS" else e for e in graph.edges]
    elif variant == "without_prose_links":
        graph.edges = [e for e in graph.edges if not e.rule.startswith("prose_identifier_")]
        relationships = [r for r in relationships if not r.rule.startswith("prose_identifier_")]
    assumptions = [anchor_key(e) for f in analysis.findings for e in f.evidence if e.role == "generated_decision"]
    if variant == "citation_only":
        files = {a.path: a for a in analysis.snapshot.artifacts}
        promotions = [[anchor_key(s), anchor_key(t)] for f in analysis.findings for s in f.evidence if s.role == "generated_decision" for t in f.evidence if t.role == "supporting_context" and files[t.path].kind == "test" and value_assertion(t.quote)]
    elif variant == "llm_only":
        relationships = analysis.semantic_relationships
        promotions = [[anchor_key(p.specification), anchor_key(p.test)] for p in analysis.semantic_promotions]
    else:
        nodes = {n.id: n for n in graph.nodes}
        promotions = [[anchor_key(nodes[p.path.node_ids[1]].source), anchor_key(nodes[p.path.node_ids[-1]].source)] for f in analysis.findings for p in propagation_report(graph, f.id, include_proposed=variant == "hybrid").promotions]
    return {"assumptions": assumptions, "relationships": [[r.kind, anchor_key(r.source), anchor_key(r.target)] for r in relationships], "promotions": promotions}


def paired_interval(reference: dict, treatment: dict, task: str, resamples=2000, seed=0):
    left, right = reference["per_scenario"], treatment["per_scenario"]
    if [r["id"] for r in left] != [r["id"] for r in right] or not left:
        raise ValueError("Paired bootstrap requires identical nonempty scenario ordering")
    def f1(rows, ids):
        tp, fp, fn = (sum(rows[i][task][name] for i in ids) for name in ("tp", "fp", "fn"))
        return 2 * tp / (2 * tp + fp + fn) if 2 * tp + fp + fn else None
    rng, deltas = random.Random(seed), []
    for _ in range(resamples):
        ids = [rng.randrange(len(left)) for _ in left]
        a, b = f1(left, ids), f1(right, ids)
        if a is not None and b is not None:
            deltas.append(b - a)
    deltas.sort()
    a, b = reference["micro"][task]["f1"], treatment["micro"][task]["f1"]
    return {"delta_f1_treatment_minus_reference": b - a if a is not None and b is not None else None, "percentile_95_interval": [deltas[int((len(deltas)-1)*q)] for q in (.025,.975)] if deltas else None, "resamples":resamples, "defined_resamples":len(deltas), "seed":seed, "scope":"Paired scenario bootstrap on this synthetic set; not independent validation, a significance test or a causal generalization claim."}


async def predict_study(root, settings, include_llm=False):
    predictions = {name: [] for name in (*STATIC_VARIANTS, "llm_only", "hybrid")}
    errors = {"static": [], "semantic": []}
    for entry in list_benchmarks(root):
        try:
            snapshot = load_benchmark(AnalysisRequest(source="benchmark", benchmark_id=entry["id"]), settings, root)
            analysis = await automatic_analysis(snapshot, settings, "static")
            for variant in STATIC_VARIANTS:
                predictions[variant].append({"id":entry["id"], "input_revision":snapshot.revision, **ablate(analysis, variant)})
        except Exception as exc:
            errors["static"].append({"id":entry["id"], "error_type":type(exc).__name__})
            if include_llm and settings.llm_configured:
                errors["semantic"].append({"id":entry["id"], "error_type":type(exc).__name__})
            continue
        if include_llm and settings.llm_configured:
            try:
                # Identical semantic input/prompt in both production methods;
                # pair one real validated response to isolate graph contribution.
                semantic = await automatic_analysis(snapshot, settings, "hybrid")
                for variant in ("llm_only", "hybrid"):
                    predictions[variant].append({"id":entry["id"], "input_revision":snapshot.revision, "paired_response":True, "llm_run":semantic.llm_run.model_dump() if semantic.llm_run else None, "validated_analysis":semantic.model_dump(mode="json"), **ablate(semantic, variant)})
            except Exception as exc:
                errors["semantic"].append({"id":entry["id"], "error_type":type(exc).__name__})
    return predictions, errors


async def run_study(root: Path, labels: Path, output: Path, settings: Settings, freeze: Path | None = None, include_llm=False):
    if freeze:
        frozen = json.loads(freeze.read_text(encoding="utf-8"))
        if frozen["source_sha256"] != source_fingerprint() or frozen["input_sha256"] != input_fingerprint(root):
            raise ValueError("Frozen study source/inputs changed; create a fresh evaluation version")
        if "budget" in frozen and frozen["budget"]!=frozen_budget(settings,include_llm):
            raise ValueError("Frozen selection/provider/model budgets changed")
        if "planned_variants" in frozen and frozen["planned_variants"]!=[*STATIC_VARIANTS,"llm_only","hybrid"]:
            raise ValueError("Frozen component comparison plan changed")
    output.parent.mkdir(parents=True, exist_ok=True)
    predictions, errors = await predict_study(root, settings, include_llm)
    data = (json.dumps({"predictions": predictions, "errors": errors}, indent=2) + "\n").encode()
    path = output.with_suffix(".predictions.json")
    path.write_bytes(data)  # BEFORE any label access, including independent checks.
    raw_labels = labels.read_bytes()
    gold = json.loads(raw_labels)
    from .benchmark_review import attested, validate_independent_review
    independent = attested(gold)
    if independent:
        validate_independent_review(gold, root)
    variants = {}
    for name, rows in predictions.items():
        semantic = name in {"llm_only", "hybrid"}
        failed = errors["semantic" if semantic else "static"]
        skipped = semantic and (not include_llm or not settings.llm_configured)
        status = "skipped" if skipped else "incomplete" if failed else "completed"
        variants[name] = {"status":status, "reason":"LLM not requested or credentials unavailable; no substitute predictions." if skipped else None, "errors":failed, "metrics":score_predictions(rows, gold) if status == "completed" else None}
    intervals = {name: paired_interval(variants["static_full"]["metrics"], variants[name]["metrics"], "promotions") for name in STATIC_VARIANTS[1:] if variants["static_full"]["metrics"] and variants[name]["metrics"]}
    if variants["llm_only"]["metrics"] and variants["hybrid"]["metrics"]:
        intervals["hybrid_minus_llm_only"] = paired_interval(variants["llm_only"]["metrics"], variants["hybrid"]["metrics"], "promotions")
    observed = [run_controlled(name) for name in REGISTRY]
    result = {"created_at":utc_now(), "split":"prospective_synthetic_test" if freeze else "development", "annotation_status":gold["annotation_status"], "independent_review_attested":independent, "source_sha256":source_fingerprint(), "input_sha256":input_fingerprint(root), "annotation_sha256":hashlib.sha256(raw_labels).hexdigest(), "prediction_sha256":hashlib.sha256(data).hexdigest(), "freeze_sha256":hashlib.sha256(freeze.read_bytes()).hexdigest() if freeze else None, "budget":{**budget_identity(settings, include_llm),"max_files":min(30,settings.max_files),"max_file_bytes":settings.max_file_bytes,"max_total_bytes":settings.max_total_bytes,"temperature":settings.llm_temperature,"max_output_tokens":settings.llm_max_output_tokens,"semantic_calls_per_case":1 if include_llm and settings.llm_configured else 0,"semantic_pairing":"one validated response, direct semantic promotions vs merged-graph joins","timeout_seconds":settings.llm_timeout_seconds,"context_window":settings.llm_context_window,"output_scope":settings.llm_output_scope,"extra_body_sha256":hashlib.sha256(json.dumps(settings.llm_extra_body, sort_keys=True).encode()).hexdigest(),"retries":0}, "variants":variants, "promotion_f1_paired_intervals":intervals, "counterfactual_observations":[r.model_dump(mode="json") for r in observed], "counterfactual_scope":"Not detector inputs or predictions. Human decision correctness/time/workload and causal utility unmeasured; no participant data.", "limitations":["Single AI author, synthetic/templated labels; no independent effectiveness claim.","Static ablations hold candidates/context fixed; citation-only context already used relationship discovery, so this is a promotion-join ablation, not a completely graph-free detector.","No-value-guard is a deliberately weakened research graph, never persisted to application graphs.","Bootstrap intervals describe this small set only; no significance/generalization claim.","Counterfactual evidence does not automatically change detection or authorization."]}
    output.write_text(json.dumps(result, indent=2) + "\n", encoding="utf-8")
    output.with_suffix(".md").write_text(render_report(result), encoding="utf-8")
    return result


def render_report(report):
    lines = ["# TrustLens reproducible component study", "", "Split: " + report["split"], "Annotation status: " + report["annotation_status"], "", "| Variant | Task | TP / FP / FN | Precision | Recall | F1 |", "| --- | --- | --- | ---: | ---: | ---: |"]
    for name, result in report["variants"].items():
        if not result["metrics"]:
            lines.append(f"| {name} | {result['status']} | — | — | — | — |")
            continue
        for task, score in result["metrics"]["micro"].items():
            def fmt(value):
                return "undefined" if value is None else f"{value:.4f}"
            lines.append(f"| {name} | {task} | {score['tp']} / {score['fp']} / {score['fn']} | {fmt(score['precision'])} | {fmt(score['recall'])} | {fmt(score['f1'])} |")
    lines.extend(["", "## Promotion errors in full static detector", ""])
    full = report["variants"]["static_full"]["metrics"]
    if full:
        for task, score in full["micro"].items():
            lines.append(f"- {task}: false positives `{json.dumps(score['false_positives'])}`; false negatives `{json.dumps(score['false_negatives'])}`.")
    lines.extend(["", "## Paired promotion F1 deltas (treatment minus reference)", ""])
    for name, row in report["promotion_f1_paired_intervals"].items():
        lines.append(f"- {name}: delta {row['delta_f1_treatment_minus_reference']}; paired 95% percentile interval {row['percentile_95_interval']}, {row['defined_resamples']}/{row['resamples']} defined resamples.")
    lines.extend(["", "## Controlled observations, separate from detection", ""])
    for row in report["counterfactual_observations"]:
        lines.append(f"- {row['experiment']}: {row['differing_cases']}/{len(row['observations'])} differing cases.")
    lines.extend(["", report["counterfactual_scope"], "", "## Interpretation and limits", "", *["- " + item for item in report["limitations"]], "", "No human study, independent annotation result, or unavailable model accuracy is implied.", ""])
    return "\n".join(lines)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--input-root", type=Path, default=INPUT_ROOT)
    parser.add_argument("--annotations", type=Path, default=ROOT / "benchmarks/annotations/ground_truth.json")
    parser.add_argument("--freeze", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--include-llm", action="store_true", help="One real provider call per case if configured; no retries")
    args = parser.parse_args()
    result = asyncio.run(run_study(args.input_root,args.annotations,args.output,Settings(),args.freeze,args.include_llm))
    print(json.dumps({name:{"status":r["status"],"promotion_f1":r["metrics"]["micro"]["promotions"]["f1"] if r["metrics"] else None} for name,r in result["variants"].items()},indent=2))
    raise SystemExit(1 if any(r["status"] == "incomplete" for r in result["variants"].values()) else 0)


if __name__ == "__main__":
    main()
