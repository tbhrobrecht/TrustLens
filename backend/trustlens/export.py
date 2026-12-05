"""Hand-off exports of a review: Markdown audit report, SARIF 2.1.0 and W3C PROV-JSON.

Every export is derived on request from the stored analysis, its append-only
decision history and the derived area and dependency views, so it always reflects
the latest human decisions. Repository text is untrusted: Markdown output escapes
it, and JSON output is serialized by the standard library.
"""
import hashlib
import json
import re
from dataclasses import dataclass
from typing import Literal
from urllib.parse import quote

from .areas import AreaMap
from .assumption_chain import AssumptionMap
from .models import Analysis, Evidence, Finding
from .persistence_time import utc_now
from .requirement_smells import RequirementSmell, SmellReport

ExportFormat = Literal["md", "sarif", "prov"]
TOOL_VERSION = "0.1.0"
SARIF_SCHEMA = "https://json.schemastore.org/sarif-2.1.0.json"
STATUS_LABEL = {"pending": "Needs review", "approved": "Approved", "rejected": "Rejected", "clarify": "Clarification needed"}
CHAIN_LABEL = {"open": "Needs review", "blocked": "Waiting on upstream", "covered": "Covered by approval", "invalidated": "Invalidated", "approved": "Approved", "rejected": "Rejected", "clarify": "Clarification needed"}
ROLE_LABEL = {"human_requirement": "Human requirement", "generated_decision": "Generated decision", "supporting_context": "Supporting context"}
MODE_LABEL = {"deterministic_demo": "Deterministic demo (curated, no LLM)", "static": "Automatic static analysis (no LLM)", "hybrid": "Semantic (LLM) + static analysis", "llm": "LLM hypotheses", "unconfigured": "Ingestion only; analysis not run"}
SEVERITY_LEVEL = {"high": "error", "medium": "warning", "low": "note"}
CATEGORY_RULES = {
    "policy": "A generated artifact turned an open or unstated policy question into a concrete rule.",
    "behavior": "A generated artifact chose user-visible behavior the requirements do not state.",
    "data": "A generated artifact made a data handling or retention choice the requirements do not state.",
    "security": "A generated artifact made a security-relevant choice the requirements do not state.",
    "reliability": "A generated artifact chose failure or operational behavior the requirements do not state.",
}
SMELL_RULE = "requirement-ambiguity"


@dataclass
class ExportContext:
    analysis: Analysis
    areas: AreaMap
    chain: AssumptionMap
    smells: SmellReport

    def area(self, finding_id: str) -> str | None:
        return next((a.label for a in self.areas.assignments if a.finding_id == finding_id), None)

    def state(self, finding_id: str):
        return next((s for s in self.chain.states if s.finding_id == finding_id), None)

    def finding_smells(self, finding_id: str) -> list[RequirementSmell]:
        return [s for s in self.smells.smells if finding_id in s.finding_ids]


def fingerprint(finding: Finding) -> str:
    """Stable across runs: the title plus the generated-decision files it cites."""
    paths = sorted({e.path for e in finding.evidence if e.role == "generated_decision"})
    return hashlib.sha256((finding.title.lower() + "\n" + "\n".join(paths)).encode()).hexdigest()


def finding_number(index: int) -> str:
    return f"ASM-{index:03d}"


def _page_suffix(analysis: Analysis, evidence: Evidence) -> str:
    artifact = next((a for a in analysis.snapshot.artifacts if a.path == evidence.path), None)
    if artifact is None or not artifact.pages:
        return ""
    page = next((p.page for p in artifact.pages if p.start_line <= evidence.start_line <= p.end_line), None)
    return f" (PDF p.{page})" if page else ""


def line_ref(evidence: Evidence) -> str:
    return f"{evidence.path}:{evidence.start_line}" + (f"-{evidence.end_line}" if evidence.end_line != evidence.start_line else "")


def filename(analysis: Analysis, fmt: ExportFormat) -> str:
    slug = re.sub(r"[^a-z0-9]+", "-", analysis.snapshot.repository.lower()).strip("-")[:60] or "review"
    extension = {"md": "md", "sarif": "sarif", "prov": "prov.json"}[fmt]
    return f"trustlens-{slug}-{analysis.id[:8]}.{extension}"


# --- Markdown -----------------------------------------------------------------

