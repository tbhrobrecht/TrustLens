import copy

import pytest

from trustlens.benchmark_inputs import INPUT_ROOT
from trustlens.benchmark_review import (
    compare_reviews,
    finalize_adjudication,
    make_packet,
    prepare_adjudication,
    validate_independent_review,
)


def test_human_workflow_requires_distinct_attested_reviewers_and_complete_audit(settings, tmp_path):
    # Artificial unit-test labels only. No human annotations or study evidence.
    left = make_packet(INPUT_ROOT, tmp_path / "packet", settings)
    for row in left["scenarios"]:
        row["rationale"] = "Artificial regression case, not a human judgment."
    left["review"] = {"reviewer":"Unit-test A", "completed":True, "independent_of_detector_author":True}
    right = copy.deepcopy(left)
    right["review"]["reviewer"] = "Unit-test B"
    left["scenarios"][0]["assumptions"] = ["specification.md:2:2"]
    package = prepare_adjudication(left, right, INPUT_ROOT)
    assert len(package["decisions"]) == 1 and package["decisions"][0]["include"] is None
    with pytest.raises(ValueError):
        finalize_adjudication(package, INPUT_ROOT)
    package["adjudicator"] = {"reviewer":"Unit-test adjudicator", "completed":True, "independent_of_detector_author":True}
    package["case_rationales"] = {key:"Artificial regression rationale." for key in package["case_rationales"]}
    with pytest.raises(ValueError, match="explicit"):
        finalize_adjudication(package, INPUT_ROOT)
    package["decisions"][0].update(include=True, reason="Artificial unit-test resolution.")
    final = finalize_adjudication(package, INPUT_ROOT)
    validate_independent_review(final, INPUT_ROOT)
    final["scenarios"][0]["assumptions"] = []
    with pytest.raises(ValueError, match="audit"):
        validate_independent_review(final, INPUT_ROOT)
    package["source_review_sha256"][0] = "tampered"
    with pytest.raises(ValueError, match="hashes"):
        finalize_adjudication(package, INPUT_ROOT)
    right["review"]["reviewer"] = left["review"]["reviewer"]
    with pytest.raises(ValueError, match="distinct"):
        prepare_adjudication(left, right, INPUT_ROOT)
    with pytest.raises(ValueError, match="overwritten"):
        make_packet(INPUT_ROOT, tmp_path / "packet", settings)


def test_scenario_presence_kappa_has_explicit_universe_and_known_result():
    def labels(pattern):
        return {"input_sha256":{}, "scenarios":[{"id":str(i), "assumptions":["spec:1:1"] if value else [], "relationships":[], "promotions":[]} for i,value in enumerate(pattern)]}
    result = compare_reviews(labels([1,1,0,0]), labels([1,0,1,0]))
    agreement = result["tasks"]["assumptions"]["scenario_presence_agreement"]
    assert agreement["n"] == 4 and agreement["observed_agreement"] == .5 and agreement["cohen_kappa"] == 0
    assert result["tasks"]["relationships"]["scenario_presence_agreement"]["cohen_kappa"] is None


def test_uncertainties_and_new_adjudicator_units_have_explicit_resolutions(settings,tmp_path):
    left=make_packet(INPUT_ROOT,tmp_path/"packet",settings)
    for row in left["scenarios"]:
        row["rationale"]="Artificial regression label; not an actual human review."
    left["review"]={"reviewer":"Test A","completed":True,"independent_of_detector_author":True}
    right=copy.deepcopy(left)
    right["review"]["reviewer"]="Test B"
    left["scenarios"][0]["uncertainties"]=["Artificial unresolved interpretation."]
    package=prepare_adjudication(left,right,INPUT_ROOT)
    package["adjudicator"]={"reviewer":"Test C","completed":True,"independent_of_detector_author":True}
    package["case_rationales"]={key:"Artificial adjudication rationale." for key in package["case_rationales"]}
    with pytest.raises(ValueError,match="uncertainty"):
        finalize_adjudication(package,INPUT_ROOT)
    package["uncertainty_resolutions"][0]["resolution"]="Artificial test resolution, not research data."
    package["additions"]=[{"id":left["scenarios"][0]["id"],"task":"assumptions","unit":"specification.md:2:2","reason":"Artificial newly identified label."}]
    final=finalize_adjudication(package,INPUT_ROOT)
    validate_independent_review(final,INPUT_ROOT)
    assert final["scenarios"][0]["assumptions"]==["specification.md:2:2"]
    assert not final["scenarios"][0]["uncertainties"]
    assert final["adjudication"]["source_reviews"][0]["scenarios"][0]["uncertainties"]
    final["adjudication"]["uncertainty_resolutions"][0]["resolution"]=""
    with pytest.raises(ValueError,match="uncertainty"):
        validate_independent_review(final,INPUT_ROOT)
