"""Bounded repeated provider comparisons with immutable, resumable call records.

One validated provider response supplies paired LLM-only/hybrid predictions. A
started request without a result is interrupted/unknown and never retried on
resume. This avoids silently repeating a potentially billed request after a crash.
"""
import argparse
import asyncio
import hashlib
import json
import statistics
from pathlib import Path
from uuid import uuid4

from pydantic import Field, model_validator

from .benchmark_inputs import list_benchmarks, load_benchmark
from .benchmark_review import attested, validate_independent_review
from .config import Settings
from .token_budget import budget_identity
from .evaluation import input_fingerprint, score_predictions
from .models import Analysis, AnalysisRequest, StrictModel
from .pipeline import automatic_analysis
from .persistence_time import utc_now
from .research import ablate, source_fingerprint


def digest(value):
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False).encode()).hexdigest()


def write_new(path, value):
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("x", encoding="utf-8") as handle:
        handle.write(json.dumps(value, indent=2) + "\n")


def bounds(settings):
    return {**budget_identity(settings), "max_files": min(30, settings.max_files), "max_file_bytes": settings.max_file_bytes, "max_total_bytes": settings.max_total_bytes, "temperature": settings.llm_temperature, "max_output_tokens": settings.llm_max_output_tokens, "timeout_seconds": settings.llm_timeout_seconds, "context_window": settings.llm_context_window, "output_scope": settings.llm_output_scope, "extra_body_sha256": hashlib.sha256(json.dumps(settings.llm_extra_body, sort_keys=True).encode()).hexdigest(), "retries": 0}


class ComparisonPlan(StrictModel):
    schema_version: int = 1
    created_at: str
    models: list[str] = Field(min_length=1, max_length=5)
    repeats: int = Field(ge=1, le=10)
    max_calls: int = Field(ge=1, le=300)
    scenario_ids: list[str] = Field(min_length=1)
    source_sha256: dict[str, str]
    input_sha256: dict[str, str]
    provider_sha256: str
    budget: dict

    @model_validator(mode="after")
    def unique_and_bounded(self):
        if len(set(self.models)) != len(self.models) or any(not m.strip() or len(m) > 200 for m in self.models) or len(set(self.scenario_ids)) != len(self.scenario_ids):
            raise ValueError("Models/scenario IDs must be nonempty and unique")
        if len(self.models) * self.repeats * len(self.scenario_ids) > self.max_calls:
            raise ValueError("Requested model/repeat/scenario matrix exceeds max_calls")
        return self


def make_plan(root, models, repeats, max_calls, settings):
    return ComparisonPlan(created_at=utc_now(), models=models, repeats=repeats, max_calls=max_calls, scenario_ids=[e["id"] for e in list_benchmarks(root)], source_sha256=source_fingerprint(), input_sha256=input_fingerprint(root), provider_sha256=digest(settings.llm_base_url.rstrip("/")), budget=bounds(settings))


