"""Reproducible live structured-output check and paired static/semantic comparison.

Only bundled synthetic input is sent. No labels or expected findings enter prompts.
Exit codes: 0 validated inference for every case, 1 inference failed, 2 unavailable.
"""
import argparse
import asyncio
import hashlib
import json
from pathlib import Path
from urllib.parse import urlsplit

from .analysis import AnalysisError, analysis_prompt
from .config import ROOT, Settings
from .token_budget import budget_identity
from .ingestion import ingest_local
from .llm_status import probe_llm
from .models import AnalysisRequest
from .persistence_time import utc_now
from .pipeline import automatic_analysis

CASES = ("authorized", "unauthorized", "ambiguous")


def comparison_snapshot(case: str, settings: Settings):
    if case not in CASES:
        raise ValueError("Unknown smoke fixture")
    config = settings.model_copy(update={"local_root": str(ROOT / "benchmarks/local_llm" / case)})
    return ingest_local(AnalysisRequest(source="local"), config)


async def run_smoke(settings: Settings, transport=None) -> dict:
    from .analysis import OpenAICompatibleEngine
    readiness = await probe_llm(settings, transport)
    rows = []
    for case in CASES:
        snapshot = comparison_snapshot(case, settings)
        static = await automatic_analysis(snapshot, settings, "static")
        row = {"case": case, "revision": snapshot.revision, "static": static.model_dump(mode="json"), "semantic_status": "skipped", "semantic": None}
        if not readiness["configured"] or readiness["reachable"] is False or readiness["model_available"] is False:
            row["error_code"] = readiness["error_code"] or "not_configured"
        else:
            try:
                async with asyncio.timeout(settings.llm_timeout_seconds):
                    semantic = await automatic_analysis(snapshot, settings, "llm_only", OpenAICompatibleEngine(settings, transport))
                assert semantic.snapshot.artifacts == static.snapshot.artifacts
                assert semantic.snapshot.revision == static.snapshot.revision
                row.update(semantic_status="verified", semantic=semantic.model_dump(mode="json"))
            except (AnalysisError, TimeoutError) as exc:
                row.update(semantic_status="failed", error_code=exc.code if isinstance(exc, AnalysisError) else "timeout", error=str(exc))
        rows.append(row)
    verified = all(row["semantic_status"] == "verified" for row in rows)
    readiness["inference_verified"] = True if verified else False if any(row["semantic_status"] == "failed" for row in rows) else None
    if verified:
        readiness.update(reachable=True, model_available=True, verified_at=utc_now(), error_code=None)
    return {"created_at": utc_now(), "status": "verified" if verified else "failed" if any(row["semantic_status"] == "failed" for row in rows) else "unavailable",
            "readiness": readiness, "model": settings.llm_model,
            "provider_sha256": hashlib.sha256(settings.llm_base_url.encode()).hexdigest(),
            "prompt_sha256": hashlib.sha256(analysis_prompt(settings).encode()).hexdigest(),
            "budget": {**budget_identity(settings), "timeout_seconds": settings.llm_timeout_seconds, "context_window": settings.llm_context_window, "output_scope": settings.llm_output_scope, "max_output_tokens": settings.llm_max_output_tokens, "temperature": settings.llm_temperature, "extra_body_sha256": hashlib.sha256(json.dumps(settings.llm_extra_body, sort_keys=True).encode()).hexdigest(), "retries": 0},
            "comparison": rows,
            "scope": "Three first-party synthetic cases; identical selected source per method. Verified means schema and evidence validated, not correct or complete detection. No fallback, repository execution, human authorization or effectiveness claim."}


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--base-url", help="Explicit OpenAI-compatible endpoint; defaults to configured URL")
    parser.add_argument("--model", help="Defaults to configured model, or qwen3:8b")
    parser.add_argument("--allow-remote", action="store_true", help="Permit synthetic smoke input to an explicitly configured remote endpoint")
    parser.add_argument("--output", type=Path, default=ROOT / ".local/ollama-smoke.json")
    args = parser.parse_args()
    settings = Settings()
    updates = {"llm_model": args.model or settings.llm_model or "qwen3:8b"}
    if args.base_url:
        updates["llm_base_url"] = args.base_url
    # Revalidate command-line overrides, including URL restrictions.
    settings = Settings(_env_file=None, **{**settings.model_dump(), **updates})
    if urlsplit(settings.llm_base_url).hostname not in {"localhost", "127.0.0.1", "::1"} and not args.allow_remote:
        parser.error("Remote smoke endpoints require --allow-remote; no request sent")
    result = asyncio.run(run_smoke(settings))
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(json.dumps(result, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
    print(json.dumps({"status": result["status"], "readiness": result["readiness"], "comparison": [{"case": row["case"], "static_findings": len(row["static"]["findings"]), "semantic_status": row["semantic_status"], "semantic_findings": len(row["semantic"]["findings"]) if row["semantic"] else None} for row in result["comparison"]], "report": str(args.output)}, indent=2))
    raise SystemExit({"verified": 0, "failed": 1, "unavailable": 2}[result["status"]])


if __name__ == "__main__":
    main()
