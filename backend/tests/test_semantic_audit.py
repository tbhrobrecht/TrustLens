import asyncio
import json

import httpx
import pytest
from test_discovery import sample

from trustlens.analysis import AnalysisError, OpenAICompatibleEngine, validate_evidence
from trustlens.discovery import discover_assumptions, discover_relationships, validate_relationships
from trustlens.pipeline import automatic_analysis


def test_real_response_metadata_is_recorded_but_missing_usage_is_not_invented(settings):
    settings.llm_api_key, settings.llm_model = "secret-test-key", "requested-model"
    snapshot = sample(settings)
    bodies = []
    def handler(request):
        bodies.append(json.loads(request.content))
        return httpx.Response(200, json={"model": "returned-model-version", "usage": {"prompt_tokens": 75, "completion_tokens": 10, "total_tokens": 85}, "choices": [{"finish_reason": "stop", "message": {"content": '{"findings":[],"relationships":[],"promotions":[]}'}}]})
    engine = OpenAICompatibleEngine(settings, httpx.MockTransport(handler))
    result = asyncio.run(automatic_analysis(snapshot, settings, "hybrid", engine))
    assert result.llm_run.response_model == "returned-model-version"
    assert result.llm_run.total_tokens == 85
    assert "secret-test-key" not in result.model_dump_json()
    assert len(result.llm_run.request_sha256) == 64
    assert bodies[0]["max_tokens"] == settings.llm_max_output_tokens
    assert bodies[0]["messages"][1]["content"].find("classification_hint") > 0


@pytest.mark.parametrize("reason,refusal", [("length", None), ("content_filter", None), ("stop", "Declined")])
def test_incomplete_or_refused_response_fails_without_substitution(settings, reason, refusal):
    settings.llm_api_key, settings.llm_model = "test", "test"
    def handler(request):
        return httpx.Response(200, json={"choices": [{"finish_reason": reason, "message": {"refusal": refusal, "content": '{"findings":[],"relationships":[],"promotions":[]}'}}]})
    engine = OpenAICompatibleEngine(settings, httpx.MockTransport(handler))
    with pytest.raises(AnalysisError):
        asyncio.run(automatic_analysis(sample(settings), settings, "hybrid", engine))
    assert engine.last_run is None


def test_evidence_roles_and_test_function_endpoints_cannot_be_spoofed(settings):
    snap = sample(settings)
    candidates = discover_assumptions(snap, discover_relationships(snap)[0])
    candidates[0].evidence[0].role = "generated_decision"
    candidates[0].evidence[1].role = "human_requirement"
    with pytest.raises(AnalysisError, match="roles"):
        validate_evidence(candidates, snap)
    relation = discover_relationships(snap)[0][-1]
    relation.target.start_line = relation.target.end_line = 1
    relation.target.quote = snap.artifacts[[a.path for a in snap.artifacts].index("service.py")].content.splitlines()[0]
    with pytest.raises(ValueError, match="code endpoint"):
        validate_relationships([relation], snap)


def test_adapter_enforces_input_budget_before_network(settings):
    settings.llm_model, settings.llm_api_key = "test", "test"
    snap = sample(settings)
    settings.max_total_bytes = 100
    def never_call(request):
        raise AssertionError("Oversized input sent to provider")
    with pytest.raises(AnalysisError, match="bounds"):
        asyncio.run(OpenAICompatibleEngine(settings, httpx.MockTransport(never_call)).analyze_bundle(snap))
