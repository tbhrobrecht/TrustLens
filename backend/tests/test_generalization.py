import asyncio

import pytest
from test_milestone04 import repository

from trustlens.discovery import discover_assumptions, discover_relationships
from trustlens.graph_algorithms import propagation_report
from trustlens.graph_builder import build_graph
from trustlens.pipeline import automatic_analysis
from trustlens.text_signals import quantities


def test_time_constraints_are_unit_aware_and_authorization_is_not_just_a_cue():
    assert quantities("2 weeks") == quantities("14 days") == quantities("336 hours")
    snap = repository("Keep telemetry records for diagnostics.", "Telemetry records are retained for 14 days.", "")
    assert discover_assumptions(snap, [])
    snap.artifacts[0].content = "Telemetry records must be retained for 2 weeks."
    assert not discover_assumptions(snap, [])


@pytest.mark.parametrize("text", ["Customer notifications remain supported; the channel remains unspecified.", "For example, customer notifications use XML only in this walkthrough."])
def test_preserved_open_choice_and_examples_are_not_selected_decisions(text):
    assert not discover_assumptions(repository("Customer notification channel is unspecified.", text, ""), [])


def test_authorization_paraphrases_are_normalized():
    snap = repository("Customer notifications use electronic mail exclusively.", "Customer notifications use email only.", "")
    assert not discover_assumptions(snap, [])


@pytest.mark.parametrize("binding,call", [("import policy", "policy.export_format()"), ("import policy as p", "p.export_format()"), ("from policy import export_format as fmt", "fmt()")])
def test_module_and_alias_calls_form_target_specific_promotions(settings, binding, call):
    snap = repository("Report export format is unspecified.", 'Function `export_format` returns `"XML"` for report exports.', 'def export_format():\n    return "XML"\n', binding + '\ndef test_policy():\n    assert ' + call + ' == "XML"\n')
    result = asyncio.run(automatic_analysis(snap, settings))
    assert len(result.relationships) == 2
    assert propagation_report(build_graph(result), result.findings[0].id).promotions
    if "import policy" in binding:
        snap.artifacts[-1].content = binding + '\n' + call.split('.')[0] + ' = None\ndef test_policy():\n    assert ' + call + ' == "XML"\n'
        assert not any(r.kind == "TESTS" for r in discover_relationships(snap)[0])


def test_wrapper_value_assertion_does_not_enforce_inner_policy(settings):
    snap = repository("Report export format is unspecified.", 'Function `export_format` returns `"XML"` for report exports.', 'def export_format():\n    return "XML"\n\ndef wrapper(value):\n    return True\n', 'from policy import export_format, wrapper\ndef test_policy():\n    assert wrapper(export_format()) is True\n')
    result = asyncio.run(automatic_analysis(snap, settings))
    graph = build_graph(result)
    assert len([e for e in graph.edges if e.kind == "TESTS"]) == 2
    assert not propagation_report(graph, result.findings[0].id).promotions
