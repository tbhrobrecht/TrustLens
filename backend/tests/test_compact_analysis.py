import asyncio
import json
from pathlib import Path

import httpx
import pytest
from fastapi.testclient import TestClient

from trustlens.analysis import AnalysisError, OpenAICompatibleEngine
from trustlens.api import create_app
from trustlens.compact_analysis import request_material, line_catalog
from trustlens.llm_smoke import comparison_snapshot
from trustlens.pipeline import automatic_analysis


def compact(settings):
    settings.llm_model = 'any-local-model'
    settings.llm_api_key = 'ollama'
    settings.llm_request_format = 'compact'
    settings.llm_output_scope = 'findings'
    settings.llm_max_findings = 4
    return settings


def wire_candidate(snapshot):
    _,catalog,_=line_catalog(snapshot)
    requirement=next(i for i,(a,n) in catalog.items() if a.kind=='requirements' and n==2)
    decision=next(i for i,(a,n) in catalog.items() if a.kind=='specification' and n==2)
    return dict(title='Deadline needs authorization', category='policy', severity='medium',
                rationale='The requirement leaves the deadline unspecified.', alternatives=['Ask the owner.'],
                impact='Cancellations may be blocked.', confidence=.75,
                requirement_lines=[requirement],decision_lines=[decision],supporting_lines=[])



def response(findings):
    return httpx.Response(200,json={'choices':[{'finish_reason':'stop','message':{'content':json.dumps({'findings':findings})}}]})


def test_compact_protocol_preserves_every_source_line_and_resolves_exact_quotes(settings):
    compact(settings)
    snapshot = comparison_snapshot('unauthorized', settings)
    snapshot.artifacts[0].content += '\n    Unicode cafÃƒÆ’Ã‚Â© < 5; "quoted"\r\n'
    files,schema=request_material(snapshot,4)
    assert len(files) == len(snapshot.artifacts)
    _,catalog,requirement_max=line_catalog(snapshot)
    for file in files:
        source=next(a for a in snapshot.artifacts if a.path==file['path'])
        rendered=file['numbered_text'].split('\n')
        assert len(rendered)==len(source.content.splitlines())
        for number,(original,display) in enumerate(zip(source.content.splitlines(),rendered),1):
            if original.strip():
                identifier,text=display.split('|',1)
                assert catalog[int(identifier)]==(source,number) and text==original
            else: assert display==original
    properties=schema['$defs']['CompactCandidate']['properties']
    assert properties['requirement_lines']['items']['maximum']==requirement_max
    assert properties['decision_lines']['items']['minimum']==requirement_max+1
    assert set(schema['properties']) == {'findings'}
    calls=[]
    def handler(request):
        payload=json.loads(request.content); calls.append(payload)
        assert payload['response_format']['json_schema']['schema']['properties']['findings']['maxItems'] == 4
        assert 'quote' not in payload['response_format']['json_schema']['schema']['$defs']['CompactCandidate']['properties']
        return response([wire_candidate(snapshot)])
    analysis=asyncio.run(automatic_analysis(snapshot,settings,'hybrid',OpenAICompatibleEngine(settings,httpx.MockTransport(handler))))
    assert len(calls) == 1 and len(analysis.findings) == 1
    for evidence in analysis.findings[0].evidence:
        artifact=next(a for a in snapshot.artifacts if a.path==evidence.path)
        assert evidence.quote == '\n'.join(artifact.content.splitlines()[evidence.start_line-1:evidence.end_line])
    assert analysis.findings[0].status == 'pending'
    assert analysis.snapshot.artifacts == snapshot.artifacts
    assert any('at most 4' in w for w in analysis.snapshot.warnings)


@pytest.mark.parametrize('problem',['unknown_line','zero','role','support','generated_quote','too_many'])
def test_compact_invalid_citations_fail_closed_without_retries(settings,problem):
    compact(settings); snapshot=comparison_snapshot('unauthorized',settings)
    candidate=wire_candidate(snapshot)
    if problem=='unknown_line': candidate['requirement_lines']=[99999]
    elif problem=='zero': candidate['decision_lines']=[0]
    elif problem=='role': candidate['decision_lines']=candidate['requirement_lines']
    elif problem=='support': candidate['supporting_lines']=[99999]
    elif problem=='generated_quote': candidate['quote']='invented'
    findings=[candidate]*5 if problem=='too_many' else [candidate]
    calls=[]
    def handler(request): calls.append(request); return response(findings)
    engine=OpenAICompatibleEngine(settings,httpx.MockTransport(handler))
    with pytest.raises(AnalysisError): asyncio.run(engine.analyze_bundle(snapshot))
    assert len(calls)==1 and engine.last_run is None


def test_compact_never_downgrades_full_semantic_proposals(settings):
    compact(settings); settings.llm_output_scope='full'
    def forbidden(request): raise AssertionError('No request')
    with pytest.raises(AnalysisError,match='Compact requests require'):
        asyncio.run(OpenAICompatibleEngine(settings,httpx.MockTransport(forbidden)).analyze_bundle(comparison_snapshot('authorized',settings)))


@pytest.mark.parametrize('failure,code,status',[(httpx.ConnectError('private'),'ingestion_connection',502),(httpx.ReadTimeout('private'),'ingestion_timeout',504),(TimeoutError(),'ingestion_timeout',504)])
def test_api_acquisition_errors_are_separate_from_model_errors(settings,monkeypatch,failure,code,status):
    async def fail(*args): raise failure
    monkeypatch.setattr('trustlens.api.ingest_github',fail)
    with TestClient(create_app(settings)) as client:
        result=client.post('/api/analyses',json={'source':'github','repository_url':'https://github.com/owner/repo'})
        assert result.status_code==status
        assert result.headers['x-trustlens-error']==code
        assert 'private' not in result.json()['detail']
        assert client.get('/api/analyses').json()==[]


def test_api_deadline_after_acquisition_is_an_analysis_failure(settings,monkeypatch):
    async def timeout(*args): raise TimeoutError()
    monkeypatch.setattr('trustlens.api.automatic_analysis',timeout)
    with TestClient(create_app(settings)) as client:
        result=client.post('/api/analyses',json={'source':'demo','analysis_method':'static'})
        assert result.status_code==504 and result.headers['x-trustlens-error']=='analysis_deadline'
        assert 'The analysis exceeded' in result.json()['detail']
        assert client.get('/api/analyses').json()==[]
