import asyncio
import json
from pathlib import Path

import pytest
from test_milestone04 import repository

from trustlens.benchmark_inputs import INPUT_ROOT
from trustlens.evaluation import metrics
from trustlens.pipeline import automatic_analysis
from trustlens.research import ablate, paired_interval, predict_study, run_study


def test_ablation_holds_findings_fixed_and_exposes_wrapper_false_promotion(settings):
    snap = repository("Report export format is unspecified.", 'Function `export_format` returns `"XML"` for report exports.', 'def export_format():\n    return "XML"\n\ndef wrap(value):\n    return True\n', 'from policy import export_format, wrap\ndef test_policy():\n    assert wrap(export_format()) is True\n')
    result = asyncio.run(automatic_analysis(snap, settings))
    full, citation, no_guard = [ablate(result, name) for name in ("static_full", "citation_only", "without_value_guard")]
    assert full["assumptions"] == citation["assumptions"] == no_guard["assumptions"]
    assert not full["promotions"] and citation["promotions"] and no_guard["promotions"]
    # Research weakening never mutates production relationships or graph policy.
    assert not ablate(result, "static_full")["promotions"]


def test_paired_bootstrap_reproducible_with_known_f1_difference():
    def report(perfect):
        row = metrics(["a"] if perfect else [], ["a"])
        return {"micro":{"promotions":row}, "per_scenario":[{"id":str(i),"promotions":row} for i in range(4)]}
    result = paired_interval(report(True), report(False), "promotions", resamples=100)
    assert result["delta_f1_treatment_minus_reference"] == -1
    assert result["percentile_95_interval"] == [-1, -1]
    assert result == paired_interval(report(True), report(False), "promotions", resamples=100)


def test_study_prediction_isolation_and_prediction_first_scoring(settings, tmp_path, monkeypatch):
    original = Path.open
    def forbid_labels(path, *args, **kwargs):
        if "annotations" in path.parts:
            raise AssertionError("Labels used during inference")
        return original(path, *args, **kwargs)
    with monkeypatch.context() as guard:
        guard.setattr(Path,"open",forbid_labels)
        rows, errors = asyncio.run(predict_study(INPUT_ROOT, settings, include_llm=True))
    assert all(not values for values in errors.values())
    assert len(rows["static_full"]) == 12 and not rows["llm_only"]
    output = tmp_path / "study.json"
    original_bytes = Path.read_bytes
    labels = INPUT_ROOT.parent / "annotations/ground_truth.json"
    def labels_after_predictions(path):
        if path == labels:
            assert output.with_suffix(".predictions.json").exists()
        return original_bytes(path)
    monkeypatch.setattr(Path,"read_bytes",labels_after_predictions)
    report = asyncio.run(run_study(INPUT_ROOT,labels,output,settings,include_llm=True))
    assert report["variants"]["hybrid"]["status"] == "skipped"
    assert report["variants"]["hybrid"]["metrics"] is None
    assert output.with_suffix(".md").exists()
    assert not report["independent_review_attested"]


def test_semantic_ablations_share_one_response_per_case_not_fake_llm_outputs(settings, monkeypatch):
    # Mock orchestration only, never a model accuracy measurement.
    from trustlens.models import RelationshipProposal
    calls = []
    async def mock(snapshot, config, method):
        calls.append(method)
        result = await automatic_analysis(snapshot, config, "static")
        result.semantic_relationships = [RelationshipProposal(**{k:v for k,v in r.model_dump().items() if k not in {"origin","rule"}}) for r in result.relationships]
        return result
    settings.llm_model, settings.llm_api_key = "unit-test-only", "unit-test-only"
    monkeypatch.setattr("trustlens.research.automatic_analysis",mock)
    predictions, errors = asyncio.run(predict_study(INPUT_ROOT,settings,True))
    assert calls.count("hybrid") == 12 and calls.count("static") == 12
    assert len(predictions["llm_only"]) == len(predictions["hybrid"]) == 12
    assert all(not row["promotions"] for row in predictions["llm_only"])
    assert any(row["promotions"] for row in predictions["hybrid"])


def test_failed_study_is_incomplete_with_no_static_metrics(settings,tmp_path,monkeypatch):
    async def broken(*args):
        raise ValueError("Artificial test failure")
    monkeypatch.setattr("trustlens.research.automatic_analysis",broken)
    result=asyncio.run(run_study(INPUT_ROOT,INPUT_ROOT.parent/"annotations/ground_truth.json",tmp_path/"failed.json",settings))
    assert result["variants"]["static_full"]["status"] == "incomplete"
    assert result["variants"]["static_full"]["metrics"] is None


def test_frozen_study_refuses_budget_changes_before_inference(settings,tmp_path):
    from trustlens.evaluation import input_fingerprint
    from trustlens.research import frozen_budget, source_fingerprint
    freeze=tmp_path/"freeze.json"
    freeze.write_text(json.dumps({"source_sha256":source_fingerprint(),"input_sha256":input_fingerprint(INPUT_ROOT),"budget":frozen_budget(settings)}))
    settings.llm_temperature=1
    with pytest.raises(ValueError,match="budgets"):
        asyncio.run(run_study(INPUT_ROOT,INPUT_ROOT.parent/"annotations/ground_truth.json",tmp_path/"failed.json",settings,freeze))
    assert not (tmp_path/"failed.predictions.json").exists()
