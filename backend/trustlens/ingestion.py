"""Read text only. Repository content is never imported, installed or executed."""
import base64
import asyncio
import errno
import hashlib
import os
import re
import stat
from pathlib import Path, PurePosixPath
from urllib.parse import quote, urlparse

import httpx

from .config import ROOT, Settings
from .secret_scan import BIDI_CONTROLS, SECRET_DIRS, secret_kind, secret_path
from .models import AnalysisRequest, Artifact, Snapshot

EXTENSIONS = {".md", ".txt", ".pdf", ".py", ".ts", ".tsx", ".js", ".jsx", ".json", ".yaml", ".yml", ".toml", ".java", ".go", ".rs", ".sql", ".cs", ".css", ".html"}
EXCLUDED = {"node_modules", ".git", ".venv", "venv", "dist", "build", "vendor", "__pycache__"} | SECRET_DIRS
GIT_SHA = re.compile(r"[0-9a-f]{40}(?:[0-9a-f]{24})?")


class IngestionError(ValueError):
    pass


class UpstreamResponseError(IngestionError):
    """The repository host answered with something other than the documented API shape."""


def artifact_kind(path: str) -> str:
    name = path.lower()
    if "requirement" in name:
        return "requirements"
    if name.endswith((".pdf", ".md", ".txt")) and any(word in name for word in ("worksheet", "instructions")):
        return "requirements"
    if "spec" in name and name.endswith((".md", ".txt")):
        return "specification"
    if "test" in name:
        return "test"
    return "other" if name.endswith((".md", ".txt", ".pdf", ".json", ".yaml", ".toml")) else "code"


def selected(path: str, scope: str) -> bool:
    p = PurePosixPath(path)
    lower = path.lower()
    if p.is_absolute() or ".." in p.parts or any(part in EXCLUDED or part.lower() in EXCLUDED for part in p.parts):
        return False
    if any(part.startswith(".env") for part in p.parts) or any(x in lower for x in ("package-lock", "yarn.lock", "pnpm-lock")) or secret_path(path):
        return False
    return p.suffix.lower() in EXTENSIONS and (not scope or path == scope or path.startswith(scope + "/"))


def selected_for_request(path: str, request: AnalysisRequest) -> bool:
    return selected(path, "") and (selected(path, request.scope) or path in request.requirement_paths)


def baseline_selection(artifacts: list[Artifact], request: AnalysisRequest, warnings: list[str]) -> None:
    missing = set(request.requirement_paths) - {a.path for a in artifacts}
    if missing:
        def reason(path: str) -> str:
            found = next((w for w in warnings if path in w), None)
            return f"{path} ({found})" if found else f"{path} (not found in this repository snapshot)"
        raise IngestionError("A selected requirements baseline could not be included: " + "; ".join(reason(p) for p in sorted(missing)))
    for artifact in artifacts:
        if artifact.path in request.requirement_paths:
            artifact.kind = "requirements"
    if request.requirement_paths:
        warnings.append("Requirements baselines explicitly selected by repository path; authorship and approval remain unverified. Baselines are included alongside the generated-file scope.")


def source_byte_limit(path: str, settings: Settings) -> int:
    return settings.max_pdf_source_bytes if path.lower().endswith(".pdf") else settings.max_file_bytes


