"""Run TrustLens on the public Kiro spec projects in benchmarks/open_source/repos.json.

Downloads requirements.md and design.md at the pinned commit with the GitHub CLI
(read-only, nothing is executed), runs analysis and prints each finding.
Run from backend/: python ../benchmarks/run_open_source.py static|hybrid
"""
import asyncio, hashlib, json, subprocess, sys
from pathlib import Path
from time import perf_counter

from trustlens.config import ROOT, Settings
from trustlens.ingestion import build_artifacts
from trustlens.models import AnalysisRequest, Snapshot
from trustlens.pipeline import automatic_analysis


def fetch(repo: str, commit: str, path: str) -> bytes:
    return subprocess.run(["gh", "api", f"repos/{repo}/contents/{path}?ref={commit}", "-H", "Accept: application/vnd.github.raw"], capture_output=True, check=True).stdout


method = sys.argv[1] if len(sys.argv) > 1 else "static"
settings = Settings()
results = []
for entry in json.loads((ROOT / "benchmarks/open_source/repos.json").read_text())["repos"]:
    files = [(f"{entry['spec_folder']}/{name}", fetch(entry["repository"], entry["commit"], f"{entry['spec_folder']}/{name}")) for name in entry["files"]]
    warnings: list[str] = []
    artifacts = build_artifacts(files, AnalysisRequest(source="benchmark", benchmark_id="open-source"), settings, warnings)
    snapshot = Snapshot(repository=entry["repository"], branch="main", revision=hashlib.sha256(b"".join(c for _, c in files)).hexdigest(), source="benchmark", scope="", artifacts=artifacts, warnings=warnings)
    started = perf_counter()
    try:
        analysis = asyncio.run(automatic_analysis(snapshot, settings, method))
    except Exception as exc:  # e.g. the documents exceed the model's context window
        results.append({"repository": entry["repository"], "role": entry["role"], "error": str(exc)[:200]})
        continue
    findings = [{"line": next(e.start_line for e in f.evidence if e.role == "generated_decision"), "decision": next(e.quote for e in f.evidence if e.role == "generated_decision").strip()[:200], "title": f.title[:120]} for f in analysis.findings]
    results.append({"repository": entry["repository"], "role": entry["role"], "seconds": round(perf_counter() - started, 3), "findings": findings})
print(json.dumps({"method": method, "results": results}, indent=1, ensure_ascii=False))
