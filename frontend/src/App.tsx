import { useEffect, useMemo, useState } from 'react'
import { Activity, ArrowDown, ArrowLeft, ArrowRight, ArrowUpRight, BookOpen, Box, Braces, Check, ChevronDown, ChevronRight, Circle, CircleCheck, Clock3, Code2, FileCode2, FlaskConical, GitBranch, GitCommitHorizontal, Github, Layers3, ListFilter, LoaderCircle, LockKeyhole, Network, Plus, Search, ShieldCheck, ShieldQuestion, Sparkles, X } from 'lucide-react'
import { api, type Analysis, type AnalysisRequest, type Decision, type Finding, type ReviewStatus, type RunSummary } from './api'
import { Button } from './components/ui/button'
import { RepositoryDialog } from './components/RepositoryDialog'
import { ReviewDialog } from './components/ReviewDialog'
import { FindingDetail, statusLabel } from './components/FindingDetail'
import { RepositoryBrowser } from './components/RepositoryBrowser'
import { TraceabilityView } from './components/TraceabilityView'

type View = 'pool' | 'repository' | 'activity' | 'graph'

export default function App() {
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [runs, setRuns] = useState<RunSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [repoOpen, setRepoOpen] = useState(false)
  const [view, setView] = useState<View>('pool')
  const [selectedId, setSelectedId] = useState('')
  const [filter, setFilter] = useState<ReviewStatus | 'all'>('all')
  const [search, setSearch] = useState('')
  const [sourcePath, setSourcePath] = useState('')
  const [sourceLine, setSourceLine] = useState(1)
  const [reviewAction, setReviewAction] = useState<Decision['action'] | null>(null)

  useEffect(() => {
    let active = true
    async function load() {
      try {
        const history = await api.list()
        const latest = history[0] ? await api.get(history[0].id) : null
        if (active) { setRuns(history); setAnalysis(latest); setSelectedId(latest?.findings[0]?.id ?? '') }
      } catch (e) { if (active) setError(message(e)) }
      finally { if (active) setLoading(false) }
    }
    void load()
    return () => { active = false }
  }, [])

  function activate(result: Analysis) {
    setAnalysis(result); setSelectedId(result.findings[0]?.id ?? ''); setFilter('all'); setSearch(''); setView('pool'); setSourcePath('')
  }
  async function run(request: AnalysisRequest) {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api.analyze(request)
      activate(result); setRepoOpen(false)
      setRuns(previous => [{ id: result.id, created_at: result.created_at, repository: result.snapshot.repository }, ...previous].slice(0, 50))
      setNotice(result.mode === 'unconfigured' ? 'Snapshot saved. LLM configuration is needed to analyze this repository.' : 'Review ready. Every finding is a hypothesis awaiting human review.')
    } catch (e) { setRepoOpen(false); setError(message(e)) }
    finally { setBusy(false) }
  }
  async function loadRun(id: string) {
    if (!id || busy || saving) return
    setBusy(true); setError('')
    try { activate(await api.get(id)) } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }
  async function saveDecision(data: Pick<Decision, 'action' | 'reviewer' | 'note'>) {
    if (!analysis || !selected) return
    setSaving(true); setError('')
    try {
      setAnalysis(await api.decide(analysis.id, selected.id, data))
      setReviewAction(null); setNotice('Human decision recorded. The original analysis is preserved.')
    } catch (e) { setReviewAction(null); setError(message(e)) } finally { setSaving(false) }
  }
  function openSource(path: string, line: number) { setSourcePath(path); setSourceLine(line); setView('repository') }
  const findings = analysis?.findings ?? []
  const visible = useMemo(() => (analysis?.findings ?? []).filter(f => (filter === 'all' || f.status === filter) && `${f.title} ${f.category} ${f.affected_artifacts.join(' ')}`.toLowerCase().includes(search.toLowerCase())), [analysis, filter, search])
  const selected = findings.find(f => f.id === selectedId)
  const pending = findings.filter(f => f.status === 'pending').length
  const reviewed = findings.length - pending
  const highImpact = findings.filter(f => f.severity === 'high').length
  const activity = findings.flatMap(f => f.decisions.map(d => ({ ...d, finding: f }))).sort((a, b) => b.created_at.localeCompare(a.created_at))

  return <div className="app-shell">
    <aside className="sidebar">
      <a className="brand" href="#" onClick={e => { e.preventDefault(); setView('pool') }} aria-label="TrustLens home"><span className="brand-mark"><ScanLogo /></span>TrustLens<span className="brand-beta">BETA</span></a>
      <div className="workspace-switch"><span className="workspace-avatar">TL</span><div><strong>Research workspace</strong><small>TUM × Siemens</small></div><ChevronDown size={14} /></div>
      <div className="nav-label">WORKSPACE</div>
      <nav aria-label="Main navigation">
        <button className={view === 'pool' ? 'nav-item active' : 'nav-item'} onClick={() => setView('pool')}><Layers3 size={17} />Assumption pool{analysis && <span className="nav-count">{findings.length}</span>}</button>
        <button className={view === 'repository' ? 'nav-item active' : 'nav-item'} onClick={() => setView('repository')}><Code2 size={17} />Repository</button>
        <button className={view === 'activity' ? 'nav-item active' : 'nav-item'} onClick={() => setView('activity')}><Activity size={17} />Decision activity{activity.length > 0 && <span className="activity-dot" />}</button>
        <button className={view === 'graph' ? 'nav-item active' : 'nav-item'} onClick={() => setView('graph')}><Network size={17} />Traceability graph</button>
      </nav>
      <div className="nav-label roadmap-label">ON THE ROADMAP</div>
      <div className="roadmap-item"><Braces size={17} />VS Code extension<span>SOON</span></div>
      <div className="sidebar-bottom"><div className="research-card"><span className="research-icon"><ShieldQuestion size={18} /></span><strong>Make the implicit explicit.</strong><p>Surface hidden decisions.<br />Keep human intent in the loop.</p><span className="small">Generative AI research project <ArrowUpRight size={12} /></span></div><div className="sidebar-profile"><span className="profile-avatar">R</span><div><strong>Local researcher</strong><small>Single-user workspace</small></div><LockKeyhole size={14} /></div></div>
    </aside>

    <div className="main-shell"><header className="topbar"><div className="breadcrumbs"><Box size={15} /><span>Workspace</span><ChevronRight size={13} /><strong>{view === 'pool' ? 'Assumption pool' : view === 'repository' ? 'Repository' : view === 'graph' ? 'Traceability graph' : 'Decision activity'}</strong></div><span className="topbar-note"><span className="green-dot" />Read-only repository access</span><span className="topbar-avatar">TL</span></header>
      <main>
        <div className="page-heading"><div><div className="eyebrow">HUMAN INTENT, TRACEABLE.</div><h1>{view === 'pool' ? 'Assumption pool' : view === 'repository' ? 'Repository explorer' : view === 'graph' ? 'Traceability graph' : 'Decision activity'}<span className="version-tag">MILESTONE 03</span></h1><p>{view === 'pool' ? 'Review the decisions your AI made along the way.' : view === 'repository' ? 'Follow every hypothesis back to the source.' : view === 'graph' ? 'Trace how unapproved choices become downstream expectations.' : 'An independent record of the decisions humans made.'}</p></div><Button onClick={() => setRepoOpen(true)} disabled={busy || saving}><Plus size={16} />New review</Button></div>

        {error && <div className="alert alert-error" role="alert"><CircleHelpIcon /><span>{error}</span><Button variant="ghost" size="icon" aria-label="Dismiss error" onClick={() => setError('')}><X size={15} /></Button></div>}
        {notice && <div className="alert alert-success" role="status"><CircleCheck size={17} /><span>{notice}</span><Button variant="ghost" size="icon" aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={15} /></Button></div>}

        {loading ? <div className="loading-state"><LoaderCircle className="spin" size={25} /><p>Loading your review workspace…</p></div> : <>
          <div className="repository-bar"><div className="repo-identity"><span className="repo-icon">{analysis?.snapshot.source === 'github' ? <Github size={21} /> : <Box size={21} />}</span><div><strong>{analysis?.snapshot.repository ?? 'No repository selected'}</strong><div className="repo-meta">{analysis ? <><GitBranch size={12} /><span>{analysis.snapshot.branch}</span><span className="meta-divider">/</span><GitCommitHorizontal size={13} /><span className="mono">{analysis.snapshot.revision.slice(0, 7)}</span><span className="meta-divider">/</span><span>{analysis.snapshot.artifacts.length} files in scope</span></> : <span>Connect a public repository or explore the local demo</span>}</div></div></div><div className="repo-controls">{analysis && <span className={`mode-badge ${analysis.mode}`}><span />{analysis.mode === 'deterministic_demo' ? 'Deterministic demo' : analysis.mode === 'static' ? 'Automatic static' : analysis.mode === 'hybrid' ? 'Semantic + static' : analysis.mode === 'llm' ? 'LLM hypotheses' : 'Ingestion only'}</span>}<Button variant="outline" size="sm" onClick={() => setRepoOpen(true)} disabled={busy || saving}>{analysis ? 'Change repository' : 'Select repository'}<ChevronDown size={13} /></Button></div></div>

          {analysis ? <>
            <div className="stats-grid"><Stat label="Candidate assumptions" value={findings.length} icon={<Layers3 size={17} />} detail={analysis.mode === 'unconfigured' ? 'Analysis has not run' : 'Hypotheses, not verified facts'} /><Stat label="Awaiting a decision" value={pending} icon={<Clock3 size={17} />} detail="Human review required" tone="amber" /><Stat label="High potential impact" value={highImpact} icon={<ShieldQuestion size={17} />} detail="Prioritize these for review" tone="red" /><Stat label="Human-reviewed" value={reviewed} icon={<ShieldCheck size={17} />} detail={`${findings.length ? Math.round(reviewed / findings.length * 100) : 0}% of candidate assumptions`} tone="green" /></div>
            <div className="snapshot-notice"><ShieldQuestion size={16} /><div><strong>{analysis.mode === 'deterministic_demo' ? 'Demo analysis · a safe place to explore the review workflow' : analysis.mode === 'unconfigured' ? 'Snapshot available · configure an LLM to generate hypotheses' : analysis.mode === 'static' ? 'Automatic static analysis - narrow, reproducible hypotheses' : 'AI-assisted analysis · every finding requires human judgment'}</strong><span>{analysis.mode === 'deterministic_demo' ? 'Curated findings from the included fixture. No LLM was used.' : analysis.mode === 'unconfigured' ? 'Set LLM_BASE_URL, LLM_API_KEY and LLM_MODEL on the backend, then start a new review.' : analysis.mode === 'static' ? 'Explicit ambiguity and matching Python expressions. No LLM or repository code execution.' : `Model: ${analysis.model}. Cited text is validated; interpretations remain unverified.`}</span></div><span className="small muted">{new Date(analysis.created_at).toLocaleString(undefined, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })}</span></div>
            {analysis.snapshot.warnings.filter(w => !w.startsWith('Curated') && !w.startsWith('Repository ingested')).map(w => <div className="scope-warning" key={w}><CircleHelpIcon />{w}</div>)}
            <div className="workspace-panel"><div className="panel-tabs"><div role="tablist" aria-label="Review views"><button role="tab" aria-selected={view === 'pool'} onClick={() => setView('pool')} className={view === 'pool' ? 'selected' : ''}><Layers3 size={15} />Assumptions<span>{findings.length}</span></button><button role="tab" aria-selected={view === 'repository'} onClick={() => setView('repository')} className={view === 'repository' ? 'selected' : ''}><FileCode2 size={15} />Source files<span>{analysis.snapshot.artifacts.length}</span></button><button role="tab" aria-selected={view === 'activity'} onClick={() => setView('activity')} className={view === 'activity' ? 'selected' : ''}><Activity size={15} />Activity</button><button role="tab" aria-selected={view === 'graph'} onClick={() => setView('graph')} className={view === 'graph' ? 'selected' : ''}><Network size={15} />Traceability</button></div><div className="run-selector"><Clock3 size={13} /><select aria-label="Review history" value={analysis.id} onChange={e => void loadRun(e.target.value)} disabled={busy || saving}>{runs.map((r, i) => <option key={r.id} value={r.id}>{i === 0 ? 'Latest review' : 'Previous review'} · {r.repository} · {new Date(r.created_at).toLocaleString()}</option>)}</select></div></div>
              {view === 'pool' ? <><div className="pool-toolbar"><div className="filter-group"><ListFilter size={14} /><select aria-label="Filter by review status" value={filter} onChange={e => setFilter(e.target.value as typeof filter)}><option value="all">All statuses</option><option value="pending">Needs review</option><option value="approved">Approved</option><option value="rejected">Rejected</option><option value="clarify">Clarification needed</option></select><span className="vertical-rule" /><span>{visible.length} {visible.length === 1 ? 'assumption' : 'assumptions'}</span></div><label className="search-field"><Search size={15} /><input aria-label="Search assumptions" placeholder="Search assumptions…" value={search} onChange={e => setSearch(e.target.value)} /></label></div><div className={`pool-layout ${selected ? 'has-detail' : ''}`}><div className="finding-list"><div className="list-column-label"><span>ASSUMPTION</span><span>IMPACT <ArrowDown size={11} /></span></div>{visible.length ? visible.map(f => <FindingRow key={f.id} finding={f} index={findings.indexOf(f) + 1} selected={selectedId === f.id} onClick={() => setSelectedId(f.id)} />) : <div className="empty-list"><Search size={25} /><strong>{findings.length ? 'No matching assumptions' : analysis.mode === 'unconfigured' ? 'Analysis is not configured' : 'No candidates in this scope'}</strong><p>{findings.length ? 'Try another search or status filter.' : 'This is not evidence that the repository is free of hidden assumptions.'}</p></div>}<div className="list-footer"><LockKeyhole size={12} />Human decisions are saved independently.</div></div><div className="detail-panel">{selected ? <><button className="mobile-back" onClick={() => setSelectedId('')}><ArrowLeft size={14} />Back to assumptions</button><FindingDetail finding={selected} number={findings.indexOf(selected) + 1} onSource={openSource} onReview={setReviewAction} onTrace={() => setView('graph')} /></> : <div className="detail-placeholder"><ShieldQuestion size={35} /><h3>Every decision starts with context.</h3><p>Select an assumption to inspect its evidence and alternative interpretations.</p></div>}</div></div></> : view === 'graph' ? <TraceabilityView analysis={analysis} selectedFindingId={selectedId} onFinding={setSelectedId} onSource={openSource} /> : view === 'repository' ? <RepositoryBrowser analysis={analysis} path={sourcePath} line={sourceLine} onSelect={openSource} /> : <div className="activity-list">{activity.length ? activity.map(d => <div className="activity-entry" key={d.id}><span className={`activity-symbol status-${d.action}`}><Check size={17} /></span><div><div><strong>{d.reviewer}</strong> recorded <span className={`status status-${d.action}`}>{statusLabel[d.action]}</span></div><button onClick={() => { setSelectedId(d.finding.id); setView('pool') }}>{d.finding.title}<ArrowUpRight size={13} /></button><p>{d.note}</p><time>{new Date(d.created_at).toLocaleString()}</time></div></div>) : <div className="detail-placeholder"><Activity size={32} /><h3>The human record starts here.</h3><p>Approve, reject, or request clarification on an assumption to record the first decision.</p></div>}</div>}
            </div>
          </> : <Welcome onDemo={() => void run({ source: 'demo', repository_url: '', branch: 'main', scope: '', max_files: 30 })} onGithub={() => setRepoOpen(true)} busy={busy} />}
          <footer className="page-footer"><span><ScanLogo />TrustLens <span className="footer-divider">/</span> Human oversight for generated software</span><span>TUM × Siemens <span className="footer-dot">·</span> Research prototype</span></footer>
        </>}
        {busy && !repoOpen && <div className="working-indicator" role="status"><LoaderCircle size={17} className="spin" />Reading snapshot and preparing review…</div>}
      </main>
    </div>
    <RepositoryDialog open={repoOpen} onOpenChange={setRepoOpen} onRun={run} busy={busy} />
    {selected && <ReviewDialog key={`${selected.id}-${reviewAction}`} action={reviewAction} finding={selected} onClose={() => setReviewAction(null)} onSubmit={saveDecision} busy={saving} />}
  </div>
}

