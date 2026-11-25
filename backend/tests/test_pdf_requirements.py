import asyncio
import base64
import hashlib
import io
import json
import subprocess

import httpx
import pytest
from pydantic import ValidationError
from pypdf import PdfWriter
from pypdf.generic import DecodedStreamObject, DictionaryObject, NameObject

from trustlens.analysis import AnalysisError, OpenAICompatibleEngine, validate_evidence
from trustlens.graph_builder import build_graph
from trustlens.ingestion import IngestionError, build_artifacts, ingest_github, ingest_local
from trustlens.models import AnalysisOutput, AnalysisRequest, Artifact, Candidate, Evidence, Snapshot
from trustlens.pdf_text import extract_pdf
from trustlens.pipeline import automatic_analysis


def pdf_bytes(texts=("Human requirements", "Notification channel is unspecified.")):
    writer = PdfWriter()
    font = writer._add_object(DictionaryObject({NameObject('/Type'): NameObject('/Font'), NameObject('/Subtype'): NameObject('/Type1'), NameObject('/BaseFont'): NameObject('/Helvetica')}))
    for text in texts:
        page = writer.add_blank_page(width=612, height=792)
        page[NameObject('/Resources')] = DictionaryObject({NameObject('/Font'): DictionaryObject({NameObject('/F1'): font})})
        stream = DecodedStreamObject()
        text = text.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')
        stream.set_data(f'BT /F1 12 Tf 40 740 Td ({text}) Tj ET'.encode())
        page[NameObject('/Contents')] = writer._add_object(stream)
    output = io.BytesIO()
    writer.write(output)
    return output.getvalue()


def test_pdf_text_has_page_mapping_original_digest_and_unverified_baseline(settings):
    data = pdf_bytes()
    warnings = []
    artifacts = build_artifacts([('workstations/notify_worksheet.pdf', data)], AnalysisRequest(), settings, warnings)
    artifact = artifacts[0]
    assert artifact.kind == 'requirements' and artifact.media_type == 'application/pdf'
    assert artifact.source_sha256 == hashlib.sha256(data).hexdigest()
    assert artifact.source_size_bytes == len(data) and artifact.size_bytes == len(artifact.content.encode())
    assert artifact.page_count == 2 and [p.page for p in artifact.pages] == [1, 2]
    page = artifact.pages[1]
    assert artifact.content.splitlines()[page.start_line-1:page.end_line] == ['Notification channel is unspecified.']
    assert any('does not verify human authorship' in w for w in warnings)


@pytest.mark.parametrize('case', ['malformed', 'source_bytes', 'page_limit', 'text_limit', 'encrypted', 'no_text'])
def test_unreadable_or_excessive_pdfs_do_not_silently_become_requirements(settings, case):
    data = pdf_bytes()
    if case == 'malformed': data = b'not a PDF'
    elif case == 'source_bytes': settings.max_pdf_source_bytes = 100
    elif case == 'page_limit': settings.max_pdf_pages = 1
    elif case == 'text_limit': settings.max_file_bytes = 10
    elif case == 'no_text':
        writer = PdfWriter(); writer.add_blank_page(width=100, height=100)
        stream = io.BytesIO(); writer.write(stream); data = stream.getvalue()
    else:
        writer = PdfWriter(); writer.add_blank_page(width=100, height=100); writer.encrypt('password')
        stream = io.BytesIO(); writer.write(stream); data = stream.getvalue()
    warnings = []
    artifacts = build_artifacts([('instructions.pdf', data), ('code.py', b'pass')], AnalysisRequest(), settings, warnings)
    assert [a.path for a in artifacts] == ['code.py']
    assert any('Skipped' in w and ('PDF' in w or 'oversized' in w) for w in warnings)


def test_pdf_parser_timeout_is_explicit_and_baseline_selection_fails_closed(settings, monkeypatch):
    def timeout(*args, **kwargs):
        raise subprocess.TimeoutExpired('pdf worker', 1)
    monkeypatch.setattr('trustlens.pdf_text.subprocess.run', timeout)
    warnings = []
    with pytest.raises(IngestionError, match='requirements baseline'):
        build_artifacts([('instructions.pdf', pdf_bytes()), ('code.py', b'pass')], AnalysisRequest(requirement_paths=['instructions.pdf']), settings, warnings)
    assert any('time limit' in w for w in warnings)


