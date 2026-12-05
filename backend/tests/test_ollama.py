"""HTTP integration tests; no local server, paid credentials or demo fallback."""
import asyncio
import base64
import json
import shutil

import httpx
import pytest
from fastapi.testclient import TestClient
from pydantic import ValidationError

from trustlens.analysis import AnalysisError, OpenAICompatibleEngine
from trustlens.api import create_app
from trustlens.config import ROOT, Settings
from trustlens.ingestion import IngestionError, ingest_github, ingest_local
from trustlens.llm_smoke import comparison_snapshot, run_smoke
from trustlens.llm_status import probe_llm
from trustlens.models import AnalysisOutput, AnalysisRequest, Artifact, Candidate, Evidence
from trustlens.pipeline import automatic_analysis


def configured(settings):
    settings.llm_base_url = "http://localhost:11434/v1"
    settings.llm_api_key = "ollama"
    settings.llm_model = "qwen3:8b"
    return settings


def output_for(snapshot):
    # Hand-authored mock response, not a semantic prediction or production fallback.
    if "unspecified" not in next(a.content for a in snapshot.artifacts if a.kind == "requirements") or len(snapshot.artifacts) < 3:
        return AnalysisOutput(findings=[])
    evidence = [Evidence(path=a.path, start_line=2, end_line=2, quote=a.content.splitlines()[1], role=role)
                for role, kind in (("human_requirement", "requirements"), ("generated_decision", "specification"))
                for a in snapshot.artifacts if a.kind == kind]
    return AnalysisOutput(findings=[Candidate(title="An unapproved 24-hour cancellation deadline", category="policy", severity="medium", rationale="The human requirement leaves the deadline unspecified; the generated specification selects 24 hours.", alternatives=["Ask the owner to select a deadline", "Allow cancellation until the start"], affected_artifacts=["specification.md", "service.py"], impact="Some cancellations may be blocked without recorded authorization.", confidence=0.8, evidence=evidence)])


def completion(output, **overrides):
    return httpx.Response(200, json={"model": "qwen3:8b", "choices": [{"finish_reason": "stop", "message": {"content": output.model_dump_json()}}], **overrides})


def test_default_never_selects_an_external_provider_or_model():
    settings = Settings(_env_file=None, llm_base_url="http://localhost:11434/v1", llm_api_key="ollama", llm_model="")
    assert not settings.llm_configured
    assert Settings.model_fields["llm_base_url"].default == "http://localhost:11434/v1"


@pytest.mark.parametrize("extra", [{"messages": []}, {"response_format": {}}, {"model": "cloud"}, {"stream": True}])
def test_extensions_cannot_override_core_fields(extra):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, llm_extra_body=extra)


@pytest.mark.parametrize("url", ["https://user:secret@host/v1", "file:///tmp/model", "http://localhost/v1?key=secret"])
def test_base_url_does_not_embed_credentials(url):
    with pytest.raises(ValidationError):
        Settings(_env_file=None, llm_base_url=url)


def test_ollama_schema_and_alternative_model_are_configurable(settings):
    configured(settings)
    settings.llm_extra_body = {"reasoning_effort": "none"}
    snapshot = comparison_snapshot("unauthorized", settings)
    calls = []
    def handler(request):
        calls.append(request)
        payload = json.loads(request.content)
        assert request.headers["authorization"] == "Bearer ollama"
        assert payload["response_format"]["json_schema"]["strict"] is True
        assert set(payload["response_format"]["json_schema"]["schema"]["required"]) == {"findings", "relationships", "promotions"}
        assert payload["stream"] is False
        assert payload["reasoning_effort"] == "none"
        assert payload["model"] == settings.llm_model
        return completion(output_for(snapshot))
    for endpoint, model in (("http://localhost:11434/v1", "qwen3:8b"), ("http://local-engine.test/api/v1", "another-open-model")):
        config = settings.model_copy(update={"llm_base_url": endpoint, "llm_model": model})
        engine = OpenAICompatibleEngine(config, httpx.MockTransport(handler))
        # Use the active configuration in the handler's model assertion.
        settings.llm_model = model
        result = asyncio.run(automatic_analysis(snapshot, config, "hybrid", engine))
        assert len(result.findings) == 1
        assert result.findings[0].status == "pending"
        assert len(result.llm_run.response_sha256) == len(result.llm_run.provider_sha256) == 64
    assert len(calls) == 2


