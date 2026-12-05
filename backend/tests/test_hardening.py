"""Security and reliability hardening: hosts, CSRF, body caps, secrets, local reads,
event-loop offloading, discovery cost, PDF worker isolation, GitHub robustness."""
import asyncio
import base64
import os
import sys
import time
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from trustlens import pdf_text
from trustlens.api import create_app
from trustlens.config import ROOT
from trustlens.discovery import discover_assumptions, tokens
from trustlens.hardening import CSRF_HEADER, allowed_hosts
from trustlens.secret_scan import secret_kind, secret_path
from trustlens.ingestion import IngestionError, UpstreamResponseError, build_artifacts, ingest_github, ingest_local, read_contained, selected
from trustlens.models import AnalysisRequest, Artifact, Snapshot

# Assembled at runtime so this file never contains a credential-shaped literal.
FAKE_GITHUB_TOKEN = "ghp" + "_" + "A1b2C3d4" * 5
FAKE_AWS_KEY = "AKIA" + "Q" * 16
FAKE_PRIVATE_KEY = "-----BEGIN " + "RSA PRIVATE KEY-----\nMIIB\n-----END RSA PRIVATE KEY-----"


def demo_finding_ids(client):
    analysis = client.post("/api/analyses", json={"source": "demo"}).json()
    return analysis["id"], [f["id"] for f in analysis["findings"]]


# --- #1 DNS rebinding -----------------------------------------------------------

@pytest.mark.parametrize("host", ["127.0.0.1:8000", "localhost:5173", "[::1]:8000", "localhost"])
def test_loopback_hosts_are_served(client, host):
    assert client.get("/api/health", headers={"Host": host}).status_code == 200


@pytest.mark.parametrize("host", ["attacker.example:8000", "attacker.example", "127.0.0.1.nip.io", "localhost.attacker.example"])
def test_rebinding_hosts_are_refused(client, host):
    assert client.get("/api/analyses", headers={"Host": host}).status_code == 400
    assert client.post("/api/analyses", json={"source": "demo"}, headers={"Host": host}).status_code == 400


def test_allowed_hosts_are_configurable(settings):
    settings.allowed_hosts = "review.test, testserver"
    with TestClient(create_app(settings)) as client:
        assert client.get("/api/health", headers={"Host": "review.test:8000"}).status_code == 200
        assert client.get("/api/health", headers={"Host": "localhost"}).status_code == 400
    assert allowed_hosts("::1,LocalHost") == ["[::1]", "localhost"]


# --- #6 CSRF ---------------------------------------------------------------------

@pytest.mark.parametrize("value", ["", "0", "yes"])
def test_state_changing_requests_need_the_trustlens_header(client, value):
    response = client.post("/api/llm/verify", headers={CSRF_HEADER: value, "Origin": "https://evil.example"})
    assert response.status_code == 403
    assert client.post("/api/analyses", json={"source": "demo"}, headers={CSRF_HEADER: value}).status_code == 403
    assert client.get("/api/analyses").json() == []


