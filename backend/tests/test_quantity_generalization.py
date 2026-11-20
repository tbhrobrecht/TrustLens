import asyncio

import pytest

from trustlens.discovery import discover_assumptions, discover_relationships, tokens
from trustlens.pipeline import automatic_analysis
from trustlens.research import ablate
from trustlens.text_signals import quantities, word_number
from test_milestone04 import repository


@pytest.mark.parametrize("words,digits",[("one day","24 hours"),("two weeks","14 days"),("one hundred and twenty minutes","2 hours"),("twenty-one days","3 weeks"),("three retries","3 retries")])
def test_conventional_word_quantities_are_exactly_unit_normalized(words,digits):
    assert quantities(words)==quantities(digits)


@pytest.mark.parametrize("phrase",["one one","hundred","one hundred and","nineteen twenty","twenty zero"])
def test_unsupported_number_grammar_abstains(phrase):
    assert word_number(phrase) is None


def test_lexical_and_unit_normalization_are_general_not_scenario_names():
    assert tokens("deliveries retries policies classes status")==tokens("delivery retry policy class status")
    assert not quantities("one or two days")
    snap=repository("Diagnostic records must be retained for three weeks.","Diagnostic records are retained for 21 days.","")
    assert not discover_assumptions(snap,[])


def test_numeric_prose_relationship_and_ablation_are_evidence_backed(settings):
    snap=repository("Retry failed deliveries automatically.","Delivery retries use a retry delay of six seconds.",'def retry_delay():\n    """Return the initial delay."""\n    return 6\n','from policy import retry_delay\ndef test_delay():\n    assert retry_delay() == 6\n')
    result=asyncio.run(automatic_analysis(snap,settings))
    assert len(result.findings)==1
    impl=next(r for r in result.relationships if r.kind=="IMPLEMENTS")
    assert impl.rule=="prose_identifier_numeric_v4" and impl.source.end_line==3
    assert ablate(result,"static_full")["promotions"]
    assert not ablate(result,"without_prose_links")["promotions"]
    snap.artifacts[2].content='def unrelated_number():\n    return 6\n'
    assert not any(r.kind=="IMPLEMENTS" for r in discover_relationships(snap)[0])


def test_empty_strings_and_naked_shared_numbers_are_not_prose_links():
    empty=repository("Report export format is unspecified.","Report export format uses only a default.",'def export_format():\n    return ""\n')
    numeric=repository("Retry failed deliveries.","Retry delay is associated with ticket 6.",'def retry_delay():\n    return 6\n')
    assert not discover_relationships(empty)[0]
    assert not discover_relationships(numeric)[0]
