"""Discovery v5: committed values, policy cues and structural noise in real design docs."""
from trustlens.discovery import discover_assumptions
from trustlens.models import Artifact, Snapshot
from trustlens.text_signals import policy_cues, values


def snapshot(requirements: str, specification: str) -> Snapshot:
    arts = [Artifact(path="requirements.md", kind="requirements", content=requirements, size_bytes=len(requirements)),
            Artifact(path="docs/specification.md", kind="specification", content=specification, size_bytes=len(specification))]
    return Snapshot(repository="unit", branch="main", revision="r", source="github", scope="", artifacts=arts, warnings=[])


def decisions(req: str, spec: str) -> list[int]:
    return [e.start_line for c in discover_assumptions(snapshot(req, spec), []) for e in c.evidence if e.role == "generated_decision"]


def test_values_keep_commitments_and_drop_labels():
    assert values("Slots run between 08:00 and 18:00, 30 minutes each.") == {"08:00", "18:00", "30"}
    assert values("Fines are 0.25 USD per day, capped at 10 USD.") == {"0.25", "10"}
    assert values("Each link can be used once; overstays cost double.") == {"1", "x2"}
    for label in ("**Validates: Requirements 1.1, 1.2**", "Property 3: score update", "API at http://localhost:8000",
                  '"created_at": "2024-01-15T10:30:00Z"', "Spring Boot 3.4.1", "Sky: #87CEEB"):
        assert not values(label), label


def test_conditions_written_as_when_cover_a_specification_if():
    assert policy_cues("Redirect to the dashboard if authenticated.") == {"if"}
    assert policy_cues("1. WHILE a user is authenticated, redirect.", human=True) == {"if"}
    assert not policy_cues("Cancellation is allowed when hours_before >= 24.")


def test_new_numbers_and_cues_are_flagged_restatements_are_not():
    req = "# R\nMembers can borrow books.\nCharge a fine for overdue books.\nLibrarians can waive fines.\nOpen questions: loan length, unavailable items.\n"
    spec = "# S\nLoans last 21 days.\nOverdue fines are 0.25 USD per day.\nLibrarians can waive any fine.\nUnavailable items are silently removed.\n"
    assert decisions(req, spec) == [2, 3, 5]


def test_unit_equivalent_and_globally_stated_numbers_are_not_new():
    assert not decisions("# R\nRecords must be kept for three weeks.\n", "# S\nRecords are kept for 21 days.\n")
    assert not decisions("# R\nUnknown todos return 404.\nTodos list is paginated.\n", "# S\n| Not found | 404 | todo list missing |\n")


def test_code_blocks_tables_and_testing_sections_are_skipped():
    spec = "# S\n```python\nMAX = 30\n```\n|---|---|\n## Testing Strategy\n- Minimum 100 iterations per property\n## API\n- Sessions expire after 45 minutes.\n"
    assert decisions("# R\nSessions must expire.\n", spec) == [9]


def test_lines_on_topics_no_requirement_mentions_need_an_open_question_to_cite():
    spec = "# S\nTips are never refunded.\n"
    assert not decisions("# R\nMembers can borrow books.\n", spec)
    assert decisions("# R\nMembers can borrow books.\nOpen questions: payment details.\n", spec) == [2]


def test_lines_restating_the_same_new_numbers_become_one_finding():
    spec = "# S\nMembers cancel only up to 24 hours before.\nThe policy is `hours_before >= 24`.\n"
    found = discover_assumptions(snapshot("# R\nMembers can cancel a reservation before it starts.\n", spec), [])
    assert len(found) == 1 and [e.start_line for e in found[0].evidence if e.role == "supporting_context"] == [3]