def decode_artifact(path: str, data: bytes, settings: Settings, warnings: list[str]) -> Artifact | None:
    if len(data) > source_byte_limit(path, settings):
        warnings.append(f"Skipped oversized file: {path}")
        return None
    if path.lower().endswith(".pdf"):
        from .pdf_text import extract_pdf
        try:
            result = extract_pdf(data, settings)
        except ValueError as exc:
            warnings.append(f"Skipped PDF {path}: {exc}")
            return None
        warnings.extend(f"{path}: {warning}" for warning in result.pop("warnings"))
        if not text_is_safe(path, result["content"], warnings):
            return None
        return Artifact(path=path, kind=artifact_kind(path), size_bytes=len(result["content"].encode()),
                        media_type="application/pdf", source_sha256=hashlib.sha256(data).hexdigest(),
                        source_size_bytes=len(data), **result)
    try:
        content = data.decode("utf-8")
    except UnicodeDecodeError:
        warnings.append(f"Skipped non-UTF-8 file: {path}")
        return None
    if "\x00" in content:
        warnings.append(f"Skipped binary file: {path}")
        return None
    if not text_is_safe(path, content, warnings):
        return None
    return Artifact(path=path, content=content, size_bytes=len(data), kind=artifact_kind(path))


def text_is_safe(path: str, content: str, warnings: list[str]) -> bool:
    """Drop files that look like they hold credentials; flag invisible bidi controls.

    Only the kind of credential is reported. The matched text is never stored,
    logged or included in a warning.
    """
    kind = secret_kind(content)
    if kind:
        warnings.append(f"Skipped {path}: it appears to contain a credential ({kind}). The file was not stored or sent for analysis.")
        return False
    if BIDI_CONTROLS.search(content):
        warnings.append(f"{path} contains invisible bidirectional control characters; displayed text may differ from its logical order. They are marked in the source viewer.")
    return True


PDF_NOTICE = "PDF text was extracted locally with page-to-line mappings. Quotes refer to extracted snapshot text; verify layout against the original PDF. Instruction-document classification does not verify human authorship or approval."


def build_artifacts(files: list[tuple[str, bytes]], request: AnalysisRequest, settings: Settings, warnings: list[str]) -> list[Artifact]:
    artifacts = []
    total = 0
    pdf_total = 0
    # Selected baselines never compete with scope files for the file cap.
    baselines = set(request.requirement_paths)
    other_slots = max(min(request.max_files, settings.max_files) - len(baselines), 0)
    others = 0
    partial = False
    for path, data in files:
        if not selected_for_request(path, request):
            continue
        baseline = path in baselines
        if not baseline and (partial or others >= other_slots):
            if not partial:
                warnings.append("Selection limit reached; this snapshot is partial.")
            partial = True
            if baselines <= {a.path for a in artifacts}:
                break
            continue
        if path.lower().endswith(".pdf"):
            pdf_total += len(data)
            if pdf_total > settings.max_pdf_total_bytes:
                warnings.append(f"Skipped PDF source-budget overflow: {path}")
                continue
        artifact = decode_artifact(path, data, settings, warnings)
        if artifact is None:
            continue
        if total + artifact.size_bytes > settings.max_total_bytes:
            if baseline:
                warnings.append(f"Skipped {path}: total input byte limit reached")
                continue
            if not partial:
                warnings.append("Selection limit reached; this snapshot is partial.")
            partial = True
            continue
        total += artifact.size_bytes
        others += not baseline
        artifacts.append(artifact)
    if not artifacts:
        raise IngestionError("No eligible UTF-8 files in this scope. Try a broader file or folder path.")
    if any(a.media_type == "application/pdf" for a in artifacts):
        warnings.append(PDF_NOTICE)
    baseline_selection(artifacts, request, warnings)
    return artifacts


def ingest_demo(request: AnalysisRequest, settings: Settings) -> Snapshot:
    root = ROOT / "demo_repository"
    files = [(p.relative_to(root).as_posix(), p.read_bytes()) for p in sorted(root.rglob("*")) if p.is_file() and not p.is_symlink() and selected_for_request(p.relative_to(root).as_posix(), request)]
    warnings: list[str] = []
    artifacts = build_artifacts(files, request, settings, warnings)
    digest = hashlib.sha256()
    for artifact in artifacts:
        digest.update(artifact.path.encode() + b"\0" + artifact.content.encode() + b"\0")
    return Snapshot(repository="trustlens / booking-service", branch="local-demo", revision=digest.hexdigest(), source="demo", scope=request.scope, artifacts=artifacts, warnings=warnings)


