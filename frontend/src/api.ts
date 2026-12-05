export type ReviewStatus = 'pending' | 'approved' | 'rejected' | 'clarify'
export interface Evidence { path: string; start_line: number; end_line: number; quote: string; role: 'human_requirement' | 'generated_decision' | 'supporting_context' }
export interface Decision { id: string; action: Exclude<ReviewStatus, 'pending'>; reviewer: string; note: string; created_at: string }
export interface Finding {
  id: string; title: string; category: 'policy' | 'behavior' | 'data' | 'security' | 'reliability'; severity: 'high' | 'medium' | 'low';
  rationale: string; alternatives: string[]; affected_artifacts: string[]; impact: string; confidence: number; evidence: Evidence[]; status: ReviewStatus; decisions: Decision[]
}
export interface Artifact { path: string; content: string; kind: 'requirements' | 'specification' | 'code' | 'test' | 'other'; size_bytes: number; media_type?: string; source_sha256?: string | null; source_size_bytes?: number | null; extraction_method?: string | null; page_count?: number | null; pages?: { page: number; start_line: number; end_line: number }[] }
export interface LLMRun { request_sha256: string; response_sha256?: string | null; provider_sha256?: string | null; response_model: string | null; finish_reason: string | null; elapsed_seconds: number; prompt_tokens: number | null; completion_tokens: number | null; total_tokens: number | null }
export interface LLMStatus { configured: boolean; model: string | null; output_scope?: 'full' | 'findings'; endpoint_scope: 'loopback' | 'explicit_remote' | 'unset'; reachable: boolean | null; model_available: boolean | null; inference_verified: boolean | null; verified_at: string | null; error_code: string | null; last_verification?: { inference_verified: boolean; verified_at: string; model: string } | null }
export interface Analysis {
  id: string; created_at: string; mode: 'deterministic_demo' | 'llm' | 'unconfigured' | 'static' | 'hybrid'; model: string | null;
  snapshot: { repository: string; branch: string; revision: string; source: 'demo' | 'github' | 'benchmark' | 'local'; scope: string; artifacts: Artifact[]; warnings: string[] };
  findings: Finding[]; llm_run?: LLMRun | null
  assessment?: { status: 'completed' | 'missing_requirements' | 'not_run'; message: string; requirement_paths: string[]; llm_inference_performed: boolean } | null
}
export interface AnalysisRequest { source: 'demo' | 'github' | 'benchmark' | 'local'; repository_url: string; branch: string; scope: string; max_files: number; benchmark_id?: string; analysis_method?: 'default' | 'static' | 'hybrid'; requirement_paths?: string[] }
export interface BenchmarkSummary { id: string; domain: string }
export interface RunSummary { id: string; created_at: string; repository: string }

export type NodeKind = 'Requirement' | 'Assumption' | 'SpecificationElement' | 'CodeArtifact' | 'TestArtifact' | 'DocumentationArtifact' | 'Evidence' | 'HumanDecision' | 'VerificationResult'
export interface SourceRef { path: string; revision: string; start_line: number; end_line: number }
export interface GraphNode { id: string; kind: NodeKind; label: string; source: SourceRef | null; finding_id: string | null; review_status: ReviewStatus | null; attributes: Record<string, unknown> }
export interface GraphEdge { id: string; kind: 'DERIVED_FROM' | 'INTRODUCES_ASSUMPTION' | 'IMPLEMENTS' | 'TESTS' | 'SUPPORTS' | 'CONTRADICTS' | 'DEPENDS_ON' | 'PROPAGATES_TO' | 'REFERENCES' | 'AUTHORIZED_BY'; source: string; target: string; provenance: 'observed' | 'deterministic' | 'curated' | 'llm_proposed' | 'human_confirmed'; verification: 'observed' | 'hypothesis' | 'human_confirmed'; confidence: number | null; rule: string; explanation: string; evidence_ids: string[]; value_expectation?: boolean | null }
export interface KnowledgeGraph { analysis_id: string; revision: string; schema_version: number; nodes: GraphNode[]; edges: GraphEdge[]; warnings: string[] }
export interface GraphPath { node_ids: string[]; edge_ids: string[]; depth: number; uncertain: boolean }
export interface TraversalResult { start: string; direction: 'upstream' | 'downstream'; paths: GraphPath[]; truncated: boolean }
export interface Promotion { rule: string; finding_id: string; explanation: string; path: GraphPath; evidence_ids: string[] }
export interface PropagationReport { finding_id: string; assumption_node_id: string; authorization: ReviewStatus; paths: GraphPath[]; affected_artifacts: string[]; max_depth: number; truncated: boolean; promotions: Promotion[]; impact_kind: 'graph_derived_potential'; clarification_question: string }

