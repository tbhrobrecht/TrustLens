import asyncio
import base64

import httpx
import pytest

from trustlens.ingestion import IngestionError, build_artifacts, ingest_github, parse_github_url, selected
from trustlens.models import AnalysisRequest


@pytest.mark.parametrize("url", ["http://github.com/a/b", "https://github.com.evil.test/a/b", "https://user@github.com/a/b", "https://github.com/a/b/tree/main", "https://localhost/a/b", "https://github.com/../b", "https://github.com/a/b?token=x"])
def test_only_canonical_public_github_urls(url):
    with pytest.raises(IngestionError):
        parse_github_url(url)


def test_scope_and_sensitive_file_exclusions():
    for path in (".env", ".env.local", "config/credentials.json", "src/private_key.py", "node_modules/a.py", "../escape.py", "image.png", "package-lock.json"):
        assert not selected(path, "")
    assert selected("src/main.py", "src")
    assert selected("src/main.py", "src/main.py")
    assert not selected("src-other/main.py", "src")


def test_file_byte_and_count_limits(settings):
    settings.max_file_bytes = 100
    settings.max_total_bytes = 100
    warnings = []
    artifacts = build_artifacts([("a.py", b"x" * 101), ("b.py", b"\xff"), ("c.py", b"hello"), ("d.py", b"world")], AnalysisRequest(max_files=1), settings, warnings)
    assert [a.path for a in artifacts] == ["c.py"]
    assert any("oversized" in w for w in warnings)
    assert any("non-UTF-8" in w for w in warnings)
    assert any("partial" in w for w in warnings)


def github_transport(*, private=False, truncated=False):
    calls = []
    def handler(request):
        assert request.method == "GET"
        assert request.url.host == "api.github.com"
        path = request.url.path
        calls.append(path)
        if path == "/repos/owner/repo":
            data = {"private": private}
        elif "/commits/" in path:
            data = {"sha": "pinned-commit", "commit": {"tree": {"sha": "tree-at-commit"}}}
        elif "/git/trees/" in path:
            data = {"truncated": truncated, "tree": [{"path": "requirements.md", "type": "blob", "mode": "100644", "size": 5, "sha": "blob-sha"}, {"path": "link.py", "type": "blob", "mode": "120000", "size": 5, "sha": "symlink"}, {"path": ".env", "type": "blob", "mode": "100644", "size": 5, "sha": "secret"}]}
        elif path.endswith("/git/blobs/blob-sha"):
            data = {"encoding": "base64", "content": base64.b64encode(b"hello").decode()}
        else:
            raise AssertionError(f"Unexpected request: {path}")
        return httpx.Response(200, json=data)
    return httpx.MockTransport(handler), calls


def test_github_reads_only_commit_pinned_blobs_and_no_symlinks(settings):
    transport, calls = github_transport()
    snapshot = asyncio.run(ingest_github(AnalysisRequest(source="github", repository_url="https://github.com/owner/repo", branch="feature/review"), settings, transport))
    assert snapshot.revision == "pinned-commit"
    assert [a.path for a in snapshot.artifacts] == ["requirements.md"]
    assert "/repos/owner/repo/git/trees/tree-at-commit" in calls
    assert not any("symlink" in p or "secret" in p for p in calls)


@pytest.mark.parametrize("options", [{"private": True}, {"truncated": True}])
def test_private_or_truncated_repositories_are_rejected(settings, options):
    transport, _ = github_transport(**options)
    with pytest.raises(IngestionError):
        asyncio.run(ingest_github(AnalysisRequest(source="github", repository_url="https://github.com/owner/repo"), settings, transport))


def test_github_rate_limit_is_actionable(settings):
    with pytest.raises(IngestionError, match="rate limit"):
        asyncio.run(ingest_github(AnalysisRequest(source="github", repository_url="https://github.com/owner/repo"), settings, httpx.MockTransport(lambda _: httpx.Response(403))))



def test_selected_baseline_is_not_dropped_by_file_cap(settings):
    files = [(f"src/f{i:02}.py", b"x = 1\n") for i in range(40)] + [("zdocs/requirements.md", b"# Requirements\n- Must work.\n")]
    warnings = []
    artifacts = build_artifacts(files, AnalysisRequest(scope="src", requirement_paths=["zdocs/requirements.md"], max_files=30), settings, warnings)
    paths = [a.path for a in artifacts]
    assert len(paths) == 30 and "zdocs/requirements.md" in paths
    assert next(a for a in artifacts if a.path == "zdocs/requirements.md").kind == "requirements"
    assert sum("partial" in w for w in warnings) == 1


def test_missing_baseline_error_names_the_real_reason(settings):
    settings.max_file_bytes = 10
    with pytest.raises(IngestionError) as error:
        build_artifacts([("src/a.py", b"x"), ("docs/req.md", b"y" * 50)], AnalysisRequest(scope="src", requirement_paths=["docs/req.md", "docs/none.md"]), settings, [])
    assert "docs/req.md (Skipped oversized file: docs/req.md)" in str(error.value)
    assert "docs/none.md (not found" in str(error.value)