def test_header_is_not_needed_for_reads_and_is_allowed_by_cors(client):
    raw = TestClient(client.app, headers={CSRF_HEADER: ""})
    assert raw.get("/api/health").status_code == 200
    preflight = client.options("/api/analyses", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "content-type,x-trustlens"})
    assert preflight.status_code == 200
    assert "x-trustlens" in preflight.headers["access-control-allow-headers"].lower()
    foreign = client.options("/api/analyses", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST", "Access-Control-Request-Headers": "x-trustlens"})
    assert "access-control-allow-origin" not in foreign.headers


def test_decisions_without_header_are_refused(client):
    analysis_id, ids = demo_finding_ids(client)
    response = client.post(f"/api/analyses/{analysis_id}/findings/{ids[0]}/decisions", json={"action": "approved", "reviewer": "Mallory", "note": "forged"}, headers={CSRF_HEADER: ""})
    assert response.status_code == 403
    assert all(f["decisions"] == [] for f in client.get(f"/api/analyses/{analysis_id}").json()["findings"])


# --- #7 request size, field lengths, append-only caps --------------------------------

def test_declared_oversized_body_is_refused_before_parsing(client):
    response = client.post("/api/analyses", content=b"{" + b" " * 70_000 + b"}", headers={"Content-Type": "application/json"})
    assert response.status_code == 413
    assert "too large" in response.json()["detail"]


def test_streamed_oversized_body_is_refused(client):
    def chunks():
        for _ in range(20):
            yield b" " * 8_000
    response = client.post("/api/analyses", content=chunks(), headers={"Content-Type": "application/json"})
    assert response.status_code == 413


def test_body_limit_is_configurable_and_normal_bodies_pass(settings):
    settings.max_request_bytes = 1_000
    with TestClient(create_app(settings)) as client:
        assert client.post("/api/analyses", json={"source": "demo"}).status_code == 201
        assert client.post("/api/analyses", json={"source": "demo", "scope": "x" * 2_000}).status_code == 413


def test_ids_and_labels_have_length_limits(client):
    analysis_id, ids = demo_finding_ids(client)
    long_id = "a" * 129
    link = client.post(f"/api/analyses/{analysis_id}/assumption-map/links", json={"upstream_id": long_id, "downstream_id": ids[0], "reviewer": "Alex"})
    assert link.status_code == 422
    area = client.post(f"/api/analyses/{analysis_id}/findings/{long_id}/area", json={"label": "Billing", "reviewer": "Alex"})
    assert area.status_code == 422
    label = client.post(f"/api/analyses/{analysis_id}/findings/{ids[0]}/area", json={"label": "x" * 41, "reviewer": "Alex"})
    assert label.status_code == 422


def test_append_only_records_are_capped_per_analysis(settings):
    settings.max_records_per_analysis = 2
    with TestClient(create_app(settings)) as client:
        analysis_id, ids = demo_finding_ids(client)
        decision = {"action": "clarify", "reviewer": "Alex", "note": "Need detail"}
        for _ in range(2):
            assert client.post(f"/api/analyses/{analysis_id}/findings/{ids[0]}/decisions", json=decision).status_code == 201
        capped = client.post(f"/api/analyses/{analysis_id}/findings/{ids[0]}/decisions", json=decision)
        assert capped.status_code == 429
        assert "limit" in capped.json()["detail"]

        for _ in range(2):
            assert client.post(f"/api/analyses/{analysis_id}/findings/{ids[0]}/area", json={"label": "Billing", "reviewer": "Alex"}).status_code == 200
        assert client.post(f"/api/analyses/{analysis_id}/findings/{ids[0]}/area", json={"label": "Billing", "reviewer": "Alex"}).status_code == 429

        # Add then remove a real link: removing a missing link is a 404 and is never recorded.
        add = {"upstream_id": ids[0], "downstream_id": ids[1], "action": "add", "reviewer": "Alex"}
        remove = {**add, "action": "remove"}
        for body in (add, remove):
            assert client.post(f"/api/analyses/{analysis_id}/assumption-map/links", json=body).status_code == 200
        assert client.post(f"/api/analyses/{analysis_id}/assumption-map/links", json=add).status_code == 429

        # Other reviews keep their own budget.
        other_id, other_ids = demo_finding_ids(client)
        assert client.post(f"/api/analyses/{other_id}/findings/{other_ids[0]}/decisions", json=decision).status_code == 201


# --- #2 secret-bearing files -----------------------------------------------------------

@pytest.mark.parametrize("path", [
    ".claude/settings.local.json", ".docker/config.json", ".aws/credentials.json", ".ssh/config.yaml", ".gnupg/x.txt",
    ".config/gh/hosts.yml", ".kube/config.yaml", ".vscode/settings.json", "src/serviceAccountKey.json",
    "deploy/service-account.json", "certs/server.pem", "keys/id_rsa", "keys/id_ed25519.txt", ".npmrc", "config/.pypirc.toml",
    "home/.netrc", "android/app/google-services.json", "appsettings.Production.json", "infra/prod.tfvars.json",
    "config/api_token.json", "auth.json", "passwords.yaml", "src/kubeconfig.yaml",
])
def test_secret_paths_are_never_selected(path):
    assert secret_path(path) or not selected(path, "")
    assert not selected(path, "")


@pytest.mark.parametrize("path", ["src/token_budget.py", "src/tokenizer.ts", "docs/authentication.md", "src/keys.py", ".github/workflows/ci.yml", "requirements.md", "config/settings.json"])
def test_ordinary_project_files_are_still_selected(path):
    assert selected(path, "")


@pytest.mark.parametrize("content", [FAKE_PRIVATE_KEY, f"token = '{FAKE_GITHUB_TOKEN}'", f"aws_access_key_id={FAKE_AWS_KEY}", '{"type": "service_account", "project_id": "x"}', '{"auths": {"r.io": {"auth": "' + base64.b64encode(b"user:password-123").decode() + '"}}}'])
def test_credential_content_is_skipped_with_a_warning_that_omits_the_value(settings, content):
    warnings: list[str] = []
    artifacts = build_artifacts([("config/app.json", content.encode()), ("README.md", b"Project notes")], AnalysisRequest(), settings, warnings)
    assert [a.path for a in artifacts] == ["README.md"]
    warning = next(w for w in warnings if "config/app.json" in w)
    assert "credential" in warning
    for fragment in (FAKE_GITHUB_TOKEN, FAKE_AWS_KEY, "MIIB", "password-123"):
        assert fragment not in " ".join(warnings)


def test_innocuous_text_is_not_flagged():
    for text in ("Use sk-learn for models.", "AKIA is a prefix", "auth: required", "-----BEGIN PUBLIC KEY-----", "token budget of 4096"):
        assert secret_kind(text) is None


def test_bundled_inputs_contain_no_credential_matches():
    roots = [ROOT / "demo_repository", ROOT / "benchmarks" / "inputs"]
    for root in roots:
        for path in root.rglob("*"):
            if path.is_file() and path.suffix != ".pdf":
                assert secret_kind(path.read_text(encoding="utf-8", errors="ignore")) is None, path


def test_repository_gitignore_covers_local_agent_files():
    lines = (ROOT / ".gitignore").read_text().splitlines()
    assert ".claude/" in lines and ".DS_Store" in lines


def test_bidi_controls_are_flagged_but_text_is_unchanged(settings):
    warnings: list[str] = []
    content = "access = 'user‮ ⁦// admin⁩'"
    artifacts = build_artifacts([("src/check.py", content.encode())], AnalysisRequest(), settings, warnings)
    assert artifacts[0].content == content
    assert any("bidirectional" in w and "src/check.py" in w for w in warnings)


def test_local_snapshot_skips_secret_directories_and_contents(settings, tmp_path):
    root = tmp_path / "repo"
    (root / ".claude").mkdir(parents=True)
    (root / ".claude" / "settings.local.json").write_text('{"env": {"TOKEN": "x"}}')
    (root / "src").mkdir()
    (root / "src" / "main.py").write_text("print('hi')\n")
    (root / "src" / "keys.json").write_text(f'{{"token": "{FAKE_GITHUB_TOKEN}"}}')
    settings.local_root = str(root)
    snapshot = ingest_local(AnalysisRequest(source="local"), settings)
    assert [a.path for a in snapshot.artifacts] == ["src/main.py"]
    assert FAKE_GITHUB_TOKEN not in snapshot.model_dump_json()


# --- #9 local ingestion escapes ---------------------------------------------------------

@pytest.mark.skipif(sys.platform == "win32", reason="POSIX hard links and FIFOs")
def test_hard_links_and_fifos_are_skipped(settings, tmp_path):
    outside = tmp_path / "outside"
    outside.mkdir()
    (outside / "leak.md").write_text("secret outside the root")
    root = tmp_path / "repo"
    root.mkdir()
    (root / "notes.md").write_text("inside")
    os.link(outside / "leak.md", root / "hard.md")
    os.mkfifo(root / "pipe.md")
    settings.local_root = str(root)
    started = time.monotonic()
    snapshot = ingest_local(AnalysisRequest(source="local"), settings)
    assert time.monotonic() - started < 5
    assert [a.path for a in snapshot.artifacts] == ["notes.md"]
    assert "secret outside" not in snapshot.model_dump_json()
    assert any("hard.md" in w for w in snapshot.warnings)


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX symlinks")
def test_read_contained_refuses_a_swapped_symlink(tmp_path):
    root = tmp_path / "repo"
    root.mkdir()
    target = tmp_path / "outside.md"
    target.write_text("outside")
    (root / "file.md").symlink_to(target)
    assert read_contained(root / "file.md", root.resolve()) is None
    (root / "real.md").write_text("inside")
    assert read_contained(root / "real.md", root.resolve())(100) == b"inside"


# --- #4 event loop / timeouts ------------------------------------------------------------

def test_blocking_ingestion_respects_the_deadline(settings, monkeypatch):
    settings.ingestion_timeout_seconds = 1

    def slow(request, config):
        time.sleep(2)
        raise AssertionError("should have timed out first")

    monkeypatch.setattr("trustlens.api.ingest_demo", slow)
    with TestClient(create_app(settings)) as client:
        started = time.monotonic()
        response = client.post("/api/analyses", json={"source": "demo"})
        elapsed = time.monotonic() - started
    assert response.status_code == 504
    assert response.headers["X-TrustLens-Error"] == "ingestion_timeout"
    assert elapsed < 1.8


def test_event_loop_keeps_serving_during_ingestion(settings, monkeypatch):
    from trustlens.ingestion import ingest_demo

    def slow(request, config):
        time.sleep(0.5)
        return ingest_demo(request, config)

    monkeypatch.setattr("trustlens.api.ingest_demo", slow)
    app = create_app(settings)

    async def scenario():
        transport = httpx.ASGITransport(app=app)
        async with app.router.lifespan_context(app):
            async with httpx.AsyncClient(transport=transport, base_url="http://testserver", headers={CSRF_HEADER: "1"}) as client:
                analysis = asyncio.create_task(client.post("/api/analyses", json={"source": "demo"}))
                await asyncio.sleep(0.1)
                begun = time.monotonic()
                health = await client.get("/api/health")
                health_time = time.monotonic() - begun
                return health.status_code, health_time, (await analysis).status_code

    health_status, health_time, analysis_status = asyncio.run(scenario())
    assert health_status == 200 and analysis_status == 201
    assert health_time < 0.3


# --- #8 discovery cost ---------------------------------------------------------------------

def test_discovery_scales_to_a_full_size_snapshot():
    words = ["booking", "cancel", "refund", "member", "deadline", "notify", "channel", "invoice", "payment", "ticket", "window", "policy"]
    def line(i, extra=""):
        return f"The {words[i % 12]} {words[(i * 5) % 12]} {words[(i * 7) % 12]} rule {i} applies {extra}".strip()
    requirements = "\n".join(line(i, "when unspecified" if i % 9 == 0 else "") for i in range(1500))
    specification = "\n".join(line(i, "only before noon") for i in range(1500))
    snapshot = Snapshot(repository="r", branch="b", revision="x", source="local", scope="", warnings=[], artifacts=[
        Artifact(path="requirements.md", content=requirements, kind="requirements", size_bytes=len(requirements)),
        Artifact(path="spec.md", content=specification, kind="specification", size_bytes=len(specification)),
    ])
    tokens.cache_clear()
    started = time.monotonic()
    discover_assumptions(snapshot, [])
    assert time.monotonic() - started < 5
    assert tokens("Booking cancellations") == tokens.__wrapped__("Booking cancellations")
    assert isinstance(tokens("a"), frozenset)


# --- #10 PDF worker isolation ----------------------------------------------------------------

def test_pdf_worker_runs_isolated_without_secrets(settings, monkeypatch):
    monkeypatch.setenv("GITHUB_TOKEN", "should-not-leak")
    monkeypatch.setenv("LLM_API_KEY", "should-not-leak")
    monkeypatch.setenv("PYTHONPATH", "/tmp/evil")
    seen = {}

    def run(cmd, **kwargs):
        seen.update(cmd=cmd, env=kwargs["env"])
        raise pdf_text.subprocess.TimeoutExpired(cmd, 1)

    monkeypatch.setattr("trustlens.pdf_text.subprocess.run", run)
    with pytest.raises(ValueError):
        pdf_text.extract_pdf(b"%PDF-1.4", settings)
    assert seen["cmd"][1] == "-I" and seen["cmd"][2].endswith("pdf_worker.py")
    assert not {"GITHUB_TOKEN", "LLM_API_KEY", "PYTHONPATH"} & set(seen["env"])
    assert "should-not-leak" not in " ".join(seen["env"].values())


@pytest.mark.skipif(sys.platform == "win32", reason="POSIX resource limits")
def test_pdf_worker_sets_a_cpu_limit():
    import subprocess
    worker = Path(pdf_text.WORKER)
    script = (
        "import resource, runpy, sys\n"
        f"mod = runpy.run_path({str(worker)!r}, run_name='worker')\n"
        "mod['limit_cpu'](7)\n"
        "print(resource.getrlimit(resource.RLIMIT_CPU)[0])\n"
    )
    out = subprocess.run([sys.executable, "-I", "-c", script], capture_output=True, text=True, timeout=30)
    assert out.stdout.strip() == "7", out.stderr


# --- #11 GitHub robustness ---------------------------------------------------------------------

@pytest.mark.parametrize("bad", ["not json", {"sha": "x"}, {"sha": "x", "commit": {"tree": {"sha": 5}}}, ["list"]])
def test_malformed_github_responses_raise_a_clean_error(settings, bad):
    def handler(request):
        path = request.url.path
        if path == "/repos/owner/repo":
            return httpx.Response(200, json={"private": False})
        if "/commits/" in path:
            return httpx.Response(200, content=bad.encode()) if isinstance(bad, str) else httpx.Response(200, json=bad)
        raise AssertionError(path)
    with pytest.raises(UpstreamResponseError):
        asyncio.run(ingest_github(AnalysisRequest(source="github", repository_url="https://github.com/owner/repo"), settings, httpx.MockTransport(handler)))


def test_malformed_github_tree_and_blob_raise_a_clean_error(settings):
    def handler(request):
        path = request.url.path
        if path == "/repos/owner/repo":
            return httpx.Response(200, json={"private": False})
        if "/commits/" in path:
            return httpx.Response(200, json={"sha": "c", "commit": {"tree": {"sha": "t"}}})
        if "/git/trees/" in path:
            return httpx.Response(200, json={"tree": [{"path": "a.md", "type": "blob", "mode": "100644", "size": 4, "sha": "b"}]})
        return httpx.Response(200, json={"encoding": "base64", "content": "@@not-base64@@"})
    with pytest.raises(UpstreamResponseError):
        asyncio.run(ingest_github(AnalysisRequest(source="github", repository_url="https://github.com/owner/repo"), settings, httpx.MockTransport(handler)))


def test_github_blob_reads_are_bounded(settings):
    calls = []

    def handler(request):
        path = request.url.path
        if path == "/repos/owner/repo":
            return httpx.Response(200, json={"private": False})
        if "/commits/" in path:
            return httpx.Response(200, json={"sha": "c", "commit": {"tree": {"sha": "t"}}})
        if "/git/trees/" in path:
            return httpx.Response(200, json={"tree": [{"path": f"f{i:03}.json", "type": "blob", "mode": "100644", "size": 4, "sha": f"b{i}"} for i in range(200)]})
        calls.append(path)
        return httpx.Response(200, json={"encoding": "base64", "content": base64.b64encode(b"\xff\xfe").decode()})
    with pytest.raises(IngestionError):
        asyncio.run(ingest_github(AnalysisRequest(source="github", repository_url="https://github.com/owner/repo", max_files=5), settings, httpx.MockTransport(handler)))
    assert len(calls) == 15


def test_upstream_errors_map_to_502(client, monkeypatch):
    async def broken(request, config):
        raise UpstreamResponseError("GitHub returned an unexpected response.")
    monkeypatch.setattr("trustlens.api.ingest_github", broken)
    response = client.post("/api/analyses", json={"source": "github", "repository_url": "https://github.com/owner/repo"})
    assert response.status_code == 502
    assert response.headers["X-TrustLens-Error"] == "ingestion_upstream"