export type ChainState = 'open' | 'blocked' | 'covered' | 'invalidated' | 'approved' | 'rejected' | 'clarify'
export type ChainRelation = 'follows_from' | 'builds_on'
export interface AssumptionLink { id: string; upstream_id: string; downstream_id: string; relation: ChainRelation; origin: 'curated' | 'inferred' | 'human'; explanation: string; reviewer: string | null }
export interface AssumptionState { finding_id: string; state: ChainState; still_assumption: boolean; reason: string; because_of: string[] }
export interface StateChange { finding_id: string; before: ChainState; after: ChainState }
export interface AssumptionMap { links: AssumptionLink[]; states: AssumptionState[]; impact: Record<string, Partial<Record<'approved' | 'rejected', StateChange[]>>> }
export interface LinkRequest { upstream_id: string; downstream_id: string; relation?: ChainRelation; action?: 'add' | 'remove'; reviewer: string; note?: string }

export interface AreaSummary { id: string; label: string; count: number; open: number }
export interface AreaAssignment { finding_id: string; area: string; label: string; origin: 'inferred' | 'human'; reason: string }
export interface AreaMap { areas: AreaSummary[]; assignments: AreaAssignment[] }

export type HistoryStatus = 'new' | 'carried' | 'suspect'
export interface PriorDecision { analysis_id: string; analysis_created_at: string; revision: string; branch: string; finding_id: string; decision_id: string; action: Decision['action']; reviewer: string; note: string; created_at: string }
export interface EvidenceChange { kind: 'moved' | 'quote_changed' | 'added' | 'removed'; role: Evidence['role']; path: string; before: string | null; after: string | null }
export interface FindingHistory { finding_id: string; status: HistoryStatus; fingerprint: string; evidence_hash: string; prior: PriorDecision | null; changes: EvidenceChange[] }
export interface AnalysisHistory { analysis_id: string; repository: string; compared_analyses: number; findings: FindingHistory[] }
export type CoverageVerdict = 'covered' | 'partial' | 'not_covered'
export type CoverageLane = 'specification' | 'code' | 'tests'
export interface CoverageLink { node_id: string; kind: 'SpecificationElement' | 'CodeArtifact' | 'TestArtifact'; label: string; path: string | null; start_line: number | null; end_line: number | null; provenance: GraphEdge['provenance'] }
export interface CoverageFinding { finding_id: string; number: number; title: string; status: ReviewStatus }
export interface CoverageRow { requirement_id: string; granularity: 'clause' | 'file'; quote: string; path: string | null; start_line: number | null; end_line: number | null; authorship: string | null; specification: CoverageLink[]; code: CoverageLink[]; tests: CoverageLink[]; findings: CoverageFinding[]; verdict: CoverageVerdict; needs_review: boolean; missing: CoverageLane[] }
export interface OrphanDecision { node_id: string; label: string; path: string | null; start_line: number | null; end_line: number | null; findings: CoverageFinding[]; reason: string }
export interface CoverageReport { analysis_id: string; revision: string; rule: string; orphan_rule: string; rows: CoverageRow[]; orphans: OrphanDecision[]; summary: { requirements: number; covered: number; partial: number; not_covered: number; needs_review: number; orphans: number } }