async def run_plan(plan_path, root, output, settings):
    plan = ComparisonPlan.model_validate_json(plan_path.read_text(encoding="utf-8"))
    if plan.source_sha256 != source_fingerprint() or plan.input_sha256 != input_fingerprint(root) or plan.budget != bounds(settings) or plan.provider_sha256 != digest(settings.llm_base_url.rstrip("/")):
        raise ValueError("Plan source, inputs, provider or budgets changed; create a new version")
    output.mkdir(parents=True, exist_ok=True)
    identity = digest(plan.model_dump())
    identity_path = output / "plan-identity.json"
    if identity_path.exists():
        if json.loads(identity_path.read_text())["plan_sha256"] != identity:
            raise ValueError("Output directory belongs to another comparison plan")
    else:
        if any(output.iterdir()):
            raise ValueError("Use an empty comparison directory")
        write_new(identity_path, {"plan_sha256": identity})
    groups, ledger = {}, []
    snapshots = {ident: load_benchmark(AnalysisRequest(source="benchmark", benchmark_id=ident), settings, root) for ident in plan.scenario_ids}
    static = []
    for ident, snapshot in snapshots.items():
        analysis = await automatic_analysis(snapshot, settings, "static")
        static.append({"id": ident, "input_revision": snapshot.revision, **ablate(analysis, "static_full")})
    groups["static"] = {"status": "completed", "predictions": static}
    for model in plan.models:
        for repeat in range(plan.repeats):
            paired = {"llm_only": [], "hybrid": []}
            states = []
            for ident, snapshot in snapshots.items():
                task = {"plan_sha256": identity, "model": model, "repeat": repeat, "scenario_id": ident, "input_revision": snapshot.revision}
                key = digest(task)
                started, finished = output / "tasks" / (key + ".started.json"), output / "tasks" / (key + ".result.json")
                if finished.exists():
                    envelope = json.loads(finished.read_text(encoding="utf-8"))
                    record = envelope["record"]
                    if envelope["sha256"] != digest(record) or record["task"] != task:
                        raise ValueError("Cached comparison record hash/task mismatch")
                elif started.exists():
                    marker = json.loads(started.read_text(encoding="utf-8"))
                    if marker["task"] != task:
                        raise ValueError("Interrupted task identity mismatch")
                    record = {"task": task, "status": "interrupted", "reason": "A call may have occurred; no automatic replay or invented prediction."}
                elif not settings.llm_api_key or not settings.llm_base_url:
                    record = {"task": task, "status": "skipped", "reason": "LLM credentials/model are not configured; no provider call."}
                else:
                    write_new(started, {"task": task, "started_at": utc_now()})
                    try:
                        config = settings.model_copy(update={"llm_model": model})
                        analysis = await automatic_analysis(snapshot, config, "hybrid")
                        record = {"task": task, "status": "completed", "analysis": analysis.model_dump(mode="json")}
                    except Exception as exc:
                        record = {"task": task, "status": "error", "error_type": type(exc).__name__, "usage": None}
                    write_new(finished, {"record": record, "sha256": digest(record)})
                states.append(record["status"])
                entry = {"task": task, "status": record["status"]}
                if record["status"] == "completed":
                    analysis = Analysis.model_validate(record["analysis"])
                    if analysis.snapshot.artifacts != snapshot.artifacts or analysis.snapshot.revision != snapshot.revision or analysis.model != model or analysis.mode != "hybrid" or analysis.llm_run is None or any(f.decisions or f.status != "pending" for f in analysis.findings):
                        raise ValueError("Cached analysis does not match bounded input/model or contains human decisions")
                    # Validate archived source evidence/graph before using it.
                    from .analysis import validate_evidence
                    from .discovery import validate_promotion_proposals, validate_relationships
                    from .models import DiscoveredRelationship
                    validate_evidence(analysis.findings, analysis.snapshot)
                    validate_relationships([DiscoveredRelationship(**r.model_dump(), origin="llm_inferred", rule="archived_semantic_proposal") for r in analysis.semantic_relationships], analysis.snapshot)
                    validate_promotion_proposals(analysis.semantic_promotions, analysis.snapshot)
                    for method in paired:
                        paired[method].append({"id": ident, "input_revision": snapshot.revision, **ablate(analysis, method)})
                    entry["llm_run"] = analysis.llm_run.model_dump() if analysis.llm_run else None
                ledger.append(entry)
            status = "completed" if all(s == "completed" for s in states) else "skipped" if all(s == "skipped" for s in states) else "incomplete"
            for method, rows in paired.items():
                name = f"{model}/repeat-{repeat}/{method}"
                groups[name] = {"model": model, "repeat": repeat, "method": method, "status": status, "predictions": rows}
    report = {"schema_version": 1, "created_at": utc_now(), "plan_sha256": identity, "input_sha256": plan.input_sha256, "source_sha256": plan.source_sha256, "budget": plan.budget, "planned_calls": len(plan.models)*plan.repeats*len(plan.scenario_ids), "attempted_calls": sum(p.name.endswith(".started.json") for p in (output / "tasks").glob("*") if p.is_file()), "call_ledger": ledger, "groups": groups, "scope": "Predictions only. One response per task supplies both semantic methods; tokens must not be counted twice. No retries; interrupted calls require a new explicit plan/directory after investigation."}
    destination = output / ("predictions-" + str(uuid4()) + ".json")
    write_new(destination, report)
    return destination, report


