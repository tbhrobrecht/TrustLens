import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { Activity, ArrowLeft, Check, ChevronLeft, ChevronRight, Code2, FileCode2, FlaskConical, GitBranch, GitCommitHorizontal, Layers3, LoaderCircle, Network, PanelLeftClose, PanelLeftOpen, Plus, Search, ShieldQuestion, X } from 'lucide-react'
import { api, type Analysis, type AnalysisRequest, type Decision, type Finding, type RunSummary } from './api'
import { Button } from './components/ui/button'
import { Dialog } from './components/ui/dialog'
import { RepositoryDialog } from './components/RepositoryDialog'
import { ReviewDialog } from './components/ReviewDialog'
import { FindingDetail, statusLabel } from './components/FindingDetail'
import { RepositoryBrowser } from './components/RepositoryBrowser'
import { TraceabilityView } from './components/TraceabilityView'
import { reviewQueue, type ReviewFilters, type ReviewSort } from './lib/review'

type View = 'pool' | 'repository' | 'activity' | 'graph'
const views = [
  { id: 'pool', label: 'Assumption pool', icon: Layers3 },
  { id: 'repository', label: 'Repository', icon: Code2 },
  { id: 'graph', label: 'Traceability graph', icon: Network },
  { id: 'activity', label: 'Decision activity', icon: Activity },
] as const
const initialFilters: ReviewFilters = { status: 'all', impact: 'all', category: 'all', search: '' }
const modeLabels = { deterministic_demo: 'Deterministic demo', static: 'Automatic static', hybrid: 'Semantic + static', llm: 'LLM hypotheses', unconfigured: 'Ingestion only' }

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
  const [filters, setFilters] = useState(initialFilters)
  const [sort, setSort] = useState<ReviewSort>('priority')
  const [comparisonIds, setComparisonIds] = useState<string[]>([])
  const [comparing, setComparing] = useState(false)
  const [mobileDetail, setMobileDetail] = useState(false)
  const [source, setSource] = useState({ path: '', line: 1, endLine: 1 })
  const [sourcePreview, setSourcePreview] = useState(false)
  const [reviewAction, setReviewAction] = useState<Decision['action'] | null>(null)
  const [reviewError, setReviewError] = useState('')
  const [reviewer, setReviewer] = useState('')
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('trustlens.navExpanded') !== 'true' } catch { return true } })
  const [narrow, setNarrow] = useState(() => window.matchMedia?.('(max-width: 800px)').matches ?? false)
  const mobileNavigationOpen = narrow && !collapsed
  const navToggle = useRef<HTMLButtonElement>(null)
  const listPanel = useRef<HTMLDivElement>(null)
  const focusListOnReturn = useRef(false)
  const detailPanel = useRef<HTMLDivElement>(null)
  const loadGeneration = useRef(0)

  async function loadWorkspace() {
    const generation = ++loadGeneration.current
    setLoading(true); setError('')
    try {
      const history = await api.list()
      const latest = history[0] ? await api.get(history[0].id) : null
      if (generation !== loadGeneration.current) return
      setRuns(history); setAnalysis(latest); setSelectedId(latest ? reviewQueue(latest.findings, initialFilters, 'priority')[0]?.id ?? '' : '')
    } catch (e) { if (generation === loadGeneration.current) setError(message(e)) }
    finally { if (generation === loadGeneration.current) setLoading(false) }
  }
  useEffect(() => { void loadWorkspace(); return () => { loadGeneration.current++ } }, [])
  useEffect(() => { try { localStorage.setItem('trustlens.navExpanded', String(!collapsed)) } catch { /* Preference storage is optional. */ } }, [collapsed])
  useEffect(() => {
    const media = window.matchMedia?.('(max-width: 800px)')
    if (!media) return
    const update = () => setNarrow(media.matches)
    media.addEventListener('change', update)
    return () => media.removeEventListener('change', update)
  }, [])
  useEffect(() => {
    if (mobileNavigationOpen && !repoOpen && !sourcePreview && !reviewAction) navToggle.current?.focus({ preventScroll: true })
  }, [mobileNavigationOpen, repoOpen, sourcePreview, reviewAction])

  const findings = analysis?.findings ?? []
  const visible = useMemo(() => reviewQueue(analysis?.findings ?? [], filters, sort), [analysis, filters, sort])
  const selected = findings.find(f => f.id === selectedId)
  const selectedIndex = visible.findIndex(f => f.id === selectedId)
  const pending = findings.filter(f => f.status === 'pending').length
  const activity = useMemo(() => (analysis?.findings ?? []).flatMap(f => f.decisions.map(d => ({ ...d, finding: f }))).sort((a, b) => b.created_at.localeCompare(a.created_at)), [analysis])
  const compareFindings = comparisonIds.map(id => findings.find(f => f.id === id)).filter((f): f is Finding => !!f)

  // Filtering never leaves an unrelated candidate in the inspector.
  useEffect(() => {
    if (view !== 'pool' || comparing || reviewAction) return
    if (!visible.some(f => f.id === selectedId)) setSelectedId(visible[0]?.id ?? '')
  }, [visible, selectedId, view, comparing, reviewAction])
  useEffect(() => { detailPanel.current?.querySelector('.detail-content')?.scrollTo?.({ top: 0 }) }, [selectedId])
  useEffect(() => {
    if (view !== 'pool' || comparing) return
    if (narrow && mobileDetail) detailPanel.current?.querySelector<HTMLElement>('h2')?.focus({ preventScroll: true })
    if (!mobileDetail && focusListOnReturn.current) {
      focusListOnReturn.current = false
      const row = [...(listPanel.current?.querySelectorAll<HTMLButtonElement>('[data-finding]') ?? [])].find(button => button.dataset.finding === selectedId)
      row?.focus()
    }
  }, [view, comparing, narrow, mobileDetail, selectedId])

  function activate(result: Analysis) {
    setAnalysis(result); setSelectedId(reviewQueue(result.findings, initialFilters, 'priority')[0]?.id ?? '')
    setFilters(initialFilters); setSort('priority'); setView('pool'); setSource({ path: '', line: 1, endLine: 1 })
    setComparisonIds([]); setComparing(false); setMobileDetail(false); setNotice('')
    setReviewAction(null); setSourcePreview(false)
  }
  async function run(request: AnalysisRequest) {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api.analyze(request)
      activate(result); setRepoOpen(false)
      setRuns(previous => [{ id: result.id, created_at: result.created_at, repository: result.snapshot.repository }, ...previous].slice(0, 50))
      setNotice(result.mode === 'unconfigured' ? 'Snapshot saved. LLM configuration is needed to analyze this repository.' : 'Review ready. Every finding is a hypothesis awaiting human review.')
    } finally { setBusy(false) }
  }
  async function loadRun(id: string) {
    if (!id || busy || saving) return
    setBusy(true); setError(''); setNotice('')
    try { activate(await api.get(id)) } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }
  async function saveDecision(data: Pick<Decision, 'action' | 'reviewer' | 'note'>, advance: boolean) {
    if (!analysis || !selected || saving) return
    setSaving(true); setReviewError('')
    try {
      const saved = await api.decide(analysis.id, selected.id, data)
      setAnalysis(saved); setReviewer(data.reviewer); setReviewAction(null)
      setNotice('Human decision recorded. The original analysis is preserved.')
      if (advance) {
        const remaining = reviewQueue(saved.findings, { ...filters, status: 'pending' }, sort).filter(f => f.id !== selected.id)
        if (remaining[0]) { setFilters(current => ({ ...current, status: 'pending' })); setSelectedId(remaining[0].id) }
      }
    } catch (e) { setReviewError(message(e)) } finally { setSaving(false) }
  }
  function openSource(path: string, line: number, endLine = line) { setSource({ path, line, endLine }); setSourcePreview(true) }
  function inspect(id: string) { setSelectedId(id); setMobileDetail(true); setComparing(false) }
  function openFinding(id: string) { if (!visible.some(f => f.id === id)) setFilters(initialFilters); setView('pool'); inspect(id) }
  function closeNavigation() { setCollapsed(true); navToggle.current?.focus({ preventScroll: true }) }
  function changeView(next: View) { setView(next); if (narrow) closeNavigation() }
  function returnToList() { focusListOnReturn.current = true; setMobileDetail(false) }
  function selectGraphFinding(id: string) {
    setSelectedId(id); setMobileDetail(true); setComparing(false)
    if (!visible.some(f => f.id === id)) setFilters(initialFilters)
  }
  function changeFilter<K extends keyof ReviewFilters>(key: K, value: ReviewFilters[K]) { setFilters(current => ({ ...current, [key]: value })); setMobileDetail(false); setComparing(false) }
  function navigateFinding(delta: number) { const next = visible[selectedIndex + delta]; if (next) inspect(next.id) }
  function listKeys(event: KeyboardEvent<HTMLDivElement>) {
    const target = event.target
    if (!(target instanceof HTMLButtonElement) || !target.hasAttribute('data-finding')) return
    const index = visible.findIndex(f => f.id === target.getAttribute('data-finding'))
    const next = event.key === 'ArrowDown' ? index + 1 : event.key === 'ArrowUp' ? index - 1 : event.key === 'Home' ? 0 : event.key === 'End' ? visible.length - 1 : -1
    if (next < 0 || next >= visible.length) return
    event.preventDefault(); setSelectedId(visible[next].id)
    const buttons = event.currentTarget.querySelectorAll<HTMLButtonElement>('[data-finding]')
    buttons[next]?.focus()
  }
  const title = views.find(v => v.id === view)!.label

  return <div className={`app-shell ${collapsed ? 'nav-collapsed' : ''}`} onKeyDown={event => {
    if (event.key === 'Escape' && mobileNavigationOpen) { event.preventDefault(); closeNavigation() }
  }}>
    <a className="skip-link" href="#main-content">Skip to workspace</a>
    <aside className="navigation-rail" aria-label="Workspace navigation">
      <div className="brand"><ShieldQuestion size={24} /><span>TrustLens</span></div>
      <nav id="main-navigation" aria-label="Main navigation">{views.map(({ id, label, icon: Icon }) => <button key={id} className={`nav-item ${view === id ? 'active' : ''}`} aria-current={view === id ? 'page' : undefined} aria-label={label} title={collapsed ? label : undefined} onClick={() => changeView(id)}><Icon size={20} /><span>{label}</span></button>)}</nav>
      <button ref={navToggle} className="nav-toggle" aria-controls="main-navigation" onClick={() => setCollapsed(v => !v)} aria-expanded={!collapsed} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} title={collapsed ? 'Expand navigation' : 'Collapse navigation'}>{collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}<span>Collapse</span></button>
    </aside>
    {mobileNavigationOpen && <button className="navigation-scrim" aria-label="Close navigation" onClick={closeNavigation} />}
    <div className="main-shell" inert={mobileNavigationOpen}>
      <header className="topbar"><h1>{title}</h1><span className="local-label">Local research workspace</span><Button onClick={() => setRepoOpen(true)} disabled={busy || saving}><Plus size={16} />New review</Button></header>
      <main id="main-content" tabIndex={-1}>
        {error && <div className="alert alert-error" role="alert"><span>{error}</span>{!analysis && <Button variant="outline" size="sm" onClick={() => void loadWorkspace()}>Retry connection</Button>}<Button variant="ghost" size="icon" aria-label="Dismiss error" onClick={() => setError('')}><X size={16} /></Button></div>}
        {notice && <div className="alert alert-success" role="status"><Check size={16} /><span>{notice}</span><Button variant="ghost" size="icon" aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={16} /></Button></div>}
        {loading ? <div className="loading-state" role="status"><LoaderCircle className="spin" size={24} />Loading saved reviews…</div> : analysis ? <>
          <div className="repository-bar"><div className="repo-identity"><strong>{analysis.snapshot.repository}</strong><div className="repo-meta"><GitBranch size={14} /><span>{analysis.snapshot.branch}</span><GitCommitHorizontal size={14} /><span className="mono" title={analysis.snapshot.revision}>{analysis.snapshot.revision.slice(0, 12)}</span><span>{analysis.snapshot.artifacts.length} files</span><span className="mode-badge">{modeLabels[analysis.mode]}</span></div></div><label className="run-selector">Review history<select aria-label="Review history" value={analysis.id} onChange={e => void loadRun(e.target.value)} disabled={busy || saving}>{runs.map(r => <option key={r.id} value={r.id}>{r.repository} · {new Date(r.created_at).toLocaleString()} · {r.id.slice(0, 8)}</option>)}</select></label></div>
          <details className="analysis-context"><summary>Candidate hypotheses · human approval authorizes a choice; it does not verify correctness. <span>Analysis provenance{analysis.snapshot.warnings.length ? ` · ${analysis.snapshot.warnings.length} notices` : ''}</span></summary><div><p>{analysis.mode === 'deterministic_demo' ? 'Curated findings from the bundled fixture. No LLM was used.' : analysis.mode === 'unconfigured' ? 'Analysis has not run. Configure LLM_BASE_URL, LLM_API_KEY and LLM_MODEL on the backend and start a new review, or choose the offline static method.' : analysis.mode === 'static' ? 'Narrow, reproducible static hypotheses. No LLM or repository code execution.' : `Model: ${analysis.model ?? 'not reported'}. Exact source quotes are validated; interpretations remain unverified.`}</p><dl className="provenance-metadata"><dt>Review</dt><dd className="mono">{analysis.id}</dd><dt>Created</dt><dd>{new Date(analysis.created_at).toLocaleString()}</dd><dt>Scope</dt><dd>{analysis.snapshot.scope || 'Selected repository files'}</dd><dt>Access</dt><dd>Read-only snapshot; repository code is never executed.</dd>{analysis.llm_run && <><dt>Model execution</dt><dd>{analysis.llm_run.response_model ?? analysis.model} · {analysis.llm_run.elapsed_seconds}s · {analysis.llm_run.total_tokens ?? 'Unknown'} tokens</dd><dt>Request SHA-256</dt><dd className="mono">{analysis.llm_run.request_sha256}</dd></>}</dl>{analysis.snapshot.warnings.map(w => <p className="scope-warning" key={w}>{w}</p>)}</div></details>
          {analysis.mode === 'unconfigured' && <div className="scope-warning" role="status">Snapshot saved; analysis has not run. Start a new review with the offline static method or configure the backend LLM.</div>}
          {analysis.snapshot.warnings.filter(w => !w.startsWith('Curated') && !w.startsWith('Repository ingested')).map(w => <div className="scope-warning" key={w}>{w}</div>)}
          <section className="workspace-panel" aria-label={title} aria-busy={busy} inert={busy}>
            {view === 'pool' ? <>
              <div className="review-summary" aria-label="Review summary"><button aria-pressed={filters.status === 'all'} onClick={() => changeFilter('status', 'all')}><strong>{findings.length}</strong>Candidates</button><button aria-pressed={filters.status === 'pending'} onClick={() => changeFilter('status', 'pending')}><strong>{pending}</strong>Needs review</button><button aria-pressed={filters.status === 'clarify'} onClick={() => changeFilter('status', 'clarify')}><strong>{findings.filter(f => f.status === 'clarify').length}</strong>Clarification</button><button aria-pressed={filters.impact === 'high'} onClick={() => changeFilter('impact', filters.impact === 'high' ? 'all' : 'high')}><strong>{findings.filter(f => f.severity === 'high').length}</strong>High impact</button><span>{findings.length - pending} / {findings.length} human-reviewed</span></div>
              <div className="pool-toolbar"><label className="search-field"><Search size={16} /><input type="search" aria-label="Search assumptions" placeholder="Search assumptions, evidence, files, decisions" value={filters.search} onChange={e => changeFilter('search', e.target.value)} /></label><label>Status<select aria-label="Filter by review status" value={filters.status} onChange={e => changeFilter('status', e.target.value as ReviewFilters['status'])}><option value="all">All statuses</option>{Object.entries(statusLabel).map(([id, label]) => <option key={id} value={id}>{label}</option>)}</select></label><label>Impact<select aria-label="Filter by impact" value={filters.impact} onChange={e => changeFilter('impact', e.target.value as ReviewFilters['impact'])}><option value="all">All impacts</option>{['high', 'medium', 'low'].map(value => <option key={value} value={value}>{value}</option>)}</select></label><label>Category<select aria-label="Filter by category" value={filters.category} onChange={e => changeFilter('category', e.target.value as ReviewFilters['category'])}><option value="all">All categories</option>{['policy', 'behavior', 'data', 'security', 'reliability'].map(value => <option key={value} value={value}>{value}</option>)}</select></label><label>Sort<select aria-label="Sort assumptions" value={sort} onChange={e => setSort(e.target.value as ReviewSort)}><option value="priority">Needs review, then impact</option><option value="impact">Highest impact</option><option value="title">Title A–Z</option><option value="source">Source file A–Z</option></select></label>{Object.entries(filters).some(([key, value]) => value !== initialFilters[key as keyof ReviewFilters]) && <Button variant="ghost" size="sm" onClick={() => { setFilters(initialFilters); setMobileDetail(false) }}>Clear filters</Button>}</div>
              <div className="queue-toolbar"><span role="status">{visible.length} of {findings.length} candidates</span><span className="keyboard-hint">↑ ↓ navigate list</span><Button variant="outline" size="sm" disabled={comparisonIds.length !== 2} onClick={() => { setComparing(true); setMobileDetail(true) }}>Compare ({comparisonIds.length}/2)</Button>{comparisonIds.length > 0 && <Button variant="ghost" size="sm" onClick={() => { setComparisonIds([]); setComparing(false) }}>Clear comparison</Button>}</div>
              {comparing ? <div className="comparison-view"><div className="comparison-heading"><h2>Compare candidate assumptions</h2><Button variant="outline" size="sm" onClick={() => setComparing(false)}>Back to review</Button></div><div className="comparison-columns">{compareFindings.map(f => <div key={f.id}><Button variant="outline" size="sm" onClick={() => openFinding(f.id)}>Review this assumption</Button><FindingDetail finding={f} number={findings.indexOf(f) + 1} onSource={openSource} onTrace={() => { selectGraphFinding(f.id); setView('graph') }} /></div>)}</div></div> : <div className={`pool-layout ${mobileDetail ? 'show-detail' : ''}`}>
                <div ref={listPanel} className="finding-list" role="region" aria-label="Candidate assumptions" onKeyDown={listKeys}><div className="list-column-label"><span>Candidate assumption</span><span>Potential impact</span></div>{visible.length ? visible.map(f => <div className={`finding-list-item ${selectedId === f.id ? 'selected' : ''}`} key={f.id}><FindingRow finding={f} index={findings.indexOf(f) + 1} selected={selectedId === f.id} onClick={() => inspect(f.id)} /><label className="compare-choice"><input type="checkbox" aria-label={`Compare ${f.title}`} checked={comparisonIds.includes(f.id)} disabled={comparisonIds.length === 2 && !comparisonIds.includes(f.id)} onChange={e => setComparisonIds(ids => e.target.checked ? [...ids, f.id] : ids.filter(id => id !== f.id))} /><span>Compare</span></label></div>) : <div className="empty-list"><Search size={24} /><h2>{findings.length ? 'No matching assumptions' : analysis.mode === 'unconfigured' ? 'Analysis is not configured' : 'No candidates in this scope'}</h2><p>{findings.length ? 'Change or clear filters to see more candidates.' : 'This does not establish that the repository is free of hidden assumptions.'}</p>{findings.length > 0 && <Button variant="outline" onClick={() => setFilters(initialFilters)}>Clear filters</Button>}</div>}</div>
                <div className="detail-panel" ref={detailPanel} role="region" aria-label="Assumption inspector">{selected && visible.some(f => f.id === selected.id) ? <><div className="inspector-navigation"><Button variant="ghost" size="sm" className="mobile-back" onClick={returnToList}><ArrowLeft size={16} />List</Button><span>{selectedIndex + 1} of {visible.length}</span><Button variant="ghost" size="icon" aria-label="Previous assumption" disabled={selectedIndex <= 0} onClick={() => navigateFinding(-1)}><ChevronLeft size={18} /></Button><Button variant="ghost" size="icon" aria-label="Next assumption" disabled={selectedIndex >= visible.length - 1} onClick={() => navigateFinding(1)}><ChevronRight size={18} /></Button></div><FindingDetail key={selected.id} finding={selected} number={findings.indexOf(selected) + 1} onSource={openSource} onReview={action => { setReviewError(''); setReviewAction(action) }} onTrace={() => setView('graph')} /></> : <div className="detail-placeholder"><p>Select a candidate to inspect source evidence and decision provenance.</p></div>}</div>
              </div>}
            </> : view === 'graph' ? <TraceabilityView analysis={analysis} selectedFindingId={selectedId} onFinding={selectGraphFinding} onSource={openSource} /> : view === 'repository' ? <><div className="view-context"><span>Immutable source snapshot</span>{selected && <Button size="sm" variant="outline" onClick={() => openFinding(selected.id)}>Return to assumption</Button>}</div><RepositoryBrowser analysis={analysis} {...source} onSelect={(path, line) => setSource({ path, line, endLine: line })} /></> : <div className="activity-list"><p className="view-context">Append-only human decisions · reviewer names are self-declared.</p>{activity.length ? activity.map(d => <article className="activity-entry" key={d.id}><div><div><strong>{d.reviewer}</strong><span className={`status status-${d.action}`}>{statusLabel[d.action]}</span><time>{new Date(d.created_at).toLocaleString()}</time></div><button className="text-button" onClick={() => openFinding(d.finding.id)}>{d.finding.title}</button><p>{d.note}</p></div></article>) : <div className="detail-placeholder"><Activity size={24} /><h2>No human decisions recorded</h2><p>Approve, reject, or request clarification from the assumption inspector.</p><Button variant="outline" onClick={() => setView('pool')}>Review assumptions</Button></div>}</div>}
          </section>
        </> : <div className="welcome"><h2>Start a repository review</h2><p>Inspect candidate assumptions against requirements, source evidence, and provenance. Human decisions are recorded separately.</p><div className="welcome-actions"><Button onClick={() => { void run({ source: 'demo', repository_url: '', branch: 'main', scope: '', max_files: 30 }).catch(e => setError(message(e))) }} disabled={busy}><FlaskConical size={16} />Explore the demo</Button><Button variant="outline" onClick={() => setRepoOpen(true)} disabled={busy}>Select repository or benchmark</Button></div><p className="small muted">Nothing has been analyzed yet. The demo uses labeled curated hypotheses; repository access is read-only.</p></div>}
        {busy && !repoOpen && <div className="working-indicator" role="status"><LoaderCircle size={17} className="spin" />Loading review…</div>}
      </main>
    </div>
    <RepositoryDialog open={repoOpen} onOpenChange={setRepoOpen} onRun={run} busy={busy} />
    {selected && <ReviewDialog key={`${selected.id}-${reviewAction}`} action={reviewAction} finding={selected} onClose={() => setReviewAction(null)} onSubmit={saveDecision} busy={saving} error={reviewError} defaultReviewer={reviewer} />}
    {analysis && <Dialog open={sourcePreview} onOpenChange={setSourcePreview} title="Source evidence" description={`Stored snapshot ${analysis.snapshot.revision.slice(0, 12)}. Cited lines are highlighted.`} wide><div className="source-preview-actions"><Button variant="outline" size="sm" onClick={() => { setSourcePreview(false); setView('repository') }}>Open repository explorer</Button></div><RepositoryBrowser analysis={analysis} {...source} onSelect={(path, line) => setSource({ path, line, endLine: line })} /></Dialog>}
  </div>
}

function message(error: unknown) { return error instanceof Error ? error.message : 'Something went wrong. Please try again.' }
function FindingRow({ finding: f, index, selected, onClick }: { finding: Finding; index: number; selected: boolean; onClick: () => void }) {
  return <button data-finding={f.id} className="finding-row" onClick={onClick} aria-pressed={selected}><div className="finding-row-top"><span className="mono finding-id">ASM-{String(index).padStart(3, '0')}</span><span className={`severity severity-${f.severity}`}>{f.severity}</span></div><h3>{f.title}</h3><p>{f.rationale}</p><div className="finding-row-bottom"><span className={`status status-${f.status}`}>{statusLabel[f.status]}</span><span className="tag">{f.category}</span><span title={f.affected_artifacts.join(', ')}><FileCode2 size={13} />{f.affected_artifacts.length} files</span></div></button>
}