@pytest.mark.parametrize("kind,code", [("timeout", "timeout"), ("connect", "unreachable"), ("missing", "model_or_endpoint_unavailable"), ("context", "context_limit"), ("schema", "unsupported_request"), ("denied", "access_denied"), ("redirect", "provider_error"), ("bad_json", "malformed_response"), ("empty", "malformed_response"), ("wrong_type", "malformed_response"), ("truncated", "output_limit"), ("evidence", "invalid_evidence")])
def test_failures_are_typed_private_and_never_substituted(settings, kind, code):
    configured(settings)
    snapshot = comparison_snapshot("unauthorized", settings)
    calls = []
    def handler(request):
        calls.append(request)
        if kind == "timeout":
            raise httpx.ReadTimeout("private timeout details", request=request)
        if kind == "connect":
            raise httpx.ConnectError("private connection details", request=request)
        if kind in {"missing", "context", "schema", "denied", "redirect"}:
            return httpx.Response({"missing": 404, "context": 400, "schema": 422, "denied": 401, "redirect": 307}[kind], text="private context length" if kind == "context" else "private details", headers={"location": "https://external.test/v1"})
        if kind == "bad_json":
            return httpx.Response(200, text="private invalid JSON")
        if kind == "empty":
            return httpx.Response(200, json={"choices": []})
        if kind == "wrong_type":
            return httpx.Response(200, json={"choices": [{"message": {"content": []}}]})
        if kind == "truncated":
            return httpx.Response(200, json={"choices": [{"finish_reason": "length", "message": {"content": "partial"}}]})
        output = output_for(snapshot)
        output.findings[0].evidence[0].quote = "private invented quote"
        return completion(output)
    engine = OpenAICompatibleEngine(settings, httpx.MockTransport(handler))
    with pytest.raises(AnalysisError) as error:
        asyncio.run(automatic_analysis(snapshot, settings, "hybrid", engine))
    assert error.value.code == code
    assert "private" not in str(error.value)
    assert engine.last_run is None
    assert len(calls) == 1


def test_context_budget_rejects_before_sending_any_source(settings):
    configured(settings)
    settings.llm_context_window = 1024
    def never(request):
        raise AssertionError("Should not send input")
    with pytest.raises(AnalysisError) as error:
        asyncio.run(OpenAICompatibleEngine(settings, httpx.MockTransport(never)).analyze_bundle(comparison_snapshot("unauthorized", settings)))
    assert error.value.code == "context_limit"


def test_small_multifile_repository_is_not_rejected_for_transport_escaping(settings):
    configured(settings)
    snapshot = comparison_snapshot("authorized", settings)
    # Approximately the size/line count of the reported eight-file repository.
    # Quotes, backslashes and Unicode must survive serialization unchanged.
    content = '# café \\ cards\n' + 'def cards():\n' + '    value = "card"  # marker\n' * 40
    snapshot.artifacts = [Artifact(path=f"module_{i}.py", content=content, kind="code", size_bytes=len(content.encode())) for i in range(8)]
    calls = []
    def handler(request):
        payload = json.loads(request.content)
        calls.append(payload)
        files = json.loads(payload["messages"][1]["content"])["untrusted_repository_files"]
        assert [file["path"] for file in files] == [a.path for a in snapshot.artifacts]
        for file, artifact in zip(files, snapshot.artifacts):
            assert file["lines"] == [{"number": i, "text": line} for i, line in enumerate(artifact.content.splitlines(), 1)]
        # Demonstrate the regression: the previous double-encoded estimate rejects
        # this exact source, even though the actual message-content budget fits.
        legacy_messages = [dict(message) for message in payload["messages"]]
        legacy_messages[1]["content"] = json.dumps({"untrusted_repository_files": files})
        schema = payload["response_format"]["json_schema"]["schema"]
        legacy_budget = len(json.dumps({"messages": legacy_messages, "schema": schema}, ensure_ascii=False).encode()) + 512 + settings.llm_max_output_tokens
        assert legacy_budget > settings.llm_context_window
        return completion(AnalysisOutput(findings=[]))
    engine = OpenAICompatibleEngine(settings, httpx.MockTransport(handler))
    result = asyncio.run(engine.analyze_bundle(snapshot))
    assert not result.findings and len(calls) == 1
    assert engine.last_run is not None