export interface Rating { reviewer: string; action: ReviewStatus; created_at: string; note: string }
export interface Disagreement { finding_id: string; number: number; title: string; status: ReviewStatus; ratings: Rating[] }
export interface AgreementReport { analysis_id: string; metric: string; label: string; categories: string[]; alpha: number | null; percent_agreement: number | null; reviewers: string[]; rated_findings: number; multi_reviewer_findings: number; pairable_values: number; disagreements: Disagreement[]; note: string }
/** A lexicon hit in requirement text. Columns are 1-based code-point offsets; end_column is exclusive. */
export interface RequirementSmell { id: string; path: string; line: number; column: number; end_column: number; term: string; category: string; label: string; explanation: string; page?: number | null; finding_ids: string[] }
export interface SmellReport { source: string; scanned_paths: string[]; smells: RequirementSmell[]; truncated: boolean }
export type ExportFormat = 'md' | 'sarif' | 'prov'

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api' + path, { ...init, headers: { 'Content-Type': 'application/json', 'X-TrustLens': '1', ...init?.headers } })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const detail = body?.detail
    throw new Error(typeof detail === 'string' ? detail : Array.isArray(detail) ? detail.map((d: { msg: string }) => d.msg).join('; ') : `Request failed (${response.status}). Check that the backend is running.`)
  }
  return response.json() as Promise<T>
}

export const api = {
  llmStatus: () => request<LLMStatus>('/llm/status'),
  verifyLLM: () => request<LLMStatus>('/llm/verify', { method: 'POST' }),
  benchmarks: () => request<BenchmarkSummary[]>('/benchmarks'),
  list: () => request<RunSummary[]>('/analyses'),
  get: (id: string) => request<Analysis>(`/analyses/${id}`),
  analyze: (data: AnalysisRequest) => request<Analysis>('/analyses', { method: 'POST', body: JSON.stringify(data) }),
  decide: (analysis: string, finding: string, data: Pick<Decision, 'action' | 'reviewer' | 'note'>) => request<Analysis>(`/analyses/${analysis}/findings/${finding}/decisions`, { method: 'POST', body: JSON.stringify(data) }),
  areas: (analysis: string) => request<AreaMap>(`/analyses/${analysis}/areas`),
  setArea: (analysis: string, finding: string, data: { label: string; reviewer: string }) => request<AreaMap>(`/analyses/${analysis}/findings/${finding}/area`, { method: 'POST', body: JSON.stringify(data) }),
  assumptionMap: (analysis: string) => request<AssumptionMap>(`/analyses/${analysis}/assumption-map`),
  link: (analysis: string, data: LinkRequest) => request<AssumptionMap>(`/analyses/${analysis}/assumption-map/links`, { method: 'POST', body: JSON.stringify(data) }),
  history: (analysis: string) => request<AnalysisHistory>(`/analyses/${analysis}/history`),
  carryOver: (analysis: string, finding: string, data: { reviewer: string; note?: string }) => request<Analysis>(`/analyses/${analysis}/findings/${finding}/carry-over`, { method: 'POST', body: JSON.stringify(data) }),
  graph: (analysis: string) => request<KnowledgeGraph>(`/analyses/${analysis}/graph`),
  propagation: (analysis: string, finding: string, includeProposed = false) => request<PropagationReport>(`/analyses/${analysis}/findings/${finding}/propagation?include_proposed=${includeProposed}`),
  requirementSmells: (analysis: string) => request<SmellReport>(`/analyses/${analysis}/requirement-smells`),
  traverse: (analysis: string, node: string, direction: 'upstream' | 'downstream', includeProposed = false) => request<TraversalResult>(`/analyses/${analysis}/graph/traverse?start=${encodeURIComponent(node)}&direction=${direction}&include_proposed=${includeProposed}`),
  coverage: (analysis: string) => request<CoverageReport>(`/analyses/${analysis}/coverage`),
  agreement: (analysis: string) => request<AgreementReport>(`/analyses/${analysis}/agreement`),
}

/** Same-origin download link; the backend sets Content-Disposition. */
export const exportUrl = (analysis: string, format: ExportFormat) => `/api/analyses/${encodeURIComponent(analysis)}/export?format=${format}`
