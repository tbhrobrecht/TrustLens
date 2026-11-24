"""Reusable automatic-analysis orchestration; no evaluation labels are accepted."""
from uuid import uuid4

from .analysis import AnalysisError, OpenAICompatibleEngine, validate_evidence
from .config import Settings
from .discovery import DISCOVERY_VERSION, discover_assumptions, discover_relationships, relationship_key, validate_promotion_proposals, validate_relationships
from .models import Analysis, DiscoveredRelationship, Finding, Snapshot
from .persistence_time import utc_now


async def automatic_analysis(snapshot: Snapshot, settings: Settings, method: str = "static", engine=None) -> Analysis:
    if method not in {"static", "hybrid", "llm_only"}:
        raise ValueError("Unknown automatic analysis method")
    relationships, warnings = discover_relationships(snapshot) if method != "llm_only" else ([], [])
    candidates = discover_assumptions(snapshot, relationships) if method == "static" else []
    model = None
    semantic_promotions = []
    llm_run = None
    semantic_relationships = []
    if method != "static":
        if not settings.llm_configured:
            raise AnalysisError("Semantic analysis requires LLM_BASE_URL, LLM_API_KEY and LLM_MODEL; select static analysis to work offline.", "not_configured")
        semantic_engine = engine or OpenAICompatibleEngine(settings)
        output = await semantic_engine.analyze_bundle(snapshot)
        llm_run = getattr(semantic_engine, "last_run", None)
        candidates = output.findings
        semantic_promotions = output.promotions
        semantic_relationships = output.relationships
        model = settings.llm_model
        # Static corroboration wins for identical anchors; inferred-only edges
        # remain separate proposals, never relabeled deterministic by citation checks.
        known = {relationship_key(r) for r in relationships}
        for proposal in output.relationships:
            inferred = DiscoveredRelationship(**proposal.model_dump(), origin="llm_inferred", rule="llm_semantic_relationship_v1")
            if relationship_key(inferred) not in known:
                relationships.append(inferred)
                known.add(relationship_key(inferred))
    validate_evidence(candidates, snapshot)
    validate_relationships(relationships, snapshot)
    validate_promotion_proposals(semantic_promotions, snapshot)
    snapshot = snapshot.model_copy(deep=True)
    snapshot.warnings.extend(warnings)
    if not any(artifact.kind == "requirements" for artifact in snapshot.artifacts):
        snapshot.warnings.append("No requirements artifact selected; requirement-backed assumption findings are unavailable for this snapshot. Add a human-authored requirements document to establish the review baseline. Absence of findings does not establish authorization.")
    snapshot.warnings.append("Automatic static analysis uses bounded lexical/syntax rules for explicit gaps and introduced qualifiers; no code was executed." if method == "static" else "Semantic relationships are LLM-inferred hypotheses; static checks verify source/syntax, not human intent.")
    return Analysis(id=str(uuid4()), created_at=utc_now(), mode="static" if method == "static" else "hybrid" if method == "hybrid" else "llm", model=model, snapshot=snapshot, findings=[Finding(**candidate.model_dump(), id=str(uuid4())) for candidate in candidates], relationships=relationships, discovery_version=DISCOVERY_VERSION, semantic_promotions=semantic_promotions, llm_run=llm_run, semantic_relationships=semantic_relationships)