# Inline syntax characters; "(" and "!" are inert once "[" and "]" are escaped.
MD_SPECIAL = re.compile(r"([\\`*_\[\]|~])")
MD_BLOCK_START = re.compile(r"^(\s*)([#+=-])")
MD_ORDERED_START = re.compile(r"^(\s*\d+)([.)])")


def md_text(value: str) -> str:
    """Escape untrusted text for inline Markdown: no markup, links or raw HTML survive."""
    value = " ".join(str(value).split())
    value = value.replace("&", "&amp;").replace("<", "&lt;").replace(">", "&gt;")
    value = MD_SPECIAL.sub(r"\\\1", value)
    # Text can also start a list item or table cell, so neutralize block markers.
    value = MD_BLOCK_START.sub(lambda m: m.group(1) + "\\" + m.group(2), value)
    return MD_ORDERED_START.sub(lambda m: m.group(1) + "\\" + m.group(2), value)


def md_code(value: str) -> str:
    """Inline code span whose fence is longer than any backtick run inside it."""
    value = " ".join(str(value).split())
    fence = "`" * (max((len(run) for run in re.findall(r"`+", value)), default=0) + 1)
    pad = " " if value.startswith("`") or value.endswith("`") or not value.strip() else ""
    return f"{fence}{pad}{value}{pad}{fence}"


def md_cell_code(value: str) -> str:
    """Code span inside a GFM table cell, where a bare pipe would split the cell."""
    return md_code(value).replace("|", "\\|")


def md_block(value: str) -> str:
    """Fenced block that the quoted text cannot close early."""
    fence = "`" * max(3, max((len(run) for run in re.findall(r"`{3,}", value)), default=0) + 1)
    return f"{fence}text\n{value.rstrip()}\n{fence}"


def markdown(ctx: ExportContext) -> str:
    a = ctx.analysis
    findings = a.findings
    counts = {status: sum(f.status == status for f in findings) for status in STATUS_LABEL}
    out = [
        "# TrustLens audit report",
        "",
        f"- **Repository:** {md_text(a.snapshot.repository)}",
        f"- **Branch:** {md_code(a.snapshot.branch)}",
        f"- **Revision:** {md_code(a.snapshot.revision)}",
        f"- **Source:** {md_text(a.snapshot.source)}" + (f" · scope {md_code(a.snapshot.scope)}" if a.snapshot.scope else ""),
        f"- **Method:** {md_text(MODE_LABEL[a.mode])}" + (f" · model {md_code(a.model)}" if a.model else ""),
        f"- **Review:** {md_code(a.id)} · created {md_text(a.created_at)}",
        f"- **Exported:** {md_text(utc_now())} by TrustLens {md_text(TOOL_VERSION)}",
    ]
    if a.llm_run:
        out.append(f"- **LLM request SHA-256:** {md_code(a.llm_run.request_sha256)}")
    if a.assessment:
        out.append(f"- **Assessment:** {md_text(a.assessment.status.replace('_', ' '))}. {md_text(a.assessment.message)}")
    out += [
        "",
        "> Findings are hypotheses about undocumented assumptions in generated artifacts. A human approval authorizes the choice; it does not verify behavioral correctness.",
        "",
        "## Summary",
        "",
        "| Status | Count |",
        "| --- | ---: |",
        *[f"| {STATUS_LABEL[s]} | {counts[s]} |" for s in STATUS_LABEL],
        f"| **Total** | **{len(findings)}** |",
        "",
        "## Findings",
    ]
    if not findings:
        out += ["", "No candidate assumptions were recorded for this review."]
    for index, finding in enumerate(findings, start=1):
        latest = finding.decisions[-1] if finding.decisions else None
        state = ctx.state(finding.id)
        area = ctx.area(finding.id)
        out += [
            "",
            f"### {finding_number(index)} · {md_text(finding.title)}",
            "",
            "| Field | Value |",
            "| --- | --- |",
            f"| Status | {STATUS_LABEL[finding.status]} |",
            f"| Severity | {finding.severity} potential impact |",
            f"| Category | {finding.category} |",
            f"| Area | {md_text(area) if area else 'Unassigned'} |",
            f"| Dependency state | {CHAIN_LABEL[state.state] + ' · ' + md_text(state.reason) if state else 'Not available'} |",
            f"| Confidence | {finding.confidence:g} (uncalibrated) |",
            f"| Finding ID | {md_cell_code(finding.id)} |",
            "",
        ]
        if latest:
            out.append(f"**Latest decision:** {STATUS_LABEL[latest.action]} by {md_text(latest.reviewer)} on {md_text(latest.created_at)}. Note: {md_text(latest.note)}")
        else:
            out.append("**Latest decision:** none recorded.")
        out += ["", f"**Rationale.** {md_text(finding.rationale)}", "", f"**Potential impact.** {md_text(finding.impact)}", "", "**Evidence**", ""]
        for evidence in finding.evidence:
            out += [f"- {ROLE_LABEL[evidence.role]} at {md_code(line_ref(evidence))}{_page_suffix(a, evidence)}", "", *("  " + line if line else "" for line in md_block(evidence.quote).splitlines()), ""]
        smells = ctx.finding_smells(finding.id)
        if smells:
            out += ["**Ambiguous requirement wording**", ""]
            out += [f"- {md_code(s.term)} ({md_text(s.label)}) at {md_code(f'{s.path}:{s.line}')}: {md_text(s.explanation)}" for s in smells]
            out.append("")
        if finding.alternatives:
            out += ["**Alternative interpretations**", "", *[f"- {md_text(alt)}" for alt in finding.alternatives], ""]
        if len(finding.decisions) > 1:
            out += ["**Decision history**", "", *[f"{n}. {STATUS_LABEL[d.action]} by {md_text(d.reviewer)} on {md_text(d.created_at)}: {md_text(d.note)}" for n, d in enumerate(finding.decisions, start=1)], ""]
    if ctx.smells.smells:
        out += ["", "## Requirement wording", "", f"{len(ctx.smells.smells)} ambiguous terms in {len({s.path for s in ctx.smells.smells})} requirement files. {md_text(ctx.smells.source)}.", ""]
        out += ["| Location | Term | Smell | Linked findings |", "| --- | --- | --- | ---: |"]
        out += [f"| {md_cell_code(f'{s.path}:{s.line}')} | {md_cell_code(s.term)} | {md_text(s.label)} | {len(s.finding_ids)} |" for s in ctx.smells.smells[:200]]
        if len(ctx.smells.smells) > 200:
            out.append(f"\n{len(ctx.smells.smells) - 200} more terms omitted.")
    if a.snapshot.warnings:
        out += ["", "## Snapshot notices", "", *[f"- {md_text(w)}" for w in a.snapshot.warnings]]
    return "\n".join(out).rstrip() + "\n"


