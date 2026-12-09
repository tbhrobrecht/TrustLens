"""Reusable automatic-analysis orchestration; no evaluation labels are accepted."""
import asyncio
from uuid import uuid4

from .analysis import AnalysisError, OpenAICompatibleEngine, validate_evidence
from .config import Settings
from .discovery import DISCOVERY_VERSION, discover_assumptions, discover_relationships, relationship_key, validate_promotion_proposals, validate_relationships
from .models import Analysis, AssumptionAssessment, DiscoveredRelationship, Finding, Snapshot
from .persistence_time import utc_now
from .text_signals import values


async def automatic_analysis(snapshot: Snapshot, settings: Settings, method: str = "static", engine=None) -> Analysis:
    if method not in {"static", "hybrid", "llm_only"}:
        raise ValueError("Unknown automatic analysis method")
    # CPU-bound static discovery runs in a worker thread so request deadlines fire
    # and other API requests are served meanwhile.
    relationships, warnings = await asyncio.to_thread(discover_relationships, snapshot) if method != "llm_only" else ([], [])
    # Hybrid keeps the deterministic candidates too, so the LLM adds findings instead of replacing them.
    candidates = await asyncio.to_thread(discover_assumptions, snapshot, relationships) if method != "llm_only" else []
    model = None
    semantic_promotions = []
    llm_run = None
    semantic_relationships = []
    requirement_paths = [artifact.path for artifact in snapshot.artifacts if artifact.kind == "requirements"]
    if method != "static":
        if not settings.llm_configured:
            raise AnalysisError("Semantic analysis requires LLM_BASE_URL, LLM_API_KEY and LLM_MODEL; select static analysis to work offline.", "not_configured")
        model = settings.llm_model
        if requirement_paths:
            semantic_engine = engine or OpenAICompatibleEngine(settings)
            output = await semantic_engine.analyze_bundle(snapshot)
            llm_run = getattr(semantic_engine, "last_run", None)
            semantic = output.findings
            # Static candidates whose decision lines the LLM already cited are dropped as duplicates.
            decisions = [e for c in semantic for e in c.evidence if e.role == "generated_decision"]
            cited = {(e.path, line) for e in decisions for line in range(e.start_line, e.end_line + 1)}
            committed = {(e.path, v) for e in decisions for v in values(e.quote)}

            def duplicate(candidate) -> bool:
                # Same decision line, or the same number committed to in the same file.
                return any((e.path, line) in cited or any((e.path, v) in committed for v in values(e.quote)) for e in candidate.evidence if e.role == "generated_decision" for line in range(e.start_line, e.end_line + 1))
            candidates = semantic + [c for c in candidates if not duplicate(c)]
            semantic_promotions = output.promotions
            semantic_relationships = output.relationships
        # Static corroboration wins for identical anchors; inferred-only edges
        # remain separate proposals, never relabeled deterministic by citation checks.
        known = {relationship_key(r) for r in relationships}
        for proposal in semantic_relationships:
            inferred = DiscoveredRelationship(**proposal.model_dump(), origin="llm_inferred", rule="llm_semantic_relationship_v1")
            if relationship_key(inferred) not in known:
                relationships.append(inferred)
                known.add(relationship_key(inferred))
    def validate():
        validate_evidence(candidates, snapshot)
        validate_relationships(relationships, snapshot)
        validate_promotion_proposals(semantic_promotions, snapshot)
    await asyncio.to_thread(validate)
    snapshot = snapshot.model_copy(deep=True)
    snapshot.warnings.extend(warnings)
    if method != "static" and settings.llm_request_format == "compact" and llm_run:
        snapshot.warnings.append(f"Compact semantic review, at most {settings.llm_max_findings} candidate hypotheses. Evidence quotes were copied from model-selected snapshot line IDs, not generated or repaired. Static discovery supplies graph links; completeness is not established.")
    if not requirement_paths:
        snapshot.warnings.append("Assumption assessment not run: no recognized requirements baseline was included. Zero candidates is not a clean review. Include the project instructions or requirements; static source structure remains available.")
    assessment = AssumptionAssessment(status="completed" if requirement_paths else "missing_requirements", message="Comparison completed against the selected requirements baseline; no completeness or authorization guarantee." if requirement_paths else "No recognized requirements baseline was included. Requirement-backed assumption assessment was not run.", requirement_paths=requirement_paths, llm_inference_performed=llm_run is not None)
    snapshot.warnings.append("Automatic static analysis uses bounded lexical/syntax rules for explicit gaps and introduced qualifiers; no code was executed." if method == "static" else "Semantic relationships are LLM-inferred hypotheses; static checks verify source/syntax, not human intent.")
    return Analysis(id=str(uuid4()), created_at=utc_now(), mode="static" if method == "static" else "hybrid" if method == "hybrid" else "llm", model=model, snapshot=snapshot, findings=[Finding(**candidate.model_dump(), id=str(uuid4())) for candidate in candidates], assessment=assessment, relationships=relationships, discovery_version=DISCOVERY_VERSION, semantic_promotions=semantic_promotions, llm_run=llm_run, semantic_relationships=semantic_relationships)
