import asyncio
from datetime import datetime, timedelta, timezone
import json
from pathlib import Path
import shutil
import sqlite3

import pytest

from trustlens.benchmark_review import make_packet
from trustlens.config import ROOT
from trustlens.participant_study import prepare, StudyStore, analyze


def dataset(tmp_path):
    root=tmp_path/"inputs"
    mappings={}
    for ident,experiment in (("r01","cancellation-window"),("r02","cancellation-window"),("r03","retention-window")):
        shutil.copytree(ROOT/"benchmarks/prospective_final"/ident,root/ident)
        spec=(root/ident/"specification.md").read_text().splitlines()[1]
        mappings[ident]={"experiment":experiment,"mapping_note":"Artificial study fixture correspondence, never human evidence.","specification":{"path":"specification.md","start_line":2,"end_line":2,"quote":spec}}
    (root/"index.json").write_text(json.dumps([{"id":ident,"domain":"test"} for ident in mappings]))
    return root,mappings


class Clock:
    def __init__(self):
        self.now=datetime(2026,1,1,tzinfo=timezone.utc)
    def __call__(self):
        return self.now.isoformat()


def test_counterbalancing_blinding_and_material_integrity(settings,tmp_path,monkeypatch):
    root,mappings=dataset(tmp_path)
    original=Path.open
    def no_labels(path,*args,**kwargs):
        if "annotations" in path.parts:
            raise AssertionError("Study preparation read labels")
        return original(path,*args,**kwargs)
    monkeypatch.setattr(Path,"open",no_labels)
    plan=asyncio.run(prepare(root,mappings,tmp_path/"study",3,4,settings))
    assert len(plan.trials)==9
    for ident in mappings:
        trials=[t for t in plan.trials if t.scenario_id==ident]
        assert {t.condition for t in trials}=={"source","graph","graph_observations"}
        common=[]
        for trial in trials:
            material=json.loads((tmp_path/"study"/trial.material_path).read_text())
            common.append(material["common"])
            assert ("graph" in material)==(trial.condition!="source")
            assert ("observation" in material)==(trial.condition=="graph_observations")
            if trial.condition=="graph":
                assert not any(n["kind"]=="VerificationResult" for n in material["graph"]["nodes"])
        assert common[0]==common[1]==common[2]
    store=StudyStore(tmp_path/"study")
    assert not store.export()["responses"] and not store.export()["consents"]
    trial=plan.trials[0]
    markdown=(tmp_path/"study"/trial.material_path).with_suffix(".md")
    text=markdown.read_text()
    markdown.write_text("Changed participant instructions")
    with pytest.raises(ValueError,match="Readable"):
        StudyStore(tmp_path/"study")
    markdown.write_text(text)
    trial=plan.trials[0]
    path=tmp_path/"study"/trial.material_path
    path.write_text("{}")
    with pytest.raises(ValueError,match="material"):
        StudyStore(tmp_path/"study")


def test_consent_order_immutable_responses_and_withdrawal(settings,tmp_path):
    root,mappings=dataset(tmp_path)
    plan=asyncio.run(prepare(root,mappings,tmp_path/"study",3,0,settings))
    clock=Clock()
    store=StudyStore(tmp_path/"study",clock)
    trials=sorted((t for t in plan.trials if t.participant=="P001"),key=lambda t:t.order)
    with pytest.raises(ValueError,match="consent"):
        store.start("P001",trials[0].task)
    with pytest.raises(ValueError,match="explicit consent"):
        store.consent("P001")
    store.consent("P001",True)
    with pytest.raises(ValueError,match="earlier"):
        store.start("P001",trials[1].task)
    started=store.start("P001",trials[0].task)
    clock.now+=timedelta(seconds=20)
    assert store.start("P001",trials[0].task)==started
    with pytest.raises(ValueError):
        store.submit("P001",trials[0].task,"no_clarification"," ",.5,3)
    response=store.submit("P001",trials[0].task,"request_clarification","Artificial unit-test response, not human research.",.5,3)
    assert response.elapsed_seconds==20
    with pytest.raises(sqlite3.IntegrityError):
        store.submit("P001",trials[0].task,"no_clarification","Cannot overwrite an answer.",.5,3)
    result=analyze(tmp_path/"study",root)
    assert result["status"]=="awaiting_independent_labels"
    assert all(row["accuracy"] is None for row in result["groups"].values())
    assert result["observed_active_responses"]==1
    assert result["unanswered_active_trials"]==8
    store.withdraw("P001","Artificial unit-test withdrawal.")
    assert len(store.export()["responses"])==1
    assert analyze(tmp_path/"study",root)["observed_active_responses"]==0
    with pytest.raises(ValueError,match="consent"):
        store.start("P001",trials[1].task)


def test_scoring_requires_independent_labels_and_preserves_missingness(settings,tmp_path):
    root,mappings=dataset(tmp_path)
    plan=asyncio.run(prepare(root,mappings,tmp_path/"study",3,1,settings))
    clock=Clock()
    store=StudyStore(tmp_path/"study",clock)
    store.consent("P001",True)
    labels=make_packet(root,tmp_path/"annotation-packet",settings)
    for row in labels["scenarios"]:
        row["rationale"]="Artificial regression labels, not actual independent annotation."
        if row["id"]!="r02":
            row["assumptions"]=["specification.md:2:2"]
    labels["review"]={"reviewer":"Unit-test only", "independent_of_detector_author":True,"completed":True}
    gold=tmp_path/"review.json"
    gold.write_text(json.dumps(labels))
    for trial in sorted((t for t in plan.trials if t.participant=="P001"),key=lambda t:t.order):
        store.start("P001",trial.task)
        clock.now+=timedelta(seconds=4000 if trial.order==0 else 10)
        answer="no_clarification" if trial.scenario_id=="r02" else "request_clarification"
        store.submit("P001",trial.task,answer,"Artificial response.",.7,2)
    result=analyze(tmp_path/"study",root,gold)
    assert result["independent_review_attested"]
    assert all(row["accuracy"]==1 for row in result["groups"].values())
    assert result["observed_active_responses"]==3 and result["unanswered_active_trials"]==6
    assert sum(row["timing_exclusions"] for row in result["groups"].values())==1
    labels["review"]["independent_of_detector_author"]=False
    gold.write_text(json.dumps(labels))
    assert all(row["accuracy"] is None for row in analyze(tmp_path/"study",root,gold)["groups"].values())


def test_bad_study_sizes_and_overwriting_materials_are_rejected(settings,tmp_path):
    root,mappings=dataset(tmp_path)
    with pytest.raises(ValueError,match="groups of three"):
        asyncio.run(prepare(root,mappings,tmp_path/"bad",4,0,settings))
    asyncio.run(prepare(root,mappings,tmp_path/"study",3,0,settings))
    with pytest.raises(ValueError,match="new empty"):
        asyncio.run(prepare(root,mappings,tmp_path/"study",3,0,settings))