# --- SARIF 2.1.0 ------------------------------------------------------------------

def _location(evidence: Evidence, with_message: bool = False) -> dict:
    location = {"physicalLocation": {"artifactLocation": {"uri": quote(evidence.path, safe="/._-~"), "uriBaseId": "%SRCROOT%"}, "region": {"startLine": evidence.start_line, "endLine": evidence.end_line, "snippet": {"text": evidence.quote}}}}
    if with_message:
        location["message"] = {"text": ROLE_LABEL[evidence.role]}
    return location


def sarif(ctx: ExportContext) -> dict:
    a = ctx.analysis
    categories = sorted({f.category for f in a.findings})
    rule_ids = [f"trustlens.{c}-assumption" for c in categories]
    rules = [{
        "id": rule_id, "name": f"Undocumented{c.title()}Assumption",
        "shortDescription": {"text": f"Undocumented {c} assumption in a generated artifact"},
        "fullDescription": {"text": CATEGORY_RULES[c] + " Review whether a human authorized it."},
        "defaultConfiguration": {"level": "warning"},
        "properties": {"tags": ["assumption", c], "precision": "medium"},
    } for c, rule_id in zip(categories, rule_ids)]
    results = []
    for index, finding in enumerate(a.findings, start=1):
        generated = [e for e in finding.evidence if e.role == "generated_decision"] or finding.evidence
        related = [e for e in finding.evidence if e not in generated]
        latest = finding.decisions[-1] if finding.decisions else None
        state = ctx.state(finding.id)
        result = {
            "ruleId": f"trustlens.{finding.category}-assumption", "ruleIndex": categories.index(finding.category),
            "level": SEVERITY_LEVEL[finding.severity],
            "message": {"text": f"{finding_number(index)} {finding.title}. {finding.rationale}"},
            "locations": [_location(e) for e in generated],
            "partialFingerprints": {"trustlensFinding/v1": fingerprint(finding)},
            "properties": {
                "findingId": finding.id, "status": finding.status, "severity": finding.severity, "confidence": finding.confidence,
                "area": ctx.area(finding.id), "dependencyState": state.state if state else None,
                "latestDecision": latest.model_dump(mode="json") if latest else None, "alternatives": finding.alternatives,
            },
        }
        if related:
            result["relatedLocations"] = [{"id": n, **_location(e, True)} for n, e in enumerate(related)]
        if finding.status == "rejected" and latest:
            result["suppressions"] = [{"kind": "external", "status": "accepted", "justification": f"{latest.reviewer}: {latest.note}"}]
        results.append(result)
    if ctx.smells.smells:
        rules.append({
            "id": SMELL_RULE, "name": "AmbiguousRequirementWording",
            "shortDescription": {"text": "Ambiguous requirement wording"},
            "fullDescription": {"text": f"Vague, open-ended or undecided wording that invites an implementation to assume. {ctx.smells.source}."},
            "defaultConfiguration": {"level": "note"}, "properties": {"tags": ["requirements", "ambiguity"], "precision": "low"},
        })
        for smell in ctx.smells.smells:
            results.append({
                "ruleId": SMELL_RULE, "ruleIndex": len(rules) - 1, "level": "note",
                "message": {"text": f"Ambiguous wording '{smell.term}' ({smell.label}). {smell.explanation}"},
                "locations": [{"physicalLocation": {"artifactLocation": {"uri": quote(smell.path, safe="/._-~"), "uriBaseId": "%SRCROOT%"}, "region": {"startLine": smell.line, "endLine": smell.line, "startColumn": smell.column, "endColumn": smell.end_column}}}],
                "partialFingerprints": {"trustlensSmell/v1": hashlib.sha256(f"{smell.path}\n{smell.category}\n{smell.term.lower()}".encode()).hexdigest()},
                "properties": {"category": smell.category, "linkedFindings": smell.finding_ids},
            })
    run = {
        "tool": {"driver": {"name": "TrustLens", "version": TOOL_VERSION, "rules": rules}},
        "automationDetails": {"id": f"trustlens/{a.id}"},
        "originalUriBaseIds": {"%SRCROOT%": {"description": {"text": "Root of the analyzed repository snapshot."}}},
        "results": results,
        "properties": {"analysisMode": a.mode, "model": a.model, "repository": a.snapshot.repository, "createdAt": a.created_at},
    }
    if a.snapshot.source == "github":
        run["versionControlProvenance"] = [{"repositoryUri": "https://github.com/" + a.snapshot.repository.replace(" ", ""), "revisionId": a.snapshot.revision, "branch": a.snapshot.branch}]
    return {"$schema": SARIF_SCHEMA, "version": "2.1.0", "runs": [run]}