def test_selected_baseline_is_included_outside_code_scope_without_path_escape(settings, tmp_path):
    (tmp_path/'game.py').write_text('pass\n')
    (tmp_path/'instructions.pdf').write_bytes(pdf_bytes())
    (tmp_path/'credentials.md').write_text('must not be ingested')
    settings.local_root = str(tmp_path)
    snapshot = ingest_local(AnalysisRequest(source='local', scope='game.py', requirement_paths=['instructions.pdf']), settings)
    assert {a.path for a in snapshot.artifacts} == {'game.py', 'instructions.pdf'}
    assert next(a for a in snapshot.artifacts if a.path == 'instructions.pdf').kind == 'requirements'
    with pytest.raises(IngestionError, match='requirements baseline'):
        ingest_local(AnalysisRequest(source='local', scope='game.py', requirement_paths=['credentials.md']), settings)
    for invalid in ('../outside.pdf', '/outside.pdf', 'C:/outside.pdf', 'folder\\outside.pdf', 'image.png'):
        with pytest.raises(ValidationError): AnalysisRequest(requirement_paths=[invalid])


def test_pdf_raw_blobs_remain_pinned_and_share_text_selection_bounds(settings):
    data = pdf_bytes()
    sha = hashlib.sha1(b'blob '+str(len(data)).encode()+b'\0'+data).hexdigest()
    calls = []
    def handler(request):
        calls.append(request.url.path)
        path = request.url.path
        if path == '/repos/owner/repo': result = {'private': False}
        elif '/commits/' in path: result = {'sha': 'pinned', 'commit': {'tree': {'sha': 'tree'}}}
        elif '/git/trees/' in path: result = {'truncated': False, 'tree': [{'path':'instructions.pdf','type':'blob','mode':'100644','size':len(data),'sha':sha}]}
        else:
            assert path.endswith('/git/blobs/'+sha)
            assert request.headers['accept'] == 'application/vnd.github.raw+json'
            return httpx.Response(200, content=data, headers={'content-type':'application/pdf'})
        return httpx.Response(200, json=result)
    snapshot = asyncio.run(ingest_github(AnalysisRequest(source='github', repository_url='https://github.com/owner/repo'), settings, httpx.MockTransport(handler)))
    assert snapshot.revision == 'pinned' and snapshot.artifacts[0].source_sha256 == hashlib.sha256(data).hexdigest()
    assert len(calls) == 4


def test_pdf_baseline_allows_real_candidate_schema_and_page_citations(settings):
    settings.llm_model, settings.llm_api_key = 'mock-model', 'ollama'
    artifacts = build_artifacts([('worksheet.pdf', pdf_bytes()), ('specification.md', b'Notifications use email only.')], AnalysisRequest(), settings, [])
    snapshot = Snapshot(repository='fixture', branch='test', revision='immutable', source='benchmark', scope='', artifacts=artifacts, warnings=[])
    pdf = artifacts[0]; page = pdf.pages[1]
    evidence = [Evidence(path=pdf.path, start_line=page.start_line, end_line=page.end_line, quote='Notification channel is unspecified.', role='human_requirement'), Evidence(path='specification.md', start_line=1, end_line=1, quote='Notifications use email only.', role='generated_decision')]
    candidate = Candidate(title='Email-only channel needs clarification', category='behavior', severity='medium', rationale='The baseline leaves the channel unspecified; the specification chooses email only.', alternatives=['Ask the requirement owner to choose a channel'], affected_artifacts=['specification.md'], impact='Alternative channels may be excluded.', confidence=.8, evidence=evidence)
    def handler(request):
        payload = json.loads(request.content)
        assert payload['response_format']['json_schema']['schema']['properties']['findings']['maxItems'] == 20
        return httpx.Response(200, json={'choices':[{'finish_reason':'stop','message':{'content':AnalysisOutput(findings=[candidate]).model_dump_json()}}]})
    analysis = asyncio.run(automatic_analysis(snapshot, settings, 'hybrid', OpenAICompatibleEngine(settings, httpx.MockTransport(handler))))
    assert analysis.assessment.status == 'completed' and analysis.assessment.requirement_paths == ['worksheet.pdf']
    assert analysis.findings[0].status == 'pending'
    graph = build_graph(analysis)
    assert any(n.kind == 'Evidence' and n.attributes.get('pdf_pages') == [2] for n in graph.nodes)
    assert any(n.attributes.get('source_sha256') == pdf.source_sha256 for n in graph.nodes)
    analysis.findings[0].evidence[0].quote = 'Invented approval'
    with pytest.raises(AnalysisError): validate_evidence(analysis.findings, snapshot)
