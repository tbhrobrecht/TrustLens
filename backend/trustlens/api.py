import asyncio
from contextlib import asynccontextmanager
from uuid import uuid4
from typing import Literal

import httpx
from fastapi import FastAPI, HTTPException, Path, Query, Response
from fastapi.responses import JSONResponse

from .analysis import AnalysisError, DemoEngine
from .config import Settings
from .hardening import install_request_protections
from .ingestion import IngestionError, UpstreamResponseError, ingest_demo, ingest_github, ingest_local
from .llm_status import configuration_status, probe_llm, verification_snapshot
from .models import Analysis, AnalysisRequest, DecisionRequest, Finding
from .persistence import RecordLimitError, Store, utc_now
from .graph_models import KnowledgeGraph, PropagationReport, TraversalResult
from .graph_algorithms import propagation_report, traverse
from .pipeline import automatic_analysis
from .benchmark_inputs import list_benchmarks, load_benchmark
from .areas import ID_MAX as AREA_ID_MAX, AreaMap, AreaRecord, AreaRequest
from .assumption_chain import AssumptionMap, DependencyRequest
from .controlled_experiments import VerificationRequest, VerificationAttachment
from .history import AnalysisHistory, CarryOverRequest
from .coverage import CoverageReport, coverage
from .agreement import AgreementReport, agreement
from .requirement_smells import SmellReport, detect as detect_smells
from .export import ExportContext, ExportFormat, render as render_export


