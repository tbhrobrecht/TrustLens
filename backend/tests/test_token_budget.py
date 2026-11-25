import asyncio
import hashlib
import json

import httpx
import pytest
from tokenizers import Tokenizer, models, pre_tokenizers

from trustlens.analysis import AnalysisError, OpenAICompatibleEngine
from trustlens.models import AnalysisOutput, Artifact
from trustlens.llm_smoke import comparison_snapshot
from trustlens.token_budget import budget_identity


def configured(settings, tmp_path):
    tokenizer = Tokenizer(models.WordLevel({'[UNK]': 0, 'word': 1}, unk_token='[UNK]'))
    tokenizer.pre_tokenizer = pre_tokenizers.Whitespace()
    path = tmp_path/'tokenizer.json'; tokenizer.save(str(path))
    settings.llm_model = settings.llm_tokenizer_model = 'counting-model'
    settings.llm_api_key = 'ollama'
    settings.llm_tokenizer_path = str(path)
    settings.llm_max_output_tokens = 256
    settings.llm_context_window = 16384
    return path


def test_local_tokenizer_prevents_byte_false_rejection_and_records_identity(settings, tmp_path):
    path = configured(settings, tmp_path)
    snapshot = comparison_snapshot('authorized', settings)
    text = 'word '*5000
    snapshot.artifacts.append(Artifact(path='data.txt', content=text, kind='other', size_bytes=len(text.encode())))
    calls = []
    def handler(request):
        calls.append(request)
        return httpx.Response(200,json={'choices':[{'finish_reason':'stop','message':{'content':AnalysisOutput(findings=[]).model_dump_json()}}]})
    engine = OpenAICompatibleEngine(settings,httpx.MockTransport(handler))
    asyncio.run(engine.analyze_bundle(snapshot))
    assert len(calls) == 1 and engine.last_run.estimated_input_tokens < settings.llm_context_window
    assert engine.last_run.token_count_method == 'local_tokenizer'
    assert engine.last_run.tokenizer_sha256 == hashlib.sha256(path.read_bytes()).hexdigest()


@pytest.mark.parametrize('problem', ['missing', 'mismatched', 'invalid'])
def test_tokenizer_configuration_errors_never_fall_back_or_send_source(settings, tmp_path, problem):
    path = configured(settings, tmp_path)
    if problem == 'missing': path.unlink()
    elif problem == 'mismatched': settings.llm_model = 'another-model'
    else: path.write_text('not tokenizer JSON')
    def forbidden(request): raise AssertionError('No request allowed')
    with pytest.raises(AnalysisError) as error:
        asyncio.run(OpenAICompatibleEngine(settings,httpx.MockTransport(forbidden)).analyze_bundle(comparison_snapshot('authorized',settings)))
    assert error.value.code == 'tokenizer_configuration'


def test_tokenized_input_still_reserves_output_and_rejects_real_oversize(settings,tmp_path):
    configured(settings,tmp_path)
    snapshot = comparison_snapshot('authorized',settings)
    for i in range(4):
        text='word '*5000
        snapshot.artifacts.append(Artifact(path=f'data{i}.txt',content=text,kind='other',size_bytes=len(text.encode())))
    def forbidden(request): raise AssertionError('No request allowed')
    with pytest.raises(AnalysisError) as error:
        asyncio.run(OpenAICompatibleEngine(settings,httpx.MockTransport(forbidden)).analyze_bundle(snapshot))
    assert error.value.code == 'context_limit'


def test_frozen_budgets_record_vocabulary_and_pdf_limits_without_disk_paths(settings, tmp_path):
    path = configured(settings, tmp_path)
    identity = budget_identity(settings)
    assert identity['tokenizer_sha256'] == hashlib.sha256(path.read_bytes()).hexdigest()
    assert identity['tokenizer_model'] == settings.llm_model
    assert identity['max_pdf_pages'] == settings.max_pdf_pages
    assert str(path) not in json.dumps(identity)
    settings.llm_model = 'another-model'
    assert budget_identity(settings, include_llm=False)['tokenizer_sha256'] is None
