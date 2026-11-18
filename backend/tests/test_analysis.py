import asyncio
import json

import httpx
import pytest

from trustlens.analysis import AnalysisError, DemoEngine, OpenAICompatibleEngine, validate_evidence
from trustlens.ingestion import ingest_demo
from trustlens.models import AnalysisRequest


def fixture_findings(settings):
    snapshot = ingest_demo(AnalysisRequest(), settings)
    return snapshot, asyncio.run(DemoEngine().analyze(snapshot))


def test_demo_evidence_quotes_and_ranges_are_exact(settings):
    snapshot, findings = fixture_findings(settings)
    assert len(validate_evidence(findings, snapshot)) == 3
    for finding in findings:
        roles = {e.role for e in finding.evidence}
        assert {"human_requirement", "generated_decision"}.issubset(roles)


@pytest.mark.parametrize("change", ["path", "quote", "range", "role", "artifact"])
def test_invented_evidence_is_rejected(settings, change):
    snapshot, findings = fixture_findings(settings)
    finding = findings[0]
    if change == "path":
        finding.evidence[0].path = "invented.md"
    elif change == "quote":
        finding.evidence[0].quote = "The human approved a 24-hour limit."
    elif change == "range":
        finding.evidence[0].end_line = 9999
    elif change == "role":
        finding.evidence[0].role = "supporting_context"
    else:
        finding.affected_artifacts.append("missing.py")
    with pytest.raises(AnalysisError):
        validate_evidence([finding], snapshot)


def test_provider_adapter_sends_schema_and_validates_output(settings):
    snapshot, findings = fixture_findings(settings)
    settings.llm_model = "test-model"
    settings.llm_api_key = "test-key"
    def handler(request):
        assert request.method == "POST"
        assert request.url.path == "/v1/chat/completions"
        body = json.loads(request.content)
        assert body["response_format"]["type"] == "json_schema"
        assert "untrusted_repository_files" in body["messages"][1]["content"]
        return httpx.Response(200, json={"choices": [{"message": {"content": json.dumps({"findings": [f.model_dump() for f in findings]})}}]})
    result = asyncio.run(OpenAICompatibleEngine(settings, httpx.MockTransport(handler)).analyze(snapshot))
    assert len(result) == 3


@pytest.mark.parametrize("response", [httpx.Response(401, text="sensitive provider body"), httpx.Response(200, json={"choices": [{"message": {"content": '{"findings": [{"fake": true}]}'}}]}), httpx.Response(200, json={"choices": []})])
def test_provider_failures_do_not_fall_back_or_leak_body(settings, response):
    snapshot, _ = fixture_findings(settings)
    with pytest.raises(AnalysisError) as error:
        asyncio.run(OpenAICompatibleEngine(settings, httpx.MockTransport(lambda _: response)).analyze(snapshot))
    assert "sensitive" not in str(error.value)

