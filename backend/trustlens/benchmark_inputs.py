"""Read bounded synthetic detector inputs only. No annotation loading here."""
import hashlib
import json
from pathlib import Path

from .config import ROOT, Settings
from .ingestion import IngestionError, build_artifacts
from .models import AnalysisRequest, Snapshot

INPUT_ROOT = ROOT / "benchmarks" / "inputs"


def list_benchmarks(root: Path = INPUT_ROOT) -> list[dict]:
    return json.loads((root / "index.json").read_text(encoding="utf-8"))


def load_benchmark(request: AnalysisRequest, settings: Settings, root: Path = INPUT_ROOT) -> Snapshot:
    entries = list_benchmarks(root)
    if request.benchmark_id not in {entry["id"] for entry in entries}:
        raise IngestionError("Unknown benchmark scenario. Select one of the bundled synthetic scenarios.")
    folder = root / request.benchmark_id
    if not folder.resolve().is_relative_to(root.resolve()) or folder.is_symlink():
        raise IngestionError("Invalid benchmark path")
    # Bundled synthetic inputs have canonical LF text on every checkout host.
    # GitHub snapshots retain their original bytes; this affects fixtures only.
    files = [(p.relative_to(folder).as_posix(), p.read_bytes().replace(b"\r\n", b"\n")) for p in sorted(folder.rglob("*")) if p.is_file() and not p.is_symlink() and not any(parent.is_symlink() for parent in p.parents)]
    warnings = ["Synthetic research input. Ground-truth annotations are not included in this snapshot."]
    artifacts = build_artifacts(files, request, settings, warnings)
    digest = hashlib.sha256()
    for artifact in artifacts:
        digest.update(artifact.path.encode() + b"\0" + artifact.content.encode() + b"\0")
    return Snapshot(repository="benchmark / " + request.benchmark_id, branch="synthetic-v1", revision=digest.hexdigest(), source="benchmark", scope=request.scope, artifacts=artifacts, warnings=warnings)
