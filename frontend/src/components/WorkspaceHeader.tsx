import { Info, Plus, ShieldQuestion } from 'lucide-react'
import type { Analysis, RunSummary } from '../api'
import type { ReviewFilters } from '../lib/review'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { ExportMenu } from './ExportMenu'
import { assessmentStatus } from '../lib/assessment'

const modeLabels = { deterministic_demo: 'Deterministic demo', static: 'Automatic static', hybrid: 'Semantic + static', llm: 'LLM hypotheses', unconfigured: 'Ingestion only · analysis not run' }

export function WorkspaceHeader({ title, analysis, runs, busy, contextOpen, onContextOpen, onNew, onRun, onStatus, onHighImpact }: {
  title: string; analysis: Analysis | null; runs: RunSummary[]; busy: boolean; contextOpen: boolean;
  onContextOpen: (open: boolean) => void; onNew: () => void; onRun: (id: string) => void;
  onStatus: (status: ReviewFilters['status']) => void; onHighImpact: () => void;
}) {
  const findings = analysis?.findings ?? []
  const pending = findings.filter(f => f.status === 'pending').length
  const warnings = analysis?.snapshot.warnings.filter(w => !w.startsWith('Curated') && !w.startsWith('Repository ingested')) ?? []
  return <>
    <header className="topbar workspace-header">
      <div className="header-identity"><h1>{title}</h1>{analysis && <strong className="header-repository" title={analysis.snapshot.repository}>{analysis.snapshot.repository}</strong>}</div>
      {analysis && <>
        <div className="header-context"><Button variant="ghost" size="sm" className="context-button" onClick={() => onContextOpen(true)} aria-label="Review context and provenance" title="Review context and provenance"><Info size={14} /><span>{assessmentStatus(analysis) === 'missing_requirements' ? 'Needs requirements baseline' : modeLabels[analysis.mode]}</span></Button>{warnings.length > 0 && <Button variant="ghost" size="sm" className="warning-indicator" title={warnings[0]} aria-label={`Review ${warnings.length} scope warnings`} onClick={() => onContextOpen(true)}><ShieldQuestion size={15} />{warnings.length} warnings</Button>}<ExportMenu analysisId={analysis.id} /></div>
        <label className="run-selector"><span className="visually-hidden">Review history</span><select aria-label="Review history" title="Switch saved review" value={analysis.id} onChange={e => onRun(e.target.value)} disabled={busy}>{runs.map(r => <option key={r.id} value={r.id}>{new Date(r.created_at).toLocaleString()} · {r.repository} · {r.id.slice(0, 8)}</option>)}</select></label>
      </>}
      <Button className="new-review" onClick={onNew} disabled={busy}><Plus size={15} />New review</Button>
    </header>
    {analysis && <Dialog open={contextOpen} onOpenChange={onContextOpen} title="Review context and provenance" description="Candidate hypotheses and human authorization are separate from verified correctness.">
      <div className="review-context-content">
        <h2>{analysis.snapshot.repository}</h2>
        <p>{analysis.mode === 'deterministic_demo' ? 'Curated findings from the bundled fixture. No LLM was used.' : analysis.mode === 'unconfigured' ? 'Analysis has not run. Configure LLM_BASE_URL, LLM_API_KEY and LLM_MODEL on the backend, or start a new review with the offline static method.' : analysis.mode === 'static' ? 'Narrow, reproducible static hypotheses. No LLM or repository code execution.' : `Model: ${analysis.model ?? 'not reported'}. Exact source quotes are validated; interpretations remain unverified.`}</p>
        <dl className="provenance-metadata"><dt>Review</dt><dd className="mono">{analysis.id}</dd><dt>Created</dt><dd>{new Date(analysis.created_at).toLocaleString()}</dd><dt>Branch</dt><dd>{analysis.snapshot.branch}</dd><dt>Revision</dt><dd className="mono">{analysis.snapshot.revision}</dd><dt>Scope</dt><dd>{analysis.snapshot.scope || 'Selected repository files'} · {analysis.snapshot.artifacts.length} files</dd><dt>Access</dt><dd>Read-only snapshot; repository code is never executed.</dd>{analysis.llm_run && <><dt>Model execution</dt><dd>{analysis.llm_run.response_model ?? analysis.model} · {analysis.llm_run.elapsed_seconds}s · {analysis.llm_run.total_tokens ?? 'Unknown'} tokens</dd><dt>Request SHA-256</dt><dd className="mono">{analysis.llm_run.request_sha256}</dd></>}</dl>
        {assessmentStatus(analysis) === 'missing_requirements' && <p className="scope-warning">Requirement-backed assumption assessment was not run. The displayed zero is not evidence that the repository is correct. Old reviews retain their original source selections; create a new review to include previously omitted documents.</p>}
        {analysis.assessment && <p>Assumption assessment: {analysis.assessment.status.replaceAll('_', ' ')}. {analysis.assessment.message} {analysis.assessment.requirement_paths.length > 0 && `Selected baseline: ${analysis.assessment.requirement_paths.join(', ')}.`}</p>}
        <h3>Review summary</h3><div className="review-summary" aria-label="Review summary">
          <button onClick={() => { onStatus('all'); onContextOpen(false) }}><strong>{findings.length}</strong>Candidates</button>
          <button onClick={() => { onStatus('pending'); onContextOpen(false) }}><strong>{pending}</strong>Needs review</button>
          <button onClick={() => { onStatus('clarify'); onContextOpen(false) }}><strong>{findings.filter(f => f.status === 'clarify').length}</strong>Clarification</button>
          <button onClick={() => { onHighImpact(); onContextOpen(false) }}><strong>{findings.filter(f => f.severity === 'high').length}</strong>High impact</button>
          <span>{findings.length - pending} / {findings.length} human-reviewed</span>
        </div>
        {analysis.snapshot.warnings.length > 0 && <section aria-label="Snapshot notices"><h3>Snapshot notices</h3>{analysis.snapshot.warnings.map(w => <p className="scope-warning" key={w}>{w}</p>)}</section>}
      </div>
    </Dialog>}
  </>
}
