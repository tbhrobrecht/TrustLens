export type ReviewStatus = 'pending' | 'approved' | 'rejected' | 'clarify'
export interface Evidence { path: string; start_line: number; end_line: number; quote: string; role: 'human_requirement' | 'generated_decision' | 'supporting_context' }
export interface Decision { id: string; action: Exclude<ReviewStatus, 'pending'>; reviewer: string; note: string; created_at: string }
export interface Finding {
  id: string; title: string; category: 'policy' | 'behavior' | 'data' | 'security' | 'reliability'; severity: 'high' | 'medium' | 'low';
  rationale: string; alternatives: string[]; affected_artifacts: string[]; impact: string; confidence: number; evidence: Evidence[]; status: ReviewStatus; decisions: Decision[]
}
export interface Artifact { path: string; content: string; kind: 'requirements' | 'specification' | 'code' | 'test' | 'other'; size_bytes: number }
export interface Analysis {
  id: string; created_at: string; mode: 'deterministic_demo' | 'llm' | 'unconfigured'; model: string | null;
  snapshot: { repository: string; branch: string; revision: string; source: 'demo' | 'github'; scope: string; artifacts: Artifact[]; warnings: string[] };
  findings: Finding[]
}
export interface AnalysisRequest { source: 'demo' | 'github'; repository_url: string; branch: string; scope: string; max_files: number }
export interface RunSummary { id: string; created_at: string; repository: string }

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch('/api' + path, { ...init, headers: { 'Content-Type': 'application/json', ...init?.headers } })
  if (!response.ok) {
    const body = await response.json().catch(() => null)
    const detail = body?.detail
    throw new Error(typeof detail === 'string' ? detail : Array.isArray(detail) ? detail.map((d: { msg: string }) => d.msg).join('; ') : `Request failed (${response.status}). Check that the backend is running.`)
  }
  return response.json() as Promise<T>
}

export const api = {
  list: () => request<RunSummary[]>('/analyses'),
  get: (id: string) => request<Analysis>(`/analyses/${id}`),
  analyze: (data: AnalysisRequest) => request<Analysis>('/analyses', { method: 'POST', body: JSON.stringify(data) }),
  decide: (analysis: string, finding: string, data: Pick<Decision, 'action' | 'reviewer' | 'note'>) => request<Analysis>(`/analyses/${analysis}/findings/${finding}/decisions`, { method: 'POST', body: JSON.stringify(data) }),
}

