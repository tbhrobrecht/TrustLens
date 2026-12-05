import json
import re

from trustlens.export import md_block, md_code, md_text


def demo(client):
    analysis = client.post("/api/analyses", json={"source": "demo"}).json()
    return analysis, {f["title"]: f for f in analysis["findings"]}


def decide(client, analysis, finding, action, reviewer, note):
    response = client.post(f"/api/analyses/{analysis['id']}/findings/{finding['id']}/decisions", json={"action": action, "reviewer": reviewer, "note": note})
    assert response.status_code == 201


def download(client, analysis, fmt):
    response = client.get(f"/api/analyses/{analysis['id']}/export", params={"format": fmt})
    assert response.status_code == 200
    return response


CUTOFF = "A 24-hour cancellation cutoff became policy"
EMAIL = "“Notify members” narrowed to email only"


def test_markdown_report_lists_review_context_decisions_evidence_and_state(client):
    analysis, findings = demo(client)
    decide(client, analysis, findings[CUTOFF], "approved", "Dana", "Operator agreed to 24 hours.")
    decide(client, analysis, findings[EMAIL], "rejected", "Lee", "Members also need SMS.")
    response = download(client, analysis, "md")
    assert response.headers["content-type"] == "text/markdown; charset=utf-8"
    assert re.fullmatch(r'attachment; filename="trustlens-trustlens-booking-service-[0-9a-f]{8}\.md"', response.headers["content-disposition"])
    report = response.text
    assert report.startswith("# TrustLens audit report\n")
    assert analysis["snapshot"]["revision"] in report and "Deterministic demo" in report
    assert "| Approved | 1 |" in report and "| Rejected | 1 |" in report and "| **Total** | **6** |" in report
    section = report.split("A 24-hour cancellation cutoff became policy", 1)[1].split("\n### ", 1)[0]
    assert "| Status | Approved |" in section
    assert "**Latest decision:** Approved by Dana" in section and "Operator agreed to 24 hours." in section
    assert "| Area | Business rules |" in section and "| Dependency state | Approved" in section
    assert "Human requirement at `requirements.md:4`" in section
    assert "```text\n  Members can reserve a desk for a date and cancel a reservation.\n  ```" in section
    assert "Ambiguous requirement wording" in report and "`Open questions`" in report


def test_markdown_escapes_untrusted_text():
    assert md_text("<script>alert(1)</script> [x](javascript:1) *b* a|b") == "&lt;script&gt;alert(1)&lt;/script&gt; \\[x\\](javascript:1) \\*b\\* a\\|b"
    assert md_text("# heading") == "\\# heading" and md_text("1. item") == "1\\. item" and md_text("- item") == "\\- item"
    assert md_text("line\nbreak") == "line break"
    assert md_code("a`b") == "``a`b``" and md_code("`x") == "`` `x ``"
    block = md_block("before\n```\ninjected\n```")
    assert block.startswith("````text\n") and block.endswith("\n````")


def test_markdown_endpoint_neutralizes_reviewer_markup(client):
    analysis, findings = demo(client)
    decide(client, analysis, findings[CUTOFF], "clarify", "<img src=x onerror=alert(1)>", "See [here](javascript:alert(1))")
    report = download(client, analysis, "md").text
    assert "<img" not in report and "[here](" not in report and "\\[here\\](javascript" in report
    assert "&lt;img src=x onerror=alert(1)&gt;" in report