def test_truly_oversized_repository_still_fails_before_inference(settings):
    configured(settings)
    snapshot = comparison_snapshot("authorized", settings)
    content = 'value = "card"\n' * 1500
    snapshot.artifacts = [Artifact(path="large.py", content=content, kind="code", size_bytes=len(content.encode()))]
    def forbidden(request):
        raise AssertionError("Oversized source must not be transmitted")
    with pytest.raises(AnalysisError) as error:
        asyncio.run(OpenAICompatibleEngine(settings, httpx.MockTransport(forbidden)).analyze_bundle(snapshot))
    assert error.value.code == "context_limit"
    assert "output reserve" in str(error.value)


def test_missing_requirements_are_explicit_without_inventing_a_baseline(settings):
    configured(settings)
    snapshot = comparison_snapshot("authorized", settings)
    snapshot.artifacts = [a for a in snapshot.artifacts if a.kind != "requirements"]
    def handler(request):
        payload = json.loads(request.content)
        assert payload["response_format"]["json_schema"]["schema"]["properties"]["findings"]["maxItems"] == 0
        files = json.loads(payload["messages"][1]["content"])["untrusted_repository_files"]
        assert {f["path"] for f in files} == {a.path for a in snapshot.artifacts}
        assert not any(f["classification_hint"] == "requirements" for f in files)
        return completion(AnalysisOutput(findings=[]))
    engine = OpenAICompatibleEngine(settings, httpx.MockTransport(handler))
    # Direct adapter requests still enforce the output contract; production
    # orchestration avoids wasting inference on an unassessable snapshot.
    asyncio.run(engine.analyze_bundle(snapshot))
    def forbidden(request):
        raise AssertionError("No model call is useful without an eligible baseline")
    analysis = asyncio.run(automatic_analysis(snapshot, settings, "hybrid", OpenAICompatibleEngine(settings, httpx.MockTransport(forbidden))))
    assert analysis.llm_run is None and not analysis.findings
    assert analysis.assessment.status == "missing_requirements"
    assert not analysis.assessment.llm_inference_performed
    assert analysis.snapshot.artifacts == snapshot.artifacts
    assert any("Assumption assessment not run" in w for w in analysis.snapshot.warnings)


def test_provider_cannot_cite_other_files_as_a_missing_human_baseline(settings):
    configured(settings)
    snapshot = comparison_snapshot("unauthorized", settings)
    output = output_for(snapshot)
    next(a for a in snapshot.artifacts if a.kind == "requirements").kind = "other"
    engine = OpenAICompatibleEngine(settings, httpx.MockTransport(lambda _: completion(output)))
    with pytest.raises(AnalysisError) as error:
        asyncio.run(engine.analyze_bundle(snapshot))
    assert error.value.code == "invalid_evidence" and engine.last_run is None


def test_explicit_findings_scope_preserves_semantics_evidence_and_static_links(settings):
    configured(settings)
    settings.llm_output_scope = "findings"
    snapshot = comparison_snapshot("unauthorized", settings)
    def handler(request):
        payload = json.loads(request.content)
        properties = payload["response_format"]["json_schema"]["schema"]["properties"]
        assert properties["relationships"]["maxItems"] == properties["promotions"]["maxItems"] == 0
        assert "candidate findings only" in payload["messages"][0]["content"]
        return completion(output_for(snapshot))
    engine = OpenAICompatibleEngine(settings, httpx.MockTransport(handler))
    analysis = asyncio.run(automatic_analysis(snapshot, settings, "hybrid", engine))
    assert len(analysis.findings) == 1 and analysis.findings[0].status == "pending"
    assert analysis.findings[0].evidence == output_for(snapshot).findings[0].evidence
    assert analysis.relationships and all(r.origin == "deterministic" for r in analysis.relationships)


