import asyncio
import json
import shutil

import pytest

from trustlens.benchmark_inputs import INPUT_ROOT
from trustlens.model_comparison import make_plan, run_plan, score_runs, write_new
from trustlens.models import LLMRun
from trustlens.pipeline import automatic_analysis


def inputs(tmp_path):
    root=tmp_path/"inputs"
    shutil.copytree(INPUT_ROOT/"shipping_basis",root/"case")
    (root/"index.json").write_text('[{"id":"case","domain":"shipping"}]')
    return root


def test_repeated_model_tasks_resume_without_reissuing_calls(settings,tmp_path,monkeypatch):
    # Controlled unit-test stand-in, never used as real model evidence.
    root=inputs(tmp_path)
    settings.llm_api_key="test-only"
    plan=make_plan(root,["unit-model"],2,2,settings)
    plan_path=tmp_path/"plan.json"
    write_new(plan_path,plan.model_dump())
    calls=[]
    async def fake(snapshot,config,method):
        if method=="static":
            return await automatic_analysis(snapshot,config,"static")
        calls.append(config.llm_model)
        result=await automatic_analysis(snapshot,config,"static")
        result.mode="hybrid"
        result.model=config.llm_model
        result.llm_run=LLMRun(request_sha256="unit-test-only",elapsed_seconds=0,total_tokens=12)
        return result
    monkeypatch.setattr("trustlens.model_comparison.automatic_analysis",fake)
    path, report=asyncio.run(run_plan(plan_path,root,tmp_path/"run",settings))
    assert calls==["unit-model","unit-model"]
    assert report["attempted_calls"]==2
    assert all(g["status"]=="completed" for g in report["groups"].values())
    asyncio.run(run_plan(plan_path,root,tmp_path/"run",settings))
    assert len(calls)==2
    # Simulate crash after a request marker: resume must not silently bill again.
    completed=next((tmp_path/"run/tasks").glob("*.result.json"))
    completed.unlink()
    _, resumed=asyncio.run(run_plan(plan_path,root,tmp_path/"run",settings))
    assert len(calls)==2
    assert any(r["status"]=="interrupted" for r in resumed["call_ledger"])
    assert any(g["status"]=="incomplete" for g in resumed["groups"].values())
    settings.llm_temperature=1
    with pytest.raises(ValueError,match="budgets"):
        asyncio.run(run_plan(plan_path,root,tmp_path/"run",settings))


def test_unconfigured_plan_has_no_provider_tasks_or_model_scores(settings,tmp_path,monkeypatch):
    root=inputs(tmp_path)
    with pytest.raises(ValueError,match="max_calls"):
        make_plan(root,["unit-model"],3,2,settings)
    plan=make_plan(root,["unit-model"],2,2,settings)
    path=tmp_path/"plan.json"
    write_new(path,plan.model_dump())
    result_path, report=asyncio.run(run_plan(path,root,tmp_path/"run",settings))
    assert report["attempted_calls"]==0
    assert report["groups"]["unit-model/repeat-0/hybrid"]["status"]=="skipped"
    labels=json.loads((INPUT_ROOT.parent/"annotations/ground_truth.json").read_text())
    case=next(r for r in labels["scenarios"] if r["id"]=="shipping_basis")
    case["id"]="case"
    labels["scenarios"]=[case]
    gold=tmp_path/"gold.json"
    write_new(gold,labels)
    scored=score_runs(result_path,root,gold,tmp_path/"score.json",False)
    assert scored["groups"]["unit-model/repeat-0/hybrid"]["metrics"] is None
    assert not scored["repeat_variability"]
    assert scored["groups"]["static"]["metrics"]["micro"]["assumptions"]["f1"]==1


def test_corrupt_or_cross_plan_cache_is_rejected(settings,tmp_path):
    root=inputs(tmp_path)
    plan=make_plan(root,["unit-model"],1,1,settings)
    path=tmp_path/"plan.json"
    write_new(path,plan.model_dump())
    asyncio.run(run_plan(path,root,tmp_path/"run",settings))
    changed=plan.model_copy(update={"models":["another-model"]})
    other=tmp_path/"other.json"
    write_new(other,changed.model_dump())
    with pytest.raises(ValueError,match="another comparison"):
        asyncio.run(run_plan(other,root,tmp_path/"run",settings))
