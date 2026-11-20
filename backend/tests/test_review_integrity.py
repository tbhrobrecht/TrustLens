import copy
import json
from pathlib import Path

import pytest

from trustlens.benchmark_inputs import INPUT_ROOT
from trustlens.benchmark_review import make_packet, validate_review
from trustlens.config import ROOT
from trustlens.review_scoring import rescore


def review(settings, tmp_path):
    labels = make_packet(INPUT_ROOT, tmp_path / "packet", settings)
    for row in labels["scenarios"]:
        row["rationale"] = "Artificial regression judgment only."
    return labels


def test_review_labels_require_real_syntax_and_consistent_promotion_witness(settings,tmp_path):
    labels = review(settings,tmp_path)
    row = labels["scenarios"][0]
    row["assumptions"] = ["specification.md:2:2"]
    row["relationships"] = [["IMPLEMENTS","service.py:2:3","specification.md:2:2"],["TESTS","tests/test_service.py:5:5","service.py:2:3"]]
    row["promotions"] = [["specification.md:2:2","tests/test_service.py:5:5"]]
    validate_review(labels,INPUT_ROOT)
    invalid = copy.deepcopy(labels)
    invalid["scenarios"][0]["relationships"][1][1] = "tests/test_service.py:1:1"
    with pytest.raises(ValueError,match="complete function/assertion"):
        validate_review(invalid,INPUT_ROOT)
    invalid = copy.deepcopy(labels)
    invalid["scenarios"][0]["assumptions"] = []
    with pytest.raises(ValueError,match="witness chain"):
        validate_review(invalid,INPUT_ROOT)
    labels["review"]["completed"] = "true"
    with pytest.raises(ValueError):
        validate_review(labels,INPUT_ROOT)


def test_saved_predictions_score_without_any_detector_or_provider(settings,tmp_path,monkeypatch):
    def never_call(*args,**kwargs):
        raise AssertionError("Inference must not rerun")
    monkeypatch.setattr("trustlens.pipeline.automatic_analysis",never_call)
    predictions=ROOT/"benchmarks/results/final-study-v4.predictions.json"
    inputs=ROOT/"benchmarks/prospective_final"
    labels=ROOT/"benchmarks/annotations/prospective-final.json"
    pending=rescore(predictions,inputs,tmp_path/"pending.json",labels)
    assert pending["variants"]["static_full"]["status"] == "awaiting_independent_review"
    assert pending["variants"]["static_full"]["metrics"] is None
    result=rescore(predictions,inputs,tmp_path/"scored.json",labels,False)
    assert result["variants"]["static_full"]["metrics"]["micro"]["promotions"]["f1"] == .8
    assert not result["independent_review_attested"] and not result["inference_rerun"]
    data=json.loads(predictions.read_text(encoding="utf-8"))
    data["predictions"]["static_full"][0]["input_revision"]="different"
    altered=tmp_path/"altered.json"
    altered.write_text(json.dumps(data))
    with pytest.raises(ValueError,match="revision"):
        rescore(altered,inputs,tmp_path/"bad.json",labels,False)
    with pytest.raises(FileExistsError):
        rescore(predictions,inputs,tmp_path/"scored.json",labels,False)