def test_findings_scope_rejects_provider_ignoring_disabled_relationships(settings):
    from trustlens.discovery import discover_relationships
    configured(settings)
    settings.llm_output_scope = "findings"
    snapshot = comparison_snapshot("unauthorized", settings)
    relation = discover_relationships(snapshot)[0][0]
    output = output_for(snapshot).model_dump()
    output["relationships"] = [{k:v for k,v in relation.model_dump().items() if k not in {"origin", "rule"}}]
    engine = OpenAICompatibleEngine(settings, httpx.MockTransport(lambda _: completion(AnalysisOutput.model_validate(output))))
    with pytest.raises(AnalysisError, match="disabled proposal"):
        asyncio.run(engine.analyze_bundle(snapshot))
    assert engine.last_run is None


def test_inference_deadline_cancels_a_stalled_server(settings):
    configured(settings)
    settings.llm_timeout_seconds = 1
    async def stalled(request):
        await asyncio.sleep(60)
        raise AssertionError("Deadline did not cancel stalled inference")
    engine = OpenAICompatibleEngine(settings, httpx.MockTransport(stalled))
    with pytest.raises(AnalysisError) as error:
        asyncio.run(engine.analyze_bundle(comparison_snapshot("authorized", settings)))
    assert error.value.code == "timeout" and engine.last_run is None


@pytest.mark.parametrize("response,reachable,available,code", [(httpx.Response(200, json={"data": [{"id": "qwen3:8b"}]}), True, True, None), (httpx.Response(200, json={"data": []}), True, False, "model_unavailable"), (httpx.Response(404), True, None, "model_listing_unavailable"), (httpx.Response(200, json={"data": "wrong"}), True, None, "invalid_model_listing")])
def test_reachability_model_listing_and_verification_are_distinct(settings, response, reachable, available, code):
    status = asyncio.run(probe_llm(configured(settings), httpx.MockTransport(lambda _: response)))
    assert status["configured"]
    assert (status["reachable"], status["model_available"], status["error_code"]) == (reachable, available, code)
    assert status["inference_verified"] is None


def test_smoke_paired_snapshots_and_unavailable_server_are_honest(settings):
    configured(settings)
    calls = []
    def handler(request):
        calls.append(request.method)
        if request.method == "GET":
            return httpx.Response(200, json={"data": [{"id": settings.llm_model}]})
        files = json.loads(json.loads(request.content)["messages"][1]["content"])["untrusted_repository_files"]
        case = "authorized" if any("only before" in line["text"] for file in files if file["path"] == "requirements.md" for line in file["lines"]) else "ambiguous" if len(files) == 2 else "unauthorized"
        return completion(output_for(comparison_snapshot(case, settings)))
    report = asyncio.run(run_smoke(settings, httpx.MockTransport(handler)))
    assert report["status"] == "verified"
    assert calls == ["GET", "POST", "POST", "POST"]
    assert [len(row["static"]["findings"]) for row in report["comparison"]] == [0, 1, 0]
    assert [len(row["semantic"]["findings"]) for row in report["comparison"]] == [0, 1, 0]
    assert all(row["static"]["snapshot"]["artifacts"] == row["semantic"]["snapshot"]["artifacts"] for row in report["comparison"])
    def offline(request):
        raise httpx.ConnectError("offline", request=request)
    report = asyncio.run(run_smoke(settings, httpx.MockTransport(offline)))
    assert report["status"] == "unavailable"
    assert report["readiness"]["inference_verified"] is None
    assert all(row["semantic"] is None for row in report["comparison"])