def test_sarif_has_valid_shape_levels_locations_and_suppressions(client):
    analysis, findings = demo(client)
    decide(client, analysis, findings[EMAIL], "rejected", "Lee", "Members also need SMS.")
    response = download(client, analysis, "sarif")
    assert response.headers["content-type"] == "application/sarif+json"
    assert response.headers["content-disposition"].endswith('.sarif"')
    sarif = response.json()
    assert sarif["version"] == "2.1.0" and sarif["$schema"].endswith("sarif-2.1.0.json")
    (run,) = sarif["runs"]
    rules = run["tool"]["driver"]["rules"]
    assert run["tool"]["driver"]["name"] == "TrustLens"
    assert len({r["id"] for r in rules}) == len(rules)
    for result in run["results"]:
        assert rules[result["ruleIndex"]]["id"] == result["ruleId"]
        assert result["level"] in {"error", "warning", "note"} and result["message"]["text"]
        for location in result["locations"]:
            physical = location["physicalLocation"]
            assert physical["artifactLocation"]["uri"] and not physical["artifactLocation"]["uri"].startswith("/")
            assert 1 <= physical["region"]["startLine"] <= physical["region"]["endLine"]
    assumptions = [r for r in run["results"] if r["ruleId"] != "requirement-ambiguity"]
    assert len(assumptions) == 6
    cutoff = next(r for r in assumptions if r["properties"]["findingId"] == findings[CUTOFF]["id"])
    assert cutoff["level"] == "error" and cutoff["ruleId"] == "trustlens.policy-assumption"
    assert cutoff["locations"][0]["physicalLocation"]["artifactLocation"]["uri"] == "generated/specification.md"
    assert {l["message"]["text"] for l in cutoff["relatedLocations"]} >= {"Human requirement"}
    assert "suppressions" not in cutoff and len(cutoff["partialFingerprints"]["trustlensFinding/v1"]) == 64
    rejected = next(r for r in assumptions if r["properties"]["findingId"] == findings[EMAIL]["id"])
    assert rejected["suppressions"] == [{"kind": "external", "status": "accepted", "justification": "Lee: Members also need SMS."}]
    smells = [r for r in run["results"] if r["ruleId"] == "requirement-ambiguity"]
    assert smells and all(r["level"] == "note" and r["locations"][0]["physicalLocation"]["region"]["startColumn"] >= 1 for r in smells)


def test_prov_json_links_artifacts_evidence_findings_analysis_and_reviewers(client):
    analysis, findings = demo(client)
    decide(client, analysis, findings[CUTOFF], "approved", "Dana", "Agreed.")
    response = download(client, analysis, "prov")
    assert response.headers["content-type"] == "application/json"
    assert response.headers["content-disposition"].endswith('.prov.json"')
    doc = response.json()
    assert doc["prefix"]["prov"] == "http://www.w3.org/ns/prov#"
    finding = f"tl:finding/{findings[CUTOFF]['id']}"
    run = f"tl:analysis/{analysis['id']}"
    assert doc["entity"][finding]["tl:status"] == "approved"
    assert doc["activity"][run]["prov:type"] == {"$": "tl:Analysis", "type": "prov:QUALIFIED_NAME"}
    assert doc["agent"]["tl:agent/trustlens"]["prov:type"]["$"] == "prov:SoftwareAgent"
    assert doc["agent"]["tl:agent/reviewer/Dana"]["prov:type"]["$"] == "prov:Person"
    relations = lambda kind: list(doc[kind].values())
    assert {"prov:entity": finding, "prov:activity": run, "prov:time": analysis["created_at"]} in relations("wasGeneratedBy")
    assert {"prov:entity": finding, "prov:agent": "tl:agent/trustlens"} in relations("wasAttributedTo")
    evidence = [k for k, v in doc["entity"].items() if k.startswith(f"tl:evidence/{findings[CUTOFF]['id']}/")]
    assert evidence and all({"prov:generatedEntity": finding, "prov:usedEntity": e} in relations("wasDerivedFrom") for e in evidence)
    artifact = f"tl:artifact/{analysis['snapshot']['revision']}/requirements.md"
    assert artifact in doc["entity"] and {"prov:activity": run, "prov:entity": artifact} in relations("used")
    decisions = [k for k, v in doc["entity"].items() if v["prov:type"]["$"] == "tl:HumanDecision"]
    assert len(decisions) == 1
    assert {"prov:entity": decisions[0], "prov:agent": "tl:agent/reviewer/Dana"} in relations("wasAttributedTo")
    # Every relation refers to declared records.
    declared = set(doc["entity"]) | set(doc["activity"]) | set(doc["agent"])
    for kind in ("used", "wasGeneratedBy", "wasDerivedFrom", "wasAttributedTo", "wasAssociatedWith"):
        for record in doc[kind].values():
            assert all(v in declared for k, v in record.items() if k in {"prov:entity", "prov:activity", "prov:agent", "prov:generatedEntity", "prov:usedEntity"})
    json.dumps(doc)


def test_export_rejects_unknown_formats_and_reviews(client):
    analysis, _ = demo(client)
    assert client.get(f"/api/analyses/{analysis['id']}/export", params={"format": "pdf"}).status_code == 422
    assert client.get("/api/analyses/missing/export", params={"format": "md"}).status_code == 404
    assert client.get(f"/api/analyses/{analysis['id']}/export").headers["content-type"].startswith("text/markdown")