def score_runs(predictions_path, root, labels_path, output, require_independent=True):
    # Archived task files/prediction summary exist before scorer opens labels.
    artifact = json.loads(predictions_path.read_text(encoding="utf-8"))
    if artifact["input_sha256"] != input_fingerprint(root):
        raise ValueError("Comparison input hashes changed")
    revisions = {e["id"]:load_benchmark(AnalysisRequest(source="benchmark",benchmark_id=e["id"]),Settings(_env_file=None),root).revision for e in list_benchmarks(root)}
    for group in artifact["groups"].values():
        rows=group["predictions"]
        if len({row["id"] for row in rows}) != len(rows) or any(row["id"] not in revisions or row["input_revision"] != revisions[row["id"]] for row in rows):
            raise ValueError("Comparison prediction IDs/revisions are inconsistent")
    labels = json.loads(labels_path.read_text(encoding="utf-8"))
    independent = attested(labels)
    if independent:
        validate_independent_review(labels, root)
    results, values = {}, {}
    for name, group in artifact["groups"].items():
        status = group["status"]
        if status == "completed" and require_independent and not independent:
            status = "awaiting_independent_review"
        result = {"status": status, "metrics": score_predictions(group["predictions"], labels) if status == "completed" else None}
        results[name] = result
        if result["metrics"] and name != "static":
            key = (group["model"], group["method"])
            values.setdefault(key, []).append(result["metrics"]["micro"]["promotions"]["f1"])
    variability = []
    for (model, method), scores in values.items():
        defined = [s for s in scores if s is not None]
        variability.append({"model": model, "method": method, "complete_repeats": len(scores), "defined_f1_repeats": len(defined), "mean_promotion_f1": statistics.mean(defined) if defined else None, "sample_stddev_promotion_f1": statistics.stdev(defined) if len(defined) > 1 else None})
    result = {"prediction_sha256": hashlib.sha256(predictions_path.read_bytes()).hexdigest(), "annotation_sha256": hashlib.sha256(labels_path.read_bytes()).hexdigest(), "independent_review_attested": independent, "groups": results, "repeat_variability": variability, "scope": "Repeat-level descriptive variation, not independent scenario replication or significance. Failed/incomplete repeats remain visible and are not scored as negatives."}
    usage={}
    for row in artifact["call_ledger"]:
        model=row["task"]["model"]
        counts=usage.setdefault(model,{"completed_calls":0,"noncompleted_tasks":0,"known_total_tokens":None,"calls_with_token_usage":0})
        if row["status"]=="completed":
            counts["completed_calls"]+=1
            tokens=(row.get("llm_run") or {}).get("total_tokens")
            if tokens is not None:
                counts["known_total_tokens"]=(counts["known_total_tokens"] or 0)+tokens
                counts["calls_with_token_usage"]+=1
        else:
            counts["noncompleted_tasks"]+=1
    result["provider_usage_once_per_response"]=usage
    write_new(output, result)
    return result


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)
    readiness = commands.add_parser("readiness")
    readiness.add_argument("--output", type=Path, required=True)
    plan = commands.add_parser("plan")
    plan.add_argument("--models", nargs="+", required=True)
    plan.add_argument("--repeats", type=int, default=3)
    plan.add_argument("--max-calls", type=int, default=60)
    plan.add_argument("--input-root", type=Path, required=True)
    plan.add_argument("--output", type=Path, required=True)
    run = commands.add_parser("run")
    run.add_argument("--plan", type=Path, required=True)
    run.add_argument("--input-root", type=Path, required=True)
    run.add_argument("--output", type=Path, required=True)
    score = commands.add_parser("score")
    score.add_argument("--predictions", type=Path, required=True)
    score.add_argument("--input-root", type=Path, required=True)
    score.add_argument("--annotations", type=Path, required=True)
    score.add_argument("--output", type=Path, required=True)
    score.add_argument("--allow-provisional", action="store_true")
    args = parser.parse_args()
    if args.command == "readiness":
        settings = Settings()
        result = {"created_at": utc_now(), "status": "configured" if settings.llm_configured else "awaiting_provider_configuration", "key_present": bool(settings.llm_api_key), "default_model_present": bool(settings.llm_model), "real_model_metrics": None, "scope": "Configuration inspection only; no provider request or model identity invented."}
        write_new(args.output, result)
        print(json.dumps(result,indent=2))
    elif args.command == "plan":
        result = make_plan(args.input_root,args.models,args.repeats,args.max_calls,Settings())
        write_new(args.output,result.model_dump())
        print(json.dumps({"planned_calls": len(result.models)*result.repeats*len(result.scenario_ids), "output":str(args.output)}))
    elif args.command == "run":
        path, report = asyncio.run(run_plan(args.plan,args.input_root,args.output,Settings()))
        print(json.dumps({"output":str(path), "attempted_calls":report["attempted_calls"], "statuses":{k:v["status"] for k,v in report["groups"].items()}},indent=2))
    else:
        result=score_runs(args.predictions,args.input_root,args.annotations,args.output,not args.allow_provisional)
        print(json.dumps({k:v["status"] for k,v in result["groups"].items()},indent=2))


if __name__ == "__main__":
    main()
