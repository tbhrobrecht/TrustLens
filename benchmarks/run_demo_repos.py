"""Score TrustLens on benchmarks/demo_repos against annotations/demo-repos.json.

Run from backend/: python ../benchmarks/run_demo_repos.py static|hybrid [inputs-folder answer-key.json]
"""
import asyncio, json, sys
from time import perf_counter
from trustlens.benchmark_inputs import load_benchmark, list_benchmarks
from trustlens.config import Settings, ROOT
from trustlens.models import AnalysisRequest
from trustlens.pipeline import automatic_analysis

method = sys.argv[1]
root = ROOT / "benchmarks" / (sys.argv[2] if len(sys.argv) > 2 else "demo_repos")
key = {s["id"]: s for s in json.loads((ROOT / "benchmarks/annotations" / (sys.argv[3] if len(sys.argv) > 3 else "demo-repos.json")).read_text())["scenarios"]}
settings = Settings()
rows = []
for entry in list_benchmarks(root):
    k = key[entry["id"]]
    where = {}
    for line, spec in k["code_lines"].items():
        path, nums = spec.split(":")
        for n in nums.split(","): where[f"{path}:{n}"] = line
    for line in [*k["decisions"], *k["authorized"]]: where[f"{k['spec']}:{line}"] = line
    t = perf_counter()
    snap = load_benchmark(AnalysisRequest(source="benchmark", benchmark_id=entry["id"]), settings, root)
    a = asyncio.run(automatic_analysis(snap, settings, method))
    ms = (perf_counter() - t) * 1000
    findings = []
    for f in a.findings:
        cites = [f"{e.path}:{e.start_line}" for e in f.evidence if e.role == "generated_decision"]
        hits = sorted({where[c] for c in cites if c in where})
        good = [h for h in hits if h in k["decisions"]]
        findings.append({"title": f.title, "cites": cites, "matches": good, "verdict": "hit" if good else ("authorized" if hits else "noise")})
    found = sorted({m for f in findings for m in f["matches"]}, key=int)
    rows.append({"id": entry["id"], "seconds": round(ms / 1000, 2), "planted": len(k["decisions"]), "found": found,
                 "missed": [k["decisions"][l] for l in k["decisions"] if l not in found], "findings": len(findings),
                 "false_alarms": sum(f["verdict"] != "hit" for f in findings), "detail": findings})
planted = sum(r["planted"] for r in rows); found = sum(len(r["found"]) for r in rows)
n = sum(r["findings"] for r in rows); fa = sum(r["false_alarms"] for r in rows)
print(json.dumps({"method": method, "model": settings.llm_model if method != "static" else None, "repos": rows,
                  "total": {"planted": planted, "found": found, "recall": round(found / planted, 3), "findings": n, "false_alarms": fa,
                            "precision": round((n - fa) / n, 3) if n else None}}, indent=1))