def test_model_listing_is_not_a_successful_inference_or_required_capability(settings):
    configured(settings)
    calls = []
    def missing(request):
        calls.append(request.method)
        return httpx.Response(200, json={"data": []})
    report = asyncio.run(run_smoke(settings, httpx.MockTransport(missing)))
    assert calls == ["GET"]
    assert report["readiness"]["reachable"] is True
    assert report["readiness"]["model_available"] is False
    assert report["readiness"]["inference_verified"] is None
    assert all(row["semantic"] is None for row in report["comparison"])
    calls.clear()
    def no_listing(request):
        calls.append(request.method)
        return httpx.Response(404) if request.method == "GET" else completion(AnalysisOutput(findings=[]))
    report = asyncio.run(run_smoke(settings, httpx.MockTransport(no_listing)))
    assert calls == ["GET", "POST", "POST", "POST"]
    assert report["readiness"]["model_available"] is True
    assert report["readiness"]["inference_verified"] is True
    # Even an empty validated response passes integration; quality stays separate.
    assert not any(row["semantic"]["findings"] for row in report["comparison"])


def test_unconfigured_probe_never_makes_a_network_request(settings):
    def forbidden(request):
        raise AssertionError("Unconfigured probe sent a request")
    status = asyncio.run(probe_llm(settings, httpx.MockTransport(forbidden)))
    assert status["configured"] is False
    assert status["reachable"] is status["model_available"] is status["inference_verified"] is None


def test_local_ingestion_is_bounded_scoped_and_content_identified(settings, tmp_path):
    root = tmp_path / "repository"
    shutil.copytree(ROOT / "benchmarks/local_llm/unauthorized", root)
    settings.local_root = str(root)
    (root / ".env").write_text("never transmit")
    (root / "credentials.json").write_text("never transmit")
    (root / "node_modules").mkdir()
    (root / "node_modules/hidden.py").write_text("never transmit")
    first = ingest_local(AnalysisRequest(source="local"), settings)
    assert len(first.artifacts) == 3
    assert first.revision == ingest_local(AnalysisRequest(source="local"), settings).revision
    (root / "service.py").write_text("# changed snapshot\n")
    assert first.revision != ingest_local(AnalysisRequest(source="local"), settings).revision
    scoped = ingest_local(AnalysisRequest(source="local", scope="requirements.md"), settings)
    assert [a.path for a in scoped.artifacts] == ["requirements.md"]
    bounded = ingest_local(AnalysisRequest(source="local", max_files=1), settings)
    assert len(bounded.artifacts) == 1 and any("partial" in w for w in bounded.warnings)
    settings.local_root = ""
    with pytest.raises(IngestionError, match="TRUSTLENS_LOCAL_ROOT"):
        ingest_local(AnalysisRequest(source="local"), settings)


def test_local_walk_prunes_linked_directories_and_files(settings, tmp_path, monkeypatch):
    from pathlib import Path
    root = tmp_path / "repository"
    root.mkdir()
    (root / "requirements.md").write_text("Human requirements\n")
    (root / "linked").mkdir()
    (root / "linked/outside.py").write_text("must not read\n")
    (root / "linked_file.py").write_text("must not read\n")
    original = Path.is_symlink
    monkeypatch.setattr(Path, "is_symlink", lambda path: path.name in {"linked", "linked_file.py"} or original(path))
    settings.local_root = str(root)
    snapshot = ingest_local(AnalysisRequest(source="local"), settings)
    assert [a.path for a in snapshot.artifacts] == ["requirements.md"]


