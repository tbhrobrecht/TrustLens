from uuid import uuid4

import pytest

from trustlens.models import Analysis, Artifact, Evidence, Finding, PDFPage, Snapshot
from trustlens.persistence_time import utc_now
from trustlens.requirement_smells import CATEGORIES, detect, line_smells


def terms(text: str) -> list[tuple[str, str]]:
    return [(term, category.id) for _, _, term, category in line_smells(text)]


@pytest.mark.parametrize("text,expected", [
    ("The dashboard shall be user-friendly and fast.", [("user-friendly", "subjective"), ("fast", "vague_performance")]),
    ("Retry as needed, etc.", [("as needed", "vague_quantifier"), ("etc.", "open_ended")]),
    ("Notify by email and/or SMS if possible.", [("and/or", "and_or"), ("if possible", "loophole")]),
    ("Retention period: TBD", [("TBD", "incomplete")]),
    ("Use the best algorithm, better than before.", [("best", "superlative"), ("better", "comparative")]),
    ("Follow the applicable regulations as described above.", [("the applicable regulations", "open_reference"), ("as described above", "open_reference")]),
    ("Users may upload any number of files, stored indefinitely.", [("any number of", "unbounded"), ("indefinitely", "unbounded")]),
])
def test_lexicon_covers_each_smell_family(text, expected):
    assert terms(text) == expected


def test_precise_wording_and_embedded_words_are_not_flagged():
    assert terms("Reject cancellations less than 24 hours before the start time.") == []
    assert terms("Retry at most 3 times; breakfast menus and steadfast rules are fine.") == []
    # Longest phrase wins: "as needed" is one hit, not "as needed" plus a sub-term.
    assert len(line_smells("Scale as needed.")) == 1


def test_every_category_has_a_label_and_explanation():
    assert len({c.id for c in CATEGORIES}) == len(CATEGORIES)
    assert all(c.label and c.explanation.endswith(".") and c.terms for c in CATEGORIES)


def analysis(artifacts: list[Artifact], findings: list[Finding] | None = None) -> Analysis:
    snapshot = Snapshot(repository="fixture", branch="main", revision="abc", source="demo", scope="", artifacts=artifacts, warnings=[])
    return Analysis(id=str(uuid4()), created_at=utc_now(), mode="static", model=None, snapshot=snapshot, findings=findings or [])


def finding(path: str, start: int, end: int) -> Finding:
    evidence = [Evidence(path=path, start_line=start, end_line=end, quote="q", role="human_requirement"), Evidence(path="spec.md", start_line=1, end_line=1, quote="q", role="generated_decision")]
    return Finding(id=str(uuid4()), title="t", category="policy", severity="high", rationale="r", alternatives=["a"], affected_artifacts=["spec.md"], impact="i", confidence=0.5, evidence=evidence)


def test_detect_reports_positions_and_links_findings_whose_requirement_evidence_covers_the_line():
    content = "# Requirements\nMembers can cancel.\nNotify members as needed.\n```\nfast code sample\n```\nKeep it simple."
    req = Artifact(path="docs/requirements.md", content=content, kind="requirements", size_bytes=len(content))
    code = Artifact(path="src/app.py", content="fast = True  # simple", kind="code", size_bytes=20)
    covering, elsewhere = finding("docs/requirements.md", 2, 3), finding("docs/requirements.md", 7, 7)
    report = detect(analysis([req, code], [covering, elsewhere]))
    assert report.scanned_paths == ["docs/requirements.md"]
    assert [(s.line, s.term, s.category) for s in report.smells] == [(3, "as needed", "vague_quantifier"), (7, "simple", "subjective")]
    first = report.smells[0]
    assert (first.column, first.end_column) == (16, 25)
    assert content.splitlines()[2][first.column - 1:first.end_column - 1] == "as needed"
    assert first.finding_ids == [covering.id]
    assert report.smells[1].finding_ids == [elsewhere.id]
    assert first.label == "vague quantifier" and first.explanation


def test_files_cited_as_human_requirements_are_scanned_and_pdf_lines_report_pages():
    readme = Artifact(path="README.md", content="Intro\nResponses must be fast.", kind="other", size_bytes=10)
    pdf = Artifact(path="brief.pdf", content="Title\nPage one\nShould be intuitive", kind="requirements", size_bytes=30, media_type="application/pdf", source_sha256="a" * 64, extraction_method="test", page_count=2, pages=[PDFPage(page=1, start_line=1, end_line=2), PDFPage(page=2, start_line=3, end_line=3)])
    report = detect(analysis([readme, pdf], [finding("README.md", 2, 2)]))
    assert set(report.scanned_paths) == {"README.md", "brief.pdf"}
    by_term = {s.term: s for s in report.smells}
    assert by_term["fast"].finding_ids and by_term["fast"].page is None
    assert by_term["intuitive"].page == 2


def test_detect_caps_output():
    content = "fast " * 50
    report = detect(analysis([Artifact(path="r.md", content=content, kind="requirements", size_bytes=len(content))]), limit=10)
    assert len(report.smells) == 10 and report.truncated


def test_endpoint_returns_demo_smells_linked_to_findings(client):
    created = client.post("/api/analyses", json={"source": "demo"}).json()
    body = client.get(f"/api/analyses/{created['id']}/requirement-smells").json()
    assert body["source"].startswith("Heuristic lexicon")
    found = {(s["path"], s["line"], s["term"]) for s in body["smells"]}
    assert ("requirements.md", 7, "simple") in found
    assert ("requirements.md", 9, "Open questions") in found
    ids = {f["id"] for f in created["findings"]}
    assert any(set(s["finding_ids"]) & ids for s in body["smells"])
    assert client.get("/api/analyses/missing/requirement-smells").status_code == 404