function message(error: unknown) { return error instanceof Error ? error.message : 'Something went wrong. Please try again.' }
function CircleHelpIcon() { return <ShieldQuestion size={17} /> }
function ScanLogo() { return <svg viewBox="0 0 24 24" fill="none" aria-hidden="true"><path d="M8 3H4a1 1 0 0 0-1 1v4m13-5h4a1 1 0 0 1 1 1v4M3 16v4a1 1 0 0 0 1 1h4m8 0h4a1 1 0 0 0 1-1v-4" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round"/><path d="m8 12 3 3 5-6" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"/></svg> }
function Stat({ label, value, icon, detail, tone = 'slate' }: { label: string; value: number; icon: React.ReactNode; detail: string; tone?: string }) { return <div className="stat-card"><div className="stat-top"><span>{label}</span><span className={`stat-icon ${tone}`}>{icon}</span></div><strong>{value.toString().padStart(2, '0')}</strong><small>{detail}</small></div> }
function FindingRow({ finding: f, index, selected, onClick }: { finding: Finding; index: number; selected: boolean; onClick: () => void }) {
  return <button className={`finding-row ${selected ? 'selected' : ''}`} onClick={onClick} aria-pressed={selected}><div className="finding-row-top"><span className="mono finding-id">ASM-{String(index).padStart(3, '0')}</span><span className={`severity severity-${f.severity}`}><i />{f.severity}</span></div><h3>{f.title}</h3><p>{f.rationale}</p><div className="finding-row-bottom"><span className={`status status-${f.status}`}>{f.status === 'pending' ? <Circle size={11} /> : <CircleCheck size={11} />}{statusLabel[f.status]}</span><span><FileCode2 size={12} />{f.affected_artifacts.length} artifacts</span><ChevronRight size={14} /></div></button>
}
function Welcome({ onDemo, onGithub, busy }: { onDemo: () => void; onGithub: () => void; busy: boolean }) {
  return <div className="welcome"><div className="welcome-grid"><div className="welcome-copy"><span className="welcome-kicker"><Sparkles size={14} />FROM GENERATED OUTPUT TO HUMAN INTENT</span><h2>Your AI wrote the code.<br /><span>Who made the decisions?</span></h2><p>Find the assumptions hiding between requirements, specifications, code, and tests. Review the evidence. Decide what belongs.</p><div className="welcome-actions"><Button onClick={onDemo} disabled={busy}>{busy ? <LoaderCircle className="spin" size={16} /> : <FlaskConical size={16} />}Explore the demo<ArrowRight size={16} /></Button><Button variant="outline" onClick={onGithub} disabled={busy}><Github size={16} />Connect repository</Button></div><span className="welcome-footnote"><LockKeyhole size={13} />Read-only by design. Human approval by default.</span></div><div className="provenance-preview" aria-label="Illustration of a requirement becoming an unauthorized generated decision"><div className="preview-header"><Network size={15} /><span>A DECISION'S PAPER TRAIL</span><span className="preview-dot" /></div><div className="preview-node"><div><BookOpen size={15} /><strong>Human requirement</strong><span>01</span></div><p>“Members can cancel a reservation.”</p></div><div className="preview-connector"><span /><small>an unspoken choice enters here</small><ArrowDown size={14} /></div><div className="preview-node assumption"><div><ShieldQuestion size={15} /><strong>Generated specification</strong><span>02</span></div><p>“Cancel up to <mark>24 hours</mark> before the start.”</p><div className="preview-flag"><span />Was this deadline authorized?</div></div><div className="preview-bottom"><FileCode2 size={14} />Code<ChevronRight size={12} /><Check size={14} />Tests<span>≠ human approval</span></div></div></div><div className="workflow-strip"><div><span>01</span><div><strong>Bring the context</strong><p>Requirements, specs, code, and tests.</p></div></div><ChevronRight size={16} /><div><span>02</span><div><strong>Inspect the evidence</strong><p>Exact source lines. Possible alternatives.</p></div></div><ChevronRight size={16} /><div><span>03</span><div><strong>Make the decision</strong><p>Approve, reject, or ask for clarity.</p></div></div></div><div className="welcome-note"><FlaskConical size={17} /><p><strong>Start with a transparent example.</strong> The local booking-service demo includes deliberately ambiguous requirements and curated, deterministic hypotheses. Nothing has been analyzed yet.</p></div></div>
}