OPEN_FLAGS = os.O_RDONLY | getattr(os, "O_NOFOLLOW", 0) | getattr(os, "O_NONBLOCK", 0) | getattr(os, "O_BINARY", 0)


def read_contained(path: Path, root: Path):
    """Open ``path`` without following a final symlink and confirm what was opened.

    Returns a reader for the open file, or None when the opened object is not a
    single-link regular file whose real path (same device and inode) is inside root.
    This closes the check-then-open gap for symlink swaps, FIFOs and hard links.
    """
    try:
        fd = os.open(path, OPEN_FLAGS)
    except OSError as exc:
        # O_NOFOLLOW reports a symlink swapped in after the walk as ELOOP (EMLINK on some BSDs).
        if exc.errno in {errno.ELOOP, errno.EMLINK}:
            return None
        raise
    source = os.fdopen(fd, "rb")
    try:
        opened = os.fstat(source.fileno())
        real = Path(os.path.realpath(path))
        if not stat.S_ISREG(opened.st_mode) or opened.st_nlink > 1 or not real.is_relative_to(root):
            source.close()
            return None
        named = os.stat(real, follow_symlinks=False)
        if (named.st_dev, named.st_ino) != (opened.st_dev, opened.st_ino):
            source.close()
            return None
    except BaseException:
        source.close()
        raise

    def read(limit: int) -> bytes:
        with source:
            return source.read(limit)
    return read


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
                if selected_for_request(relative, request) and safe(path) and path.is_file():
                    data = read_contained(path, root)
                    if data is None:
                        warnings.append(f"Skipped non-regular, hard-linked or relocated file: {relative}")
                        continue
                    yield relative, data(source_byte_limit(relative, settings) + 1)

    try:
        artifacts = build_artifacts(files(), request, settings, warnings)
    except OSError as exc:
        raise IngestionError("A selected local file could not be read; check access and retry the snapshot.") from exc
    digest = hashlib.sha256()
    for artifact in artifacts:
        digest.update(artifact.path.encode() + b"\0" + artifact.content.encode() + b"\0")
        if artifact.source_sha256:
            digest.update(artifact.source_sha256.encode() + b"\0")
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
        async def fetch(path: str, **kwargs):
            # Immutable GETs may be retried after an interrupted transfer. This
            # never retries inference or changes the selected commit/provider.
            for attempt in range(2):
                try:
                    response = await client.get(path, **kwargs)
                    if response.status_code >= 500 and attempt == 0:
                        await asyncio.sleep(.2)
                        continue
                    return response
                except httpx.RequestError:
                    if attempt:
                        raise
            raise AssertionError("unreachable")

        async def get(path: str):
            response = await fetch(path)
            if response.status_code != 200:
                messages = {404: "Repository or branch not found.", 403: "GitHub access denied or rate limit reached.", 429: "GitHub rate limit reached."}
                raise IngestionError(messages.get(response.status_code, f"GitHub returned HTTP {response.status_code}."))
            return response.json()

        try:
            metadata = await get(prefix)
            if metadata.get("private") is not False:
                raise IngestionError("This milestone supports public repositories only.")
            commit = await get(f"{prefix}/commits/{quote(request.branch, safe='')}")
            revision = commit["sha"]
            tree_sha = commit["commit"]["tree"]["sha"]
            if not isinstance(tree_sha, str) or not isinstance(revision, str):
                raise TypeError("commit sha")
            tree = await get(f"{prefix}/git/trees/{quote(tree_sha, safe='')}?recursive=1")
            if tree.get("truncated"):
                raise IngestionError("GitHub truncated this repository tree. Choose a smaller repository for this milestone.")
            artifacts = []
            total = 0
            pdf_total = 0
            fetched = 0
            # Undecodable blobs do not become artifacts, so bound fetches separately
            # to protect the GitHub rate limit.
            fetch_limit = 3 * min(request.max_files, settings.max_files)
            baselines = set(request.requirement_paths)
            other_slots = max(min(request.max_files, settings.max_files) - len(baselines), 0)
            others = 0
            partial = False
            for item in sorted(tree["tree"], key=lambda x: x["path"]):
                path = item["path"]
                if not isinstance(path, str):
                    raise TypeError("tree path")
                if item["type"] != "blob" or item.get("mode") not in {"100644", "100755"} or not selected_for_request(path, request):
                    continue
                baseline = path in baselines
                limit = source_byte_limit(path, settings)
                if item.get("size", limit + 1) > limit:
                    warnings.append(f"Skipped oversized file: {path}")
                    continue
                if not baseline and (partial or others >= other_slots):
                    if not partial:
                        warnings.append("Selection limit reached; this snapshot is partial.")
                    partial = True
                    if baselines <= {a.path for a in artifacts}:
                        break
                    continue
                if path.lower().endswith(".pdf") and pdf_total + item["size"] > settings.max_pdf_total_bytes:
                    warnings.append(f"Skipped PDF source-budget overflow: {path}")
                    continue
                fetched += 1
                if fetched > fetch_limit:
                    warnings.append("GitHub file-read limit reached; this snapshot is partial.")
                    break
                if path.lower().endswith(".pdf"):
                    # Avoid base64 expansion for binary documents; keep the request on
                    # the pinned GitHub blob endpoint and never forward credentials.
                    response = await fetch(f"{prefix}/git/blobs/{quote(item['sha'], safe='')}", headers={"Accept": "application/vnd.github.raw+json"})
                    if response.status_code != 200:
                        raise IngestionError(f"GitHub could not read PDF blob (HTTP {response.status_code}).")
                    data = response.content
                    if response.headers.get("content-type", "").startswith("application/json"):
                        blob = response.json()
                        if blob.get("encoding") != "base64":
                            raise IngestionError("GitHub returned an unsupported PDF blob encoding.")
                        data = base64.b64decode(blob["content"], validate=True)
                    if hashlib.sha1(b"blob " + str(len(data)).encode() + b"\0" + data).hexdigest() != item["sha"]:
                        raise IngestionError("PDF blob checksum disagrees with the pinned GitHub tree.")
                else:
                    blob = await get(f"{prefix}/git/blobs/{quote(item['sha'], safe='')}")
                    if blob.get("encoding") != "base64":
                        warnings.append(f"Skipped unsupported encoding: {path}")
                        continue
                    data = base64.b64decode(blob["content"])
                if path.lower().endswith(".pdf"):
                    pdf_total += len(data)
                artifact = await asyncio.to_thread(decode_artifact, path, data, settings, warnings)
                if artifact is None:
                    continue
                if total + artifact.size_bytes > settings.max_total_bytes:
                    if baseline:
                        warnings.append(f"Skipped {path}: total input byte limit reached")
                        continue
                    if not partial:
                        warnings.append("Selection limit reached; this snapshot is partial.")
                    partial = True
                    continue
                total += artifact.size_bytes
                others += not baseline
                artifacts.append(artifact)
        except IngestionError:
            raise
        except (KeyError, TypeError, ValueError, AttributeError) as exc:
            # Malformed JSON or an unexpected API shape; never a bare server error.
            raise UpstreamResponseError("GitHub returned an unexpected response. No review was saved; retry later.") from exc
    if not artifacts:
        raise IngestionError("No eligible readable files in this scope. Try a broader file or folder path.")
    if any(a.media_type == "application/pdf" for a in artifacts):
        warnings.append(PDF_NOTICE)
    baseline_selection(artifacts, request, warnings)
    return Snapshot(repository=f"{owner} / {repo}", branch=request.branch, revision=revision, source="github", scope=request.scope, artifacts=artifacts, warnings=warnings)