@pytest.mark.parametrize("source", ["local", "github"])
def test_api_semantic_snapshot_graph_and_human_review(settings, monkeypatch, source):
    configured(settings)
    snapshot = comparison_snapshot("unauthorized", settings)
    settings.local_root = str(ROOT / "benchmarks/local_llm/unauthorized")
    if source == "github":
        artifacts = {a.path: a for a in snapshot.artifacts}
        def github(request):
            path = request.url.path
            if path.endswith("/owner/repo"):
                data = {"private": False}
            elif "/commits/" in path:
                data = {"sha": "exact-commit", "commit": {"tree": {"sha": "tree"}}}
            elif "/git/trees/" in path:
                data = {"truncated": False, "tree": [{"path": a.path, "type": "blob", "mode": "100644", "size": a.size_bytes, "sha": a.path} for a in snapshot.artifacts]}
            else:
                data = {"encoding": "base64", "content": base64.b64encode(artifacts[path.split("/git/blobs/")[1]].content.encode()).decode()}
            return httpx.Response(200, json=data)
        async def acquire(request, config):
            return await ingest_github(request, config, httpx.MockTransport(github))
        monkeypatch.setattr("trustlens.api.ingest_github", acquire)
    monkeypatch.setattr("trustlens.pipeline.OpenAICompatibleEngine", lambda config: OpenAICompatibleEngine(config, httpx.MockTransport(lambda _: completion(output_for(snapshot)))))
    with TestClient(create_app(settings)) as client:
        response = client.post("/api/analyses", json={"source": source, "repository_url": "https://github.com/owner/repo", "analysis_method": "hybrid"})
        assert response.status_code == 201, response.text
        analysis = response.json()
        assert analysis["snapshot"]["source"] == source
        assert analysis["snapshot"]["revision"] == ("exact-commit" if source == "github" else snapshot.revision)
        finding = analysis["findings"][0]
        graph = client.get(f"/api/analyses/{analysis['id']}/graph").json()
        assert any(e["provenance"] == "llm_proposed" for e in graph["edges"])
        endpoint = f"/api/analyses/{analysis['id']}/findings/{finding['id']}/decisions"
        decided = client.post(endpoint, json={"action": "clarify", "reviewer": "Human", "note": "Confirm the intended deadline."})
        assert decided.status_code == 201
        assert decided.json()["findings"][0]["evidence"] == finding["evidence"]


def test_api_verification_uses_synthetic_input_and_does_not_create_a_review(settings, monkeypatch):
    configured(settings)
    settings.local_root = "/this/user/repository/must/not/be/read"
    async def probe(config):
        return await probe_llm(config, httpx.MockTransport(lambda _: httpx.Response(200, json={"data": [{"id": config.llm_model}]})))
    monkeypatch.setattr("trustlens.api.probe_llm", probe)
    def check_input(request):
        files = json.loads(json.loads(request.content)["messages"][1]["content"])["untrusted_repository_files"]
        assert {f["path"] for f in files} == {"requirements.md", "specification.md"}
        assert all(f["lines"][1]["text"] == "Send reservation notifications by email only." for f in files)
        return completion(AnalysisOutput(findings=[]))
    monkeypatch.setattr("trustlens.pipeline.OpenAICompatibleEngine", lambda config: OpenAICompatibleEngine(config, httpx.MockTransport(check_input)))
    with TestClient(create_app(settings)) as client:
        assert client.get("/api/health").json()["llm"]["reachable"] is None
        assert client.get("/api/llm/status").json()["inference_verified"] is None
        verified = client.post("/api/llm/verify").json()
        assert verified["inference_verified"] is True and verified["verified_at"]
        assert client.get("/api/analyses").json() == []
        status = client.get("/api/llm/status").json()
        assert status["inference_verified"] is None and status["last_verification"]["inference_verified"] is True


def test_api_failed_semantics_never_persists_static_or_demo_findings(settings, monkeypatch):
    configured(settings)
    def failing(request):
        raise httpx.ReadTimeout("do not expose", request=request)
    monkeypatch.setattr("trustlens.pipeline.OpenAICompatibleEngine", lambda config: OpenAICompatibleEngine(config, httpx.MockTransport(failing)))
    with TestClient(create_app(settings)) as client:
        result = client.post("/api/analyses", json={"source": "demo", "analysis_method": "hybrid"})
        assert result.status_code == 504
        assert result.headers["x-trustlens-error"] == "timeout"
        assert client.get("/api/analyses").json() == []