def create_app(settings: Settings | None = None) -> FastAPI:
    config = settings or Settings()

    @asynccontextmanager
    async def lifespan(app: FastAPI):
        app.state.store = Store(config.database, max_records_per_analysis=config.max_records_per_analysis)
        app.state.analysis_lock = asyncio.Lock()
        app.state.llm_verification = None
        yield

    app = FastAPI(title="TrustLens", version="0.1.0", lifespan=lifespan)
    install_request_protections(app, config)

    @app.exception_handler(RecordLimitError)
    async def record_limit(_request, exc: RecordLimitError):
        return JSONResponse({"detail": str(exc)}, status_code=429)

    @app.get("/api/health")
    def health():
        return {"status": "ok", "llm_configured": config.llm_configured, "llm": configuration_status(config), "local_configured": bool(config.local_root), "max_files": config.max_files, "max_file_bytes": config.max_file_bytes, "max_total_bytes": config.max_total_bytes}

    @app.get("/api/llm/status")
    async def llm_status():
        result = await probe_llm(config)
        # Last successful inference is historical, separate from this fresh probe.
        result["last_verification"] = app.state.llm_verification
        return result

    def record_inference(analysis: Analysis):
        if analysis.llm_run:
            app.state.llm_verification = {"inference_verified": True, "verified_at": utc_now(), "model": analysis.model, "response_model": analysis.llm_run.response_model, "request_sha256": analysis.llm_run.request_sha256}
        return analysis

    @app.post("/api/llm/verify")
    async def verify_llm():
        # Synthetic input only; never acquire repository contents for readiness.
        if app.state.analysis_lock.locked():
            raise HTTPException(409, "An analysis is already running.")
        async with app.state.analysis_lock:
            result = await probe_llm(config)
            if not result["configured"] or result["reachable"] is False or result["model_available"] is False:
                return result
            try:
                async with asyncio.timeout(config.llm_timeout_seconds):
                    analysis = await automatic_analysis(verification_snapshot(), config, "hybrid")
                record_inference(analysis)
                result.update(reachable=True, model_available=True, inference_verified=True, verified_at=utc_now(), error_code=None, llm_run=analysis.llm_run.model_dump(mode="json"))
            except (AnalysisError, TimeoutError) as exc:
                result.update(inference_verified=False, error_code=exc.code if isinstance(exc, AnalysisError) else "timeout")
            return result

    @app.get("/api/analyses")
    def list_analyses():
        return app.state.store.list()

    @app.get("/api/benchmarks")
    def benchmarks():
        return list_benchmarks()

    @app.get("/api/analyses/{analysis_id}", response_model=Analysis)
    def get_analysis(analysis_id: str):
        result = app.state.store.get(analysis_id)
        if result is None:
            raise HTTPException(404, "Analysis not found")
        return result

    @app.post("/api/analyses", response_model=Analysis, status_code=201)
    async def analyze(request: AnalysisRequest):
        # Single-user semester milestone: reject overlapping work rather than queue unbounded jobs.
        if app.state.analysis_lock.locked():
            raise HTTPException(409, "An analysis is already running. Please wait for it to finish.")
        async with app.state.analysis_lock:
            phase = "repository acquisition"
            try:
                async with asyncio.timeout(config.ingestion_timeout_seconds):
                    # Synchronous ingesters read files and run PDF subprocesses: keep them
                    # off the event loop so the deadline fires and the API stays responsive.
                    ingest = {"demo": ingest_demo, "local": ingest_local, "benchmark": load_benchmark}.get(request.source)
                    snapshot = await asyncio.to_thread(ingest, request, config) if ingest else await ingest_github(request, config)
                phase = "analysis"
                async with asyncio.timeout(config.llm_timeout_seconds + 60):
                    method = request.analysis_method
                    if request.source == "benchmark" and method == "default":
                        method = "static"
                    if method != "default":
                        return await asyncio.to_thread(app.state.store.save, record_inference(await automatic_analysis(snapshot, config, method)))
                    mode = "unconfigured"
                    model = None
                    candidates = []
                    if request.source == "demo":
                        mode = "deterministic_demo"
                        candidates = await DemoEngine().analyze(snapshot)
                        snapshot.warnings.append("Curated deterministic demo hypotheses; no LLM analysis was performed.")
                    elif config.llm_configured:
                        return await asyncio.to_thread(app.state.store.save, record_inference(await automatic_analysis(snapshot, config, "hybrid")))
                    else:
                        snapshot.warnings.append("Repository ingested only. Configure LLM_BASE_URL, LLM_API_KEY and LLM_MODEL for semantic analysis. No findings were generated.")
                    if not any(a.kind == "requirements" for a in snapshot.artifacts):
                        snapshot.warnings.append("No requirements-named file is selected; requirement provenance may be unavailable.")
                    result = Analysis(id=str(uuid4()), created_at=utc_now(), mode=mode, model=model, snapshot=snapshot, findings=[Finding(**c.model_dump(), id=str(uuid4())) for c in candidates])
                    return await asyncio.to_thread(app.state.store.save, result)
            except UpstreamResponseError as exc:
                raise HTTPException(502, str(exc), headers={"X-TrustLens-Error": "ingestion_upstream"}) from exc
            except IngestionError as exc:
                raise HTTPException(422, str(exc)) from exc
            except AnalysisError as exc:
                raise HTTPException(504 if exc.code == "timeout" else 422 if exc.code == "not_configured" else 502, str(exc), headers={"X-TrustLens-Error": exc.code}) from exc
            except TimeoutError as exc:
                raise HTTPException(504, f"The {phase} exceeded the request deadline. No review was saved. For local inference, check model speed and prompt/context settings; repository size alone does not determine runtime.", headers={"X-TrustLens-Error": "analysis_deadline" if phase == "analysis" else "ingestion_timeout"}) from exc
            except httpx.TimeoutException as exc:
                raise HTTPException(504, "GitHub repository acquisition timed out. No review was saved; check connectivity to GitHub.", headers={"X-TrustLens-Error": "ingestion_timeout"}) from exc
            except httpx.HTTPError as exc:
                raise HTTPException(502, "GitHub repository acquisition could not connect. No review was saved; check connectivity to GitHub.", headers={"X-TrustLens-Error": "ingestion_connection"}) from exc

    def require_graph(analysis_id: str):
        graph = app.state.store.get_graph(analysis_id)
        if graph is None:
            raise HTTPException(404, "Analysis not found")
        return graph

    @app.get("/api/analyses/{analysis_id}/graph", response_model=KnowledgeGraph)
    def graph(analysis_id: str):
        return require_graph(analysis_id)

    @app.get("/api/analyses/{analysis_id}/graph/traverse", response_model=TraversalResult)
    def graph_traverse(analysis_id: str, start: str, direction: Literal["upstream", "downstream"] = "downstream", max_depth: int = Query(12, ge=1, le=20), max_nodes: int = Query(500, ge=1, le=500), include_proposed: bool = False):
        try:
            return traverse(require_graph(analysis_id), start, direction, max_depth, max_nodes, include_proposed)
        except KeyError as exc:
            raise HTTPException(404, "Graph node not found") from exc

    @app.get("/api/analyses/{analysis_id}/findings/{finding_id}/propagation", response_model=PropagationReport)
    def propagation(analysis_id: str, finding_id: str, include_proposed: bool = False):
        try:
            return propagation_report(require_graph(analysis_id), finding_id, include_proposed)
        except KeyError as exc:
            raise HTTPException(404, "Finding not found") from exc

    @app.post("/api/analyses/{analysis_id}/findings/{finding_id}/decisions", response_model=Analysis, status_code=201)
    def decide(analysis_id: str, finding_id: str, request: DecisionRequest):
        result = app.state.store.decide(analysis_id, finding_id, request)
        if result is None:
            raise HTTPException(404, "Analysis or finding not found")
        return result

    @app.get("/api/analyses/{analysis_id}/areas", response_model=AreaMap)
    def get_areas(analysis_id: str):
        result = app.state.store.areas(analysis_id)
        if result is None:
            raise HTTPException(404, "Analysis not found")
        return result

    @app.post("/api/analyses/{analysis_id}/findings/{finding_id}/area", response_model=AreaMap)
    def set_area(analysis_id: str, request: AreaRequest, finding_id: str = Path(max_length=AREA_ID_MAX)):
        result = app.state.store.assign_area(analysis_id, AreaRecord(**request.model_dump(), finding_id=finding_id))
        if result is None:
            raise HTTPException(404, "Analysis or finding not found")
        return result

    @app.get("/api/analyses/{analysis_id}/assumption-map", response_model=AssumptionMap)
    def get_assumption_map(analysis_id: str):
        result = app.state.store.assumption_map(analysis_id)
        if result is None:
            raise HTTPException(404, "Analysis not found")
        return result

    @app.post("/api/analyses/{analysis_id}/assumption-map/links", response_model=AssumptionMap)
    def edit_assumption_link(analysis_id: str, request: DependencyRequest):
        try:
            result = app.state.store.link(analysis_id, request)
        except LookupError as exc:
            raise HTTPException(404, str(exc)) from exc
        except ValueError as exc:
            raise HTTPException(422, str(exc)) from exc
        if result is None:
            raise HTTPException(404, "Analysis not found")
        return result

    @app.get("/api/analyses/{analysis_id}/findings/{finding_id}/verifications", response_model=list[VerificationAttachment])
    def observations(analysis_id: str, finding_id: str):
        analysis = app.state.store.get(analysis_id)
        if analysis is None or not any(f.id == finding_id for f in analysis.findings):
            raise HTTPException(404, "Analysis or finding not found")
        return app.state.store.verifications(analysis_id, finding_id)

    @app.post("/api/analyses/{analysis_id}/findings/{finding_id}/verifications", response_model=VerificationAttachment, status_code=201)
    def verify(analysis_id: str, finding_id: str, request: VerificationRequest):
        if not request.mapping_note.strip():
            raise HTTPException(422, "Explain the fixture correspondence")
        result = app.state.store.run_verification(analysis_id, finding_id, request)
        if result is None:
            raise HTTPException(404, "Analysis or finding not found")
        return result

    @app.get("/api/analyses/{analysis_id}/history", response_model=AnalysisHistory)
    def history(analysis_id: str):
        result = app.state.store.history(analysis_id)
        if result is None:
            raise HTTPException(404, "Analysis not found")
        return result

    @app.post("/api/analyses/{analysis_id}/findings/{finding_id}/carry-over", response_model=Analysis, status_code=201)
    def carry_over(analysis_id: str, finding_id: str, request: CarryOverRequest):
        if not request.reviewer.strip():
            raise HTTPException(422, "A reviewer name is required")
        try:
            result = app.state.store.carry_over(analysis_id, finding_id, request)
        except ValueError as exc:
            raise HTTPException(409, str(exc)) from exc
        if result is None:
            raise HTTPException(404, "Analysis or finding not found")
        return result
    @app.get("/api/analyses/{analysis_id}/coverage", response_model=CoverageReport)
    def get_coverage(analysis_id: str):
        graph = require_graph(analysis_id)
        return coverage(graph, app.state.store.get(analysis_id))

    @app.get("/api/analyses/{analysis_id}/agreement", response_model=AgreementReport)
    def get_agreement(analysis_id: str):
        result = app.state.store.get(analysis_id)
        if result is None:
            raise HTTPException(404, "Analysis not found")
        return agreement(result)
    @app.get("/api/analyses/{analysis_id}/requirement-smells", response_model=SmellReport)
    def requirement_smells(analysis_id: str):
        analysis = app.state.store.get(analysis_id)
        if analysis is None:
            raise HTTPException(404, "Analysis not found")
        return detect_smells(analysis)

    @app.get("/api/analyses/{analysis_id}/export")
    def export(analysis_id: str, format: ExportFormat = "md"):
        store = app.state.store
        analysis = store.get(analysis_id)
        if analysis is None:
            raise HTTPException(404, "Analysis not found")
        context = ExportContext(analysis=analysis, areas=store.areas(analysis_id), chain=store.assumption_map(analysis_id), smells=detect_smells(analysis))
        body, media_type, name = render_export(context, format)
        return Response(body, media_type=media_type, headers={"Content-Disposition": f'attachment; filename="{name}"', "Cache-Control": "no-store", "X-Content-Type-Options": "nosniff"})

    return app


app = create_app()

