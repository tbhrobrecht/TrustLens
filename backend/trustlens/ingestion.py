"""Read text only. Repository content is never imported, installed or executed."""
import base64
import hashlib
import os
import re
from pathlib import Path, PurePosixPath
from urllib.parse import quote, urlparse

import httpx

from .config import ROOT, Settings
from .models import AnalysisRequest, Artifact, Snapshot

EXTENSIONS = {".md", ".txt", ".py", ".ts", ".tsx", ".js", ".jsx", ".json", ".yaml", ".yml", ".toml", ".java", ".go", ".rs", ".sql", ".cs", ".css", ".html"}
EXCLUDED = {"node_modules", ".git", ".venv", "venv", "dist", "build", "vendor", "__pycache__", ".aws", ".ssh", ".local"}


class IngestionError(ValueError):
    pass


def artifact_kind(path: str) -> str:
    name = path.lower()
    if "requirement" in name:
        return "requirements"
    if "spec" in name and name.endswith((".md", ".txt")):
        return "specification"
    if "test" in name:
        return "test"
    return "other" if name.endswith((".md", ".txt", ".json", ".yaml", ".toml")) else "code"


def selected(path: str, scope: str) -> bool:
    p = PurePosixPath(path)
    lower = path.lower()
    if p.is_absolute() or ".." in p.parts or any(part in EXCLUDED for part in p.parts):
        return False
    if any(part.startswith(".env") for part in p.parts) or any(x in lower for x in ("secret", "credential", "private_key", "package-lock", "yarn.lock", "pnpm-lock")):
        return False
    return p.suffix.lower() in EXTENSIONS and (not scope or path == scope or path.startswith(scope + "/"))


def build_artifacts(files: list[tuple[str, bytes]], request: AnalysisRequest, settings: Settings, warnings: list[str]) -> list[Artifact]:
    artifacts = []
    total = 0
    for path, data in files:
        if not selected(path, request.scope):
            continue
        if len(data) > settings.max_file_bytes:
            warnings.append(f"Skipped oversized file: {path}")
            continue
        if total + len(data) > settings.max_total_bytes or len(artifacts) >= min(request.max_files, settings.max_files):
            warnings.append("Selection limit reached; this snapshot is partial.")
            break
        try:
            content = data.decode("utf-8")
        except UnicodeDecodeError:
            warnings.append(f"Skipped non-UTF-8 file: {path}")
            continue
        if "\x00" in content:
            warnings.append(f"Skipped binary file: {path}")
            continue
        total += len(data)
        artifacts.append(Artifact(path=path, content=content, size_bytes=len(data), kind=artifact_kind(path)))
    if not artifacts:
        raise IngestionError("No eligible UTF-8 files in this scope. Try a broader file or folder path.")
    return artifacts


def ingest_demo(request: AnalysisRequest, settings: Settings) -> Snapshot:
    root = ROOT / "demo_repository"
    files = [(p.relative_to(root).as_posix(), p.read_bytes()) for p in sorted(root.rglob("*")) if p.is_file() and not p.is_symlink() and selected(p.relative_to(root).as_posix(), request.scope)]
    warnings: list[str] = []
    artifacts = build_artifacts(files, request, settings, warnings)
    digest = hashlib.sha256()
    for artifact in artifacts:
        digest.update(artifact.path.encode() + b"\0" + artifact.content.encode() + b"\0")
    return Snapshot(repository="trustlens / booking-service", branch="local-demo", revision=digest.hexdigest(), source="demo", scope=request.scope, artifacts=artifacts, warnings=warnings)


