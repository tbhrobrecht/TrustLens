import type { ReactNode } from 'react'
import { BookMarked, Ellipsis, Info, Plus, TriangleAlert } from 'lucide-react'
import type { Analysis, RunSummary } from '../api'
import type { ReviewFilters } from '../lib/review'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { TrustLensLogo } from './TrustLensLogo'
import { ExportMenu } from './ExportMenu'
import { assessmentStatus } from '../lib/assessment'
import { absoluteTime, relativeTime } from '../lib/format'

const modeLabels = { deterministic_demo: 'Demo data', static: 'Static analysis', hybrid: 'LLM + static', llm: 'LLM analysis', unconfigured: 'Not analyzed' }
const runLabel = (r: RunSummary) => `${r.repository} · ${relativeTime(r.created_at)} · ${r.id.slice(0, 6)}`

export function WorkspaceHeader({ title, analysis, runs, busy, contextOpen, onContextOpen, onNew, onRun, onStatus, onHighImpact, tools }: {
  title: string; analysis: Analysis | null; runs: RunSummary[]; busy: boolean; contextOpen: boolean;
  /** Extra header controls (e.g. the theme toggle on small screens). */
  tools?: ReactNode;
  onContextOpen: (open: boolean) => void; onNew: () => void; onRun: (id: string) => void;
  onStatus: (status: ReviewFilters['status']) => void; onHighImpact: () => void;
}) {
  const findings = analysis?.findings ?? []
  const pending = findings.filter(f => f.status === 'pending').length
  const warnings = analysis?.snapshot.warnings.filter(w => !w.startsWith('Curated') && !w.startsWith('Repository ingested')) ?? []
  return <>
    <header className="topbar workspace-header">
      <div className="header-identity"><span className="header-brand"><TrustLensLogo />TrustLens</span><h1>{title}</h1>{analysis && <button className="header-repository" onClick={() => onContextOpen(true)} title={analysis.snapshot.repository} aria-label={`Review details for ${analysis.snapshot.repository}`}>
          <BookMarked size={16} /><span>{analysis.snapshot.repository.split('/').at(-1)?.trim()}</span>
        </button>}</div>
      {findings.length > 0 && <button className="header-progress" onClick={() => onContextOpen(true)} title="View review progress">
        <progress value={findings.length - pending} max={findings.length} aria-label="Review progress" />
        {findings.length - pending} of {findings.length} decided
      </button>}
      {analysis && <>
        <div className="header-context"><Button variant="ghost" size="sm" className="context-button" onClick={() => onContextOpen(true)} aria-label="Review context and provenance" title="Review details and provenance"><Info size={14} /><span>{assessmentStatus(analysis) === 'missing_requirements' ? 'Needs requirements baseline' : modeLabels[analysis.mode]}</span></Button>{warnings.length > 0 && <Button variant="ghost" size="sm" className="warning-indicator" title={warnings[0]} aria-label={`Review ${warnings.length} scope warnings`} onClick={() => onContextOpen(true)}><TriangleAlert size={14} />{warnings.length} {warnings.length === 1 ? 'notice' : 'notices'}</Button>}<ExportMenu analysisId={analysis.id} /></div>
        <label className="run-selector"><span className="visually-hidden">Review history</span><select aria-label="Review history" title="Switch saved review" value={analysis.id} onChange={e => onRun(e.target.value)} disabled={busy}>{runs.map(r => <option key={r.id} value={r.id} title={absoluteTime(r.created_at)}>{runLabel(r)}</option>)}</select></label>
        <Button variant="ghost" size="icon" className="review-options" aria-label="Review options" title="Review details and switching" onClick={() => onContextOpen(true)}><Ellipsis size={18} /></Button>
      </>}
      {tools}
      <Button className="new-review" onClick={onNew} disabled={busy} aria-label="New review" aria-keyshortcuts="N" title="New review (N)"><Plus size={15} /><span>New review</span></Button>
    </header>
    {analysis && <Dialog open={contextOpen} onOpenChange={onContextOpen} title="Review details" description="What was analyzed and how.">
      <div className="review-context-content">
        <label className="switch-review">Switch review<select value={analysis.id} onChange={e => onRun(e.target.value)} disabled={busy}>{runs.map(r => <option key={r.id} value={r.id}>{runLabel(r)}</option>)}</select></label>
        <div className="review-summary" aria-label="Review summary">
          <button onClick={() => { onStatus('all'); onContextOpen(false) }}><strong>{findings.length}</strong>Candidates</button>
          <button onClick={() => { onStatus('pending'); onContextOpen(false) }}><strong>{pending}</strong>Needs review</button>
          <button onClick={() => { onStatus('clarify'); onContextOpen(false) }}><strong>{findings.filter(f => f.status === 'clarify').length}</strong>Clarification</button>
          <button onClick={() => { onHighImpact(); onContextOpen(false) }}><strong>{findings.filter(f => f.severity === 'high').length}</strong>High impact</button>
        </div>
        <div className="review-progress"><div className="progress-track" role="progressbar" aria-label="Decided" aria-valuemin={0} aria-valuemax={findings.length} aria-valuenow={findings.length - pending}><span style={{ width: `${findings.length ? (findings.length - pending) / findings.length * 100 : 0}%` }} /></div><span>{findings.length - pending} of {findings.length} decided</span></div>
        <h2>{analysis.snapshot.repository}</h2>
        <p>{analysis.mode === 'deterministic_demo' ? 'Curated findings from the bundled fixture. No LLM was used.' : analysis.mode === 'unconfigured' ? 'Analysis has not run. Configure LLM_BASE_URL, LLM_API_KEY and LLM_MODEL on the backend, or start a new review with the offline static method.' : analysis.mode === 'static' ? 'Narrow, reproducible static hypotheses. No LLM or repository code execution.' : `Model: ${analysis.model ?? 'not reported'}. Exact source quotes are validated; interpretations remain unverified.`}</p>
        <dl className="provenance-metadata"><dt>Review</dt><dd className="mono">{analysis.id}</dd><dt>Created</dt><dd>{new Date(analysis.created_at).toLocaleString()}</dd><dt>Branch</dt><dd>{analysis.snapshot.branch}</dd><dt>Revision</dt><dd className="mono">{analysis.snapshot.revision}</dd><dt>Scope</dt><dd>{analysis.snapshot.scope || 'Selected repository files'} · {analysis.snapshot.artifacts.length} files</dd><dt>Access</dt><dd>Read-only snapshot; repository code is never executed.</dd>{analysis.llm_run && <><dt>Model execution</dt><dd>{analysis.llm_run.response_model ?? analysis.model} · {analysis.llm_run.elapsed_seconds}s · {analysis.llm_run.total_tokens ?? 'Unknown'} tokens</dd><dt>Request SHA-256</dt><dd className="mono">{analysis.llm_run.request_sha256}</dd></>}</dl>
        {assessmentStatus(analysis) === 'missing_requirements' && <p className="scope-warning">Requirement-backed assumption assessment was not run. The displayed zero is not evidence that the repository is correct. Old reviews retain their original source selections; create a new review to include previously omitted documents.</p>}
        {analysis.assessment && <p>Assumption assessment: {analysis.assessment.status.replaceAll('_', ' ')}. {analysis.assessment.message} {analysis.assessment.requirement_paths.length > 0 && `Selected baseline: ${analysis.assessment.requirement_paths.join(', ')}.`}</p>}
        {analysis.snapshot.warnings.length > 0 && <section aria-label="Snapshot notices"><h3>Snapshot notices</h3>{analysis.snapshot.warnings.map(w => <p className="scope-warning" key={w}>{w}</p>)}</section>}
      </div>
    </Dialog>}
  </>
}