# --- W3C PROV-JSON ----------------------------------------------------------------

def _qn(kind: str, value: str) -> str:
    return f"tl:{kind}/{quote(value, safe='/._-~')}"


def _typed(value: str, datatype: str) -> dict:
    return {"$": value, "type": datatype}


def prov(ctx: ExportContext) -> dict:
    a = ctx.analysis
    doc: dict = {"prefix": {"tl": "urn:trustlens:", "prov": "http://www.w3.org/ns/prov#", "xsd": "http://www.w3.org/2001/XMLSchema#"}}
    for key in ("entity", "activity", "agent", "used", "wasGeneratedBy", "wasDerivedFrom", "wasAttributedTo", "wasAssociatedWith"):
        doc[key] = {}
    counter = iter(range(1, 1_000_000))

    def relation(kind: str, **attributes):
        doc[kind][f"_:{kind}{next(counter)}"] = {f"prov:{k}": v for k, v in attributes.items()}

    tool = "tl:agent/trustlens"
    doc["agent"][tool] = {"prov:type": _typed("prov:SoftwareAgent", "prov:QUALIFIED_NAME"), "prov:label": f"TrustLens {TOOL_VERSION}"}
    run = _qn("analysis", a.id)
    doc["activity"][run] = {"prov:type": _typed("tl:Analysis", "prov:QUALIFIED_NAME"), "prov:label": MODE_LABEL[a.mode], "prov:startTime": a.created_at, "tl:mode": a.mode, "tl:revision": a.snapshot.revision, "tl:branch": a.snapshot.branch}
    relation("wasAssociatedWith", activity=run, agent=tool)
    if a.model:
        model = _qn("agent/model", a.model)
        doc["agent"][model] = {"prov:type": _typed("prov:SoftwareAgent", "prov:QUALIFIED_NAME"), "prov:label": a.model}
        if a.llm_run:
            doc["agent"][model]["tl:requestSha256"] = a.llm_run.request_sha256
        relation("wasAssociatedWith", activity=run, agent=model)
    snapshot = _qn("snapshot", a.snapshot.revision)
    doc["entity"][snapshot] = {"prov:type": _typed("prov:Collection", "prov:QUALIFIED_NAME"), "prov:label": a.snapshot.repository, "tl:revision": a.snapshot.revision}
    for artifact in a.snapshot.artifacts:
        node = _qn("artifact", f"{a.snapshot.revision}/{artifact.path}")
        doc["entity"][node] = {"prov:type": _typed("tl:Artifact", "prov:QUALIFIED_NAME"), "prov:label": artifact.path, "tl:kind": artifact.kind, "tl:mediaType": artifact.media_type, "tl:sha256": artifact.source_sha256 or hashlib.sha256(artifact.content.encode()).hexdigest()}
        relation("wasDerivedFrom", generatedEntity=node, usedEntity=snapshot)
        relation("used", activity=run, entity=node)
    for finding in a.findings:
        node = _qn("finding", finding.id)
        doc["entity"][node] = {"prov:type": _typed("tl:AssumptionHypothesis", "prov:QUALIFIED_NAME"), "prov:label": finding.title, "tl:category": finding.category, "tl:severity": finding.severity, "tl:status": finding.status, "tl:confidence": finding.confidence}
        area = ctx.area(finding.id)
        state = ctx.state(finding.id)
        if area:
            doc["entity"][node]["tl:area"] = area
        if state:
            doc["entity"][node]["tl:dependencyState"] = state.state
        relation("wasGeneratedBy", entity=node, activity=run, time=a.created_at)
        relation("wasAttributedTo", entity=node, agent=tool)
        for n, evidence in enumerate(finding.evidence):
            quote_node = _qn("evidence", f"{finding.id}/{n}")
            doc["entity"][quote_node] = {"prov:type": _typed("tl:Evidence", "prov:QUALIFIED_NAME"), "prov:label": line_ref(evidence), "prov:value": evidence.quote, "tl:role": evidence.role, "tl:path": evidence.path, "tl:startLine": evidence.start_line, "tl:endLine": evidence.end_line}
            relation("wasDerivedFrom", generatedEntity=quote_node, usedEntity=_qn("artifact", f"{a.snapshot.revision}/{evidence.path}"), **{"type": _typed("prov:Quotation", "prov:QUALIFIED_NAME")})
            relation("wasDerivedFrom", generatedEntity=node, usedEntity=quote_node)
        for decision in finding.decisions:
            reviewer = _qn("agent/reviewer", decision.reviewer)
            doc["agent"].setdefault(reviewer, {"prov:type": _typed("prov:Person", "prov:QUALIFIED_NAME"), "prov:label": decision.reviewer})
            review = _qn("review", decision.id)
            record = _qn("decision", decision.id)
            doc["activity"][review] = {"prov:type": _typed("tl:HumanReview", "prov:QUALIFIED_NAME"), "prov:startTime": decision.created_at, "prov:endTime": decision.created_at}
            doc["entity"][record] = {"prov:type": _typed("tl:HumanDecision", "prov:QUALIFIED_NAME"), "prov:label": f"{decision.action}: {finding.title}", "tl:action": decision.action, "tl:note": decision.note}
            relation("used", activity=review, entity=node)
            relation("wasAssociatedWith", activity=review, agent=reviewer)
            relation("wasGeneratedBy", entity=record, activity=review, time=decision.created_at)
            relation("wasAttributedTo", entity=record, agent=reviewer)
            relation("wasDerivedFrom", generatedEntity=record, usedEntity=node)
    for link in ctx.chain.links:
        relation("wasDerivedFrom", generatedEntity=_qn("finding", link.downstream_id), usedEntity=_qn("finding", link.upstream_id), **{"type": _typed(f"tl:{link.relation}", "prov:QUALIFIED_NAME")})
    return {k: v for k, v in doc.items() if v}


def render(ctx: ExportContext, fmt: ExportFormat) -> tuple[str, str, str]:
    """Returns (body, media type, download filename)."""
    if fmt == "md":
        return markdown(ctx), "text/markdown; charset=utf-8", filename(ctx.analysis, fmt)
    if fmt == "sarif":
        return json.dumps(sarif(ctx), indent=2, ensure_ascii=False), "application/sarif+json", filename(ctx.analysis, fmt)
    return json.dumps(prov(ctx), indent=2, ensure_ascii=False), "application/json", filename(ctx.analysis, fmt)
