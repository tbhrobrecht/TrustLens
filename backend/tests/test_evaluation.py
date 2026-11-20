import asyncio
import json
from pathlib import Path

import pytest

from trustlens.benchmark_inputs import INPUT_ROOT
from trustlens.evaluation import evaluate, metrics, predict_inputs, score_predictions


def test_metrics_handle_false_positive_negative_duplicates_and_empty_denominators():
    result = metrics(["a", "a", "wrong"], ["a", "missing"])
    assert (result["tp"], result["fp"], result["fn"]) == (1, 1, 1)
    assert result["precision"] == result["recall"] == result["f1"] == 0.5
    assert result["duplicate_predictions"] == 1
    assert metrics([], ["a"])["precision"] is None
    assert metrics([], ["a"])["f1"] == 0
    assert metrics([], [])["f1"] is None


def test_detector_inputs_do_not_need_annotations_and_labels_cannot_become_predictions(settings, tmp_path):
    # Detection is completed while annotation loading is forbidden.
    original = Path.open
    def guarded(path, *args, **kwargs):
        if "annotations" in path.parts:
            raise AssertionError("Detector attempted to read evaluation labels")
        return original(path, *args, **kwargs)
    from unittest.mock import patch
    with patch.object(Path, "open", guarded):
        predictions, errors = asyncio.run(predict_inputs(settings, "static"))
    assert len(predictions) == 12 and not errors
    all_empty = {"annotation_status": "intentionally_wrong_labels", "scenarios": [{"id": p["id"], "assumptions": [], "relationships": [], "promotions": []} for p in predictions]}
    score = score_predictions(predictions, all_empty)
    assert score["micro"]["assumptions"]["tp"] == 0
    assert score["micro"]["assumptions"]["fp"] > 0


def test_prediction_file_written_before_annotations_are_opened(settings, tmp_path, monkeypatch):
    output = tmp_path / "run.json"
    annotation_path = INPUT_ROOT.parent / "annotations/ground_truth.json"
    original = Path.read_bytes
    def guard(path):
        if path == annotation_path:
            assert output.with_suffix(".predictions.json").exists()
        return original(path)
    monkeypatch.setattr(Path, "read_bytes", guard)
    report = asyncio.run(evaluate(output, settings))
    assert report["status"] == "completed" and report["scenarios"] == 12
    assert 0 < report["metrics"]["micro"]["assumptions"]["f1"] <= 1
    assert report["metrics"]["micro"]["relationships"]["tp"] > 0
    assert report["metrics"]["micro"]["promotions"]["tp"] > 0
    assert json.loads(output.read_text())["prediction_sha256"]


def test_skipped_llm_is_not_a_zero_or_perfect_score(settings, tmp_path):
    output = tmp_path / "llm.json"
    result = asyncio.run(evaluate(output, settings, "llm_only"))
    assert result["status"] == "skipped" and result["metrics"] is None
    assert not output.with_suffix(".predictions.json").exists()


def test_failed_scenarios_produce_no_aggregate_metrics(settings, tmp_path, monkeypatch):
    async def broken(*args):
        raise ValueError("Simulated failure")
    monkeypatch.setattr("trustlens.evaluation.automatic_analysis", broken)
    result = asyncio.run(evaluate(tmp_path / "failed.json", settings))
    assert result["status"] == "incomplete"
    assert len(result["errors"]) == 12 and result["metrics"] is None


def test_score_rejects_missing_extra_or_duplicate_scenarios():
    labels = {"scenarios": [{"id": "a", "assumptions": [], "relationships": [], "promotions": []}]}
    with pytest.raises(ValueError):
        score_predictions([], labels)


def test_llm_only_promotion_baseline_is_not_replaced_by_graph_predictions(settings, monkeypatch):
    from trustlens.pipeline import automatic_analysis as real_analysis
    async def no_semantic_promotion(snapshot, config, method):
        result = await real_analysis(snapshot, config, "static")
        assert result.semantic_promotions == []
        return result
    monkeypatch.setattr("trustlens.evaluation.automatic_analysis", no_semantic_promotion)
    predictions, errors = asyncio.run(predict_inputs(settings, "llm_only"))
    assert not errors and all(not p["promotions"] for p in predictions)