def ingest_local(request: AnalysisRequest, settings: Settings) -> Snapshot:
    """Only the server-configured root is accessible; no client-supplied disk paths."""
    if not settings.local_root:
        raise IngestionError("Set TRUSTLENS_LOCAL_ROOT to the local repository directory on the backend server.")
    root = Path(settings.local_root).resolve()
    if not root.is_dir():
        raise IngestionError("TRUSTLENS_LOCAL_ROOT must be an existing directory.")
    warnings = ["Local working-tree snapshot, identified by selected-content SHA-256; not a Git commit or verified authorship. Files may change during acquisition."]

    def safe(path: Path) -> bool:
        return not path.is_symlink() and not getattr(path, "is_junction", lambda: False)() and path.resolve().is_relative_to(root)

    def files():
        scanned = 0
        def unreadable(error):
            raise error
        for folder, directories, names in os.walk(root, followlinks=False, onerror=unreadable):
            scanned += 1
            if scanned > 10000:
                warnings.append("Local scan limit reached; this snapshot is partial.")
                return
            directories[:] = sorted(d for d in directories if d not in EXCLUDED and safe(Path(folder) / d))
            for name in sorted(names):
                scanned += 1
                if scanned > 10000:
                    warnings.append("Local scan limit reached; this snapshot is partial.")
                    return
                path = Path(folder) / name
                relative = path.relative_to(root).as_posix()
                if selected(relative, request.scope) and safe(path) and path.is_file():
                    with path.open("rb") as source:
                        yield relative, source.read(settings.max_file_bytes + 1)

    try:
        artifacts = build_artifacts(files(), request, settings, warnings)
    except OSError as exc:
        raise IngestionError("A selected local file could not be read; check access and retry the snapshot.") from exc
    digest = hashlib.sha256()
    for artifact in artifacts:
        digest.update(artifact.path.encode() + b"\0" + artifact.content.encode() + b"\0")
    return Snapshot(repository="local / " + root.name, branch="working-tree", revision=digest.hexdigest(), source="local", scope=request.scope, artifacts=artifacts, warnings=warnings)


def parse_github_url(url: str) -> tuple[str, str]:
    parsed = urlparse(url)
    if parsed.scheme != "https" or parsed.netloc != "github.com" or parsed.query or parsed.fragment:
        raise IngestionError("Use a public repository URL: https://github.com/owner/repository")
    parts = parsed.path.strip("/").split("/")
    if len(parts) != 2 or not all(re.fullmatch(r"[A-Za-z0-9_.-]+", p) and p not in {".", ".."} for p in parts):
        raise IngestionError("Use the repository root URL, without a branch or file path")
    return parts[0], parts[1].removesuffix(".git")


async def ingest_github(request: AnalysisRequest, settings: Settings, transport=None) -> Snapshot:
    owner, repo = parse_github_url(request.repository_url)
    headers = {"Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28"}
    if settings.github_token:
        headers["Authorization"] = f"Bearer {settings.github_token}"
    prefix = f"/repos/{owner}/{repo}"
    warnings: list[str] = []
    async with httpx.AsyncClient(base_url="https://api.github.com", headers=headers, timeout=30, follow_redirects=False, transport=transport) as client:
        async def get(path: str):
            response = await client.get(path)
            if response.status_code != 200:
                messages = {404: "Repository or branch not found.", 403: "GitHub access denied or rate limit reached.", 429: "GitHub rate limit reached."}
                raise IngestionError(messages.get(response.status_code, f"GitHub returned HTTP {response.status_code}."))
            return response.json()

        metadata = await get(prefix)
        if metadata.get("private") is not False:
            raise IngestionError("This milestone supports public repositories only.")
        commit = await get(f"{prefix}/commits/{quote(request.branch, safe='')}")
        revision = commit["sha"]
        tree_sha = commit["commit"]["tree"]["sha"]
        tree = await get(f"{prefix}/git/trees/{tree_sha}?recursive=1")
        if tree.get("truncated"):
            raise IngestionError("GitHub truncated this repository tree. Choose a smaller repository for this milestone.")
        files = []
        total = 0
        for item in sorted(tree["tree"], key=lambda x: x["path"]):
            path = item["path"]
            if item["type"] != "blob" or item.get("mode") not in {"100644", "100755"} or not selected(path, request.scope):
                continue
            if item.get("size", settings.max_file_bytes + 1) > settings.max_file_bytes:
                warnings.append(f"Skipped oversized file: {path}")
                continue
            if len(files) >= min(request.max_files, settings.max_files) or total + item["size"] > settings.max_total_bytes:
                warnings.append("Selection limit reached; this snapshot is partial.")
                break
            blob = await get(f"{prefix}/git/blobs/{quote(item['sha'], safe='')}")
            if blob.get("encoding") != "base64":
                warnings.append(f"Skipped unsupported encoding: {path}")
                continue
            data = base64.b64decode(blob["content"])
            total += len(data)
            files.append((path, data))
    artifacts = build_artifacts(files, request, settings, warnings)
    return Snapshot(repository=f"{owner} / {repo}", branch=request.branch, revision=revision, source="github", scope=request.scope, artifacts=artifacts, warnings=warnings)

