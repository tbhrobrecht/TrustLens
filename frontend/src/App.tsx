import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from 'react'
import { ArrowLeft, ChevronLeft, ChevronRight, FileCode2, FlaskConical, History, Keyboard, ListChecks, LoaderCircle, Moon, Network, PanelLeftClose, PanelLeftOpen, Search, ShieldQuestion, Sun, SunMoon, Waypoints, Workflow, Table2, X } from 'lucide-react'
import { api, type Analysis, type AnalysisRequest, type AreaMap, type AssumptionMap as ChainMap, type AnalysisHistory, type AssumptionState, type Decision, type Finding, type FindingHistory, type LinkRequest, type RequirementSmell, type RunSummary } from './api'
import { AssumptionMap } from './components/AssumptionMap'
import { AreaBar, AreaPicker } from './components/AreaBar'
import { chainLabel, changes, stateById } from './lib/assumption-chain'
import { Button } from './components/ui/button'
import { Dialog } from './components/ui/dialog'
import { RepositoryDialog } from './components/RepositoryDialog'
import { ReviewDialog } from './components/ReviewDialog'
import { activeHistory, CarryOverDialog, HistoryBanner, HistoryTag } from './components/FindingHistory'
import { FindingDetail } from './components/FindingDetail'
import { RepositoryBrowser } from './components/RepositoryBrowser'
import { TraceabilityView } from './components/TraceabilityView'
import { CoverageMatrix } from './components/CoverageMatrix'
import { AgreementPanel } from './components/AgreementPanel'
import { reviewQueue, type ReviewFilters, type ReviewSort } from './lib/review'
import { WorkspaceHeader } from './components/WorkspaceHeader'
import { TrustLensLogo } from './components/TrustLensLogo'
import { ReviewToolbar } from './components/ReviewToolbar'
import { ReviewSplit } from './components/ReviewSplit'
import type { GraphMode } from './lib/graph-overview'
import { useTheme } from './lib/theme'
import { assessmentStatus, reviewNotice } from './lib/assessment'
import { Toaster, toast } from './components/ui/toast'
import { ShortcutSheet } from './components/ShortcutSheet'
import { Status, Severity } from './components/Status'
import { useShortcuts, type ShortcutAction } from './lib/shortcuts'
import { readPreference, rememberedReview, rememberReview, reviewerKey, writePreference } from './lib/storage'
import { absoluteTime, relativeTime } from './lib/format'

type View = 'pool' | 'map' | 'repository' | 'activity' | 'graph' | 'coverage'
// Review destinations first, reference views (Source, Activity) after a divider.
const views = [
  { id: 'pool', label: 'Assumptions', icon: ListChecks, mode: undefined },
  { id: 'map', label: 'Map', icon: Waypoints, mode: undefined },
  { id: 'graph', label: 'Graph', icon: Workflow, mode: undefined },
  { id: 'coverage', label: 'Coverage', icon: Table2, mode: undefined },
  { id: 'repository', label: 'Source', icon: FileCode2, mode: undefined },
  { id: 'activity', label: 'Activity', icon: History, mode: undefined },
] as const
const viewTips: Record<View, string> = { pool: 'Review assumptions one by one', map: 'How assumptions depend on each other', graph: 'Where an assumption comes from and where it ends up', repository: 'Browse the analyzed files', activity: 'Every recorded decision', coverage: 'Which requirements reach spec, code and tests' }
const initialFilters: ReviewFilters = { status: 'all', impact: 'all', category: 'all', search: '' }
const decisionVerb: Record<Decision['action'], string> = { approved: 'Approved', rejected: 'Rejected', clarify: 'Asked to clarify' }

export default function App() {
  const [analysis, setAnalysis] = useState<Analysis | null>(null)
  const [runs, setRuns] = useState<RunSummary[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [repoOpen, setRepoOpen] = useState(false)
  const [contextOpen, setContextOpen] = useState(false)
  const [view, setView] = useState<View>(() => linkedView().view)
  const [graphMode, setGraphMode] = useState<GraphMode>(() => linkedView().mode)
  const [selectedId, setSelectedId] = useState('')
  const [filters, setFilters] = useState(initialFilters)
  const [sort, setSort] = useState<ReviewSort>('priority')
  const [comparisonIds, setComparisonIds] = useState<string[]>([])
  const [comparing, setComparing] = useState(false)
  const [mobileDetail, setMobileDetail] = useState(false)
  const [source, setSource] = useState({ path: '', line: 1, endLine: 1, highlight: false })
  const [shortcutsOpen, setShortcutsOpen] = useState(false)
  const [sourcePreview, setSourcePreview] = useState(false)
  const [reviewAction, setReviewAction] = useState<Decision['action'] | null>(null)
  const [reviewError, setReviewError] = useState('')
  const [reviewer, setReviewer] = useState(() => readPreference(reviewerKey) ?? '')
  const [chainMap, setChainMap] = useState<ChainMap | null>(null)
  const [linkBusy, setLinkBusy] = useState(false)
  const [linkError, setLinkError] = useState('')
  const [chainFailed, setChainFailed] = useState(false)
  const [areaMap, setAreaMap] = useState<AreaMap | null>(null)
  const [smells, setSmells] = useState<RequirementSmell[]>([])
  const [area, setArea] = useState('all')
  const [history, setHistory] = useState<AnalysisHistory | null>(null)
  const [carryOpen, setCarryOpen] = useState(false)
  const [carryError, setCarryError] = useState('')
  const [collapsed, setCollapsed] = useState(() => { try { return localStorage.getItem('trustlens.navExpanded') !== 'true' } catch { return true } })
  const [narrow, setNarrow] = useState(() => window.matchMedia?.('(max-width: 800px)').matches ?? false)
  // Small screens use a bottom tab bar instead of the rail, so there is no navigation drawer to manage.
  const mobileNavigationOpen = false
  const theme = useTheme()
  const navToggle = useRef<HTMLButtonElement>(null)
  const listPanel = useRef<HTMLDivElement>(null)
  const focusListOnReturn = useRef(false)
  const detailPanel = useRef<HTMLDivElement>(null)
  const loadGeneration = useRef(0)
  /** The review on screen; async results for any other review are ignored. */
  const currentId = useRef('')
  const isCurrent = (id: string) => currentId.current === id

  async function loadWorkspace() {
    const generation = ++loadGeneration.current
    setLoading(true); setError('')
    try {
      const history = await api.list()
      // Reopen the review this reviewer was working on (deep link or last visit), else the newest.
      const remembered = rememberedReview()
      // A remembered id may be older than the listed history; try it before falling back.
      const listed = history.find(r => r.id === remembered)
      const direct = !listed && remembered ? await Promise.resolve().then(() => api.get(remembered)).catch(() => null) : null
      const open = listed ?? history[0]
      const latest = direct ?? (open ? await api.get(open.id) : null)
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
    if (mobileNavigationOpen && !repoOpen && !sourcePreview && !reviewAction && !contextOpen) navToggle.current?.focus({ preventScroll: true })
  }, [mobileNavigationOpen, repoOpen, sourcePreview, reviewAction, contextOpen])

  const analysisId = analysis?.id
  useEffect(() => { if (analysisId) rememberReview(analysisId) }, [analysisId])
  useEffect(() => { if (reviewer.trim()) writePreference(reviewerKey, reviewer.trim()) }, [reviewer])
  useEffect(() => {
    currentId.current = analysisId ?? ''
    setChainMap(null); setLinkError(''); setAreaMap(null); setArea('all'); setSmells([]); setHistory(null)
    if (!analysisId) return
    let live = true
    setChainFailed(false)
    fetchChain(analysisId, map => { if (live) setChainMap(map) }, () => { if (live) setChainFailed(true) })
    loadAreas(analysisId).then(map => { if (live) setAreaMap(map) })
    loadHistory(analysisId).then(h => { if (live) setHistory(h) })
    loadSmells(analysisId).then(found => { if (live) setSmells(found) })
    return () => { live = false }
  }, [analysisId])
  // Keep the address bar in step with the view so a reload or shared link reopens it.
  useEffect(() => {
    const query = new URLSearchParams(window.location.search)
    if (view === 'pool') query.delete('view'); else query.set('view', view)
    if (view === 'graph') query.set('mode', graphMode); else query.delete('mode')
    if (analysisId) query.set('review', analysisId)
    const search = query.toString()
    if (search !== window.location.search.slice(1)) window.history.replaceState(window.history.state, '', `${window.location.pathname}${search ? `?${search}` : ''}${window.location.hash}`)
  }, [view, graphMode, analysisId])
  const chainStates = useMemo(() => stateById(chainMap), [chainMap])
  const historyOf = useMemo(() => new Map((history?.findings ?? []).map(h => [h.finding_id, h])), [history])
  const areaOf = useMemo(() => new Map((areaMap?.assignments ?? []).map(a => [a.finding_id, a])), [areaMap])
  const inArea = useMemo(() => area === 'all' ? null : new Set((areaMap?.assignments ?? []).filter(a => a.area === area).map(a => a.finding_id)), [area, areaMap])
  useEffect(() => { if (area !== 'all' && areaMap && !areaMap.areas.some(a => a.id === area)) setArea('all') }, [area, areaMap])
  const findings = analysis?.findings ?? []
  const visible = useMemo(() => reviewQueue(analysis?.findings ?? [], filters, sort).filter(f => !inArea || inArea.has(f.id)), [analysis, filters, sort, inArea])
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
  // The map side panel and the review dialog must always act on the same in-scope assumption.
  useEffect(() => {
    if (view !== 'map' || !inArea || reviewAction || inArea.has(selectedId)) return
    const first = findings.find(f => inArea.has(f.id))
    if (first) setSelectedId(first.id)
  }, [view, inArea, selectedId, reviewAction, findings])
  useEffect(() => { setLinkError('') }, [selectedId])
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

  function activate(result: Analysis, keepView = false) {
    setAnalysis(result); setSelectedId(reviewQueue(result.findings, initialFilters, 'priority')[0]?.id ?? '')
    setFilters(initialFilters); setSort('priority'); if (!keepView) setView('pool'); setSource({ path: '', line: 1, endLine: 1, highlight: false })
    setComparisonIds([]); setComparing(false); setMobileDetail(false); setNotice('')
    setReviewAction(null); setSourcePreview(false); setContextOpen(false)
  }
  async function run(request: AnalysisRequest) {
    setBusy(true); setError(''); setNotice('')
    try {
      const result = await api.analyze(request)
      activate(result); setRepoOpen(false)
      setRuns(previous => [{ id: result.id, created_at: result.created_at, repository: result.snapshot.repository }, ...previous].slice(0, 50))
      // A snapshot that could not be analyzed is a state of the review: it stays as a banner. Success is a toast.
      if (assessmentStatus(result) === 'not_run') setNotice(reviewNotice(result))
      else if (reviewNotice(result)) toast({ title: result.findings.length ? `Review ready · ${result.findings.length} ${result.findings.length === 1 ? 'assumption' : 'assumptions'}` : 'Review complete', description: reviewNotice(result) })
    } finally { setBusy(false) }
  }
  async function loadRun(id: string) {
    if (!id || busy || saving) return
    setBusy(true); setError(''); setNotice('')
    try { activate(await api.get(id), true) } catch (e) { setError(message(e)) } finally { setBusy(false) }
  }
  async function saveDecision(data: Pick<Decision, 'action' | 'reviewer' | 'note'>, advance: boolean) {
    if (!analysis || !selected || saving) return
    setSaving(true); setReviewError('')
    try {
      const saved = await api.decide(analysis.id, selected.id, data)
      setAnalysis(saved); setReviewer(data.reviewer); setReviewAction(null)
      const map = await loadChain(saved.id)
      const moved = map ? changes(chainMap, map, selected.id) : []
      if (map && isCurrent(saved.id)) setChainMap(map)
      void loadAreas(saved.id).then(areas => { if (areas && isCurrent(saved.id)) setAreaMap(areas) })
      const code = (id: string) => `ASM-${String(saved.findings.findIndex(f => f.id === id) + 1).padStart(3, '0')}`
      const decided = selected.id
      toast(moved.length
        ? { title: `${decisionVerb[data.action]} ${code(selected.id)}`, description: `${moved.length} downstream updated: ${moved.map(c => `${code(c.finding_id)} is now ${chainLabel[c.after].toLowerCase()}`).join(', ')}.`, action: { label: 'View on map', onClick: () => { setSelectedId(decided); setView('map') } } }
        : { title: `${decisionVerb[data.action]} ${code(selected.id)}`, description: 'Saved to the activity log.' })
      if (advance) {
        const remaining = reviewQueue(saved.findings, { ...filters, status: 'pending' }, sort).filter(f => f.id !== selected.id)
        if (remaining[0]) { setFilters(current => ({ ...current, status: 'pending' })); setSelectedId(remaining[0].id) }
      }
    } catch (e) { setReviewError(message(e)) } finally { setSaving(false) }
  }
  async function acceptPrior(name: string, note: string) {
    if (!analysis || !selected || saving) return
    setSaving(true); setCarryError('')
    try {
      const saved = await api.carryOver(analysis.id, selected.id, { reviewer: name, note })
      setAnalysis(saved); setReviewer(name); setCarryOpen(false)
      void loadChain(saved.id).then(map => { if (map && isCurrent(saved.id)) setChainMap(map) })
      void loadAreas(saved.id).then(areas => { if (areas && isCurrent(saved.id)) setAreaMap(areas) })
      setNotice('Prior decision accepted and recorded as a new decision under your name.')
    } catch (e) { setCarryError(message(e)) } finally { setSaving(false) }
  }
  async function editLink(data: LinkRequest) {
    if (!analysis) return false
    const id = analysis.id
    setLinkBusy(true); setLinkError('')
    try { const map = await api.link(id, data); if (!isCurrent(id)) return false; setChainMap(map); setReviewer(data.reviewer); return true } catch (e) { if (isCurrent(id)) setLinkError(message(e)); return false } finally { setLinkBusy(false) }
  }
  async function moveArea(findingId: string, label: string, name: string) {
    if (!analysis) return false
    const id = analysis.id
    try { const map = await api.setArea(id, findingId, { label, reviewer: name }); if (!isCurrent(id)) return false; setAreaMap(map); setReviewer(name); return true } catch (e) { if (isCurrent(id)) setError(message(e)); return false }
  }
  function openSource(path: string, line: number, endLine = line) { setSource({ path, line, endLine, highlight: true }); setSourcePreview(true) }
  function inspect(id: string) { setSelectedId(id); setMobileDetail(true); setComparing(false) }
  function openFinding(id: string) { if (!visible.some(f => f.id === id)) setFilters(initialFilters); if (inArea && !inArea.has(id)) setArea('all'); setView('pool'); inspect(id) }
  function selectMapFinding(id: string) { if (inArea && !inArea.has(id)) setArea('all'); setSelectedId(id) }
  function closeNavigation() { setCollapsed(true); navToggle.current?.focus({ preventScroll: true }) }
  function changeView(next: View, mode?: GraphMode) { if (mode) setGraphMode(mode); setView(next) }
  function returnToList() { focusListOnReturn.current = true; setMobileDetail(false) }
  function selectGraphFinding(id: string) {
    setSelectedId(id); setMobileDetail(true); setComparing(false)
    if (!visible.some(f => f.id === id)) setFilters(initialFilters)
    if (inArea && !inArea.has(id)) setArea('all')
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
  // Keyboard-first triage. Dialogs and text fields keep their own keys (see useShortcuts).
  function startReview(action: Decision['action']) {
    const canReview = (view === 'pool' && !comparing && selected && visible.some(f => f.id === selected.id)) || (view === 'map' && selected)
    if (!canReview) return false
    setReviewError(''); setReviewAction(action)
  }
  function moveSelection(delta: number) {
    if (view === 'map') {
      const scoped = findings.filter(f => !inArea || inArea.has(f.id)), index = scoped.findIndex(f => f.id === selectedId)
      const next = scoped[Math.min(scoped.length - 1, Math.max(0, index + delta))]
      if (next) setSelectedId(next.id)
      return
    }
    if (view !== 'pool' || comparing) return false
    const index = selectedIndex < 0 ? (delta > 0 ? -1 : visible.length) : selectedIndex
    const next = visible[index + delta]
    if (!next) return
    // Keep keyboard focus with the selection when it is in the list.
    const rowFocused = document.activeElement instanceof HTMLElement && !!document.activeElement.closest('[data-finding]')
    inspect(next.id)
    if (rowFocused) requestAnimationFrame(() => findingRow(listPanel.current, next.id)?.focus())
  }
  useShortcuts((action: ShortcutAction) => {
    switch (action) {
      case 'help': setShortcutsOpen(true); return
      case 'new': setRepoOpen(true); return
      case 'navigation': if (narrow) return false; setCollapsed(v => !v); return
      case 'go-pool': changeView('pool'); return
      case 'go-map': changeView('map'); return
      case 'go-graph': changeView('graph'); return
      case 'go-repository': changeView('repository'); return
      case 'go-activity': changeView('activity'); return
    }
    if (!analysis || loading) return false
    switch (action) {
      case 'next': return moveSelection(1)
      case 'previous': return moveSelection(-1)
      case 'approve': return startReview('approved')
      case 'reject': return startReview('rejected')
      case 'clarify': return startReview('clarify')
      case 'trace': if (!selected) return false; selectGraphFinding(selected.id); changeView('graph', 'focused'); return
      case 'search': {
        const focusSearch = () => document.querySelector<HTMLInputElement>('input[aria-label="Search assumptions"]')?.focus()
        if (view !== 'pool' || comparing) { setComparing(false); setView('pool'); requestAnimationFrame(focusSearch) } else focusSearch()
        return
      }
    }
  })
  useEffect(() => {
    if (view !== 'pool') return
    findingRow(listPanel.current, selectedId)?.scrollIntoView?.({ block: 'nearest' })
  }, [selectedId, view])
  const title = views.find(v => v.id === view)!.label
  const reviewWorkspace = !!analysis && (view === 'pool' || view === 'graph' || view === 'map') && !loading

  return <div className={`app-shell ${collapsed ? 'nav-collapsed' : ''} ${reviewWorkspace ? 'is-review-workspace' : ''}`} onKeyDown={event => {
    if (event.key === 'Escape' && mobileNavigationOpen) { event.preventDefault(); closeNavigation() }
  }}>
    <a className="skip-link" href="#main-content">Skip to workspace</a>
    {narrow ? <nav className="tabbar" aria-label="Main navigation">{views.map(({ id, label, icon: Icon }) => <button key={id} className={view === id ? 'active' : ''} aria-current={view === id ? 'page' : undefined} aria-label={label} onClick={() => changeView(id)}><Icon size={20} /><span aria-hidden="true">{label}</span></button>)}</nav> : <aside className="navigation-rail" aria-label="Workspace navigation">
      <div className="brand"><TrustLensLogo size={24} /><span>TrustLens</span></div>
      <nav id="main-navigation" aria-label="Main navigation">{views.map(({ id, label, icon: Icon, mode }) => <button key={`${id}:${mode ?? ''}`} className={`nav-item ${id === 'repository' ? 'nav-group-start' : ''} ${view === id && (!mode || graphMode === mode) ? 'active' : ''}`} aria-current={view === id && (!mode || graphMode === mode) ? 'page' : undefined} aria-label={label} data-tip={collapsed ? label : undefined} title={collapsed ? undefined : viewTips[id]} onClick={() => changeView(id, mode)}><Icon size={20} /><span>{label}</span>{id === 'pool' && pending > 0 && <small className="nav-count" aria-hidden="true">{pending}</small>}</button>)}</nav>
      <button className="nav-toggle shortcuts-toggle" onClick={() => setShortcutsOpen(true)} aria-label="Keyboard shortcuts" aria-keyshortcuts="?" data-tip={collapsed ? 'Keyboard shortcuts' : undefined}><Keyboard size={20} /><span>Shortcuts</span></button>
      {(() => { const label = `Theme: ${theme.preference === 'system' ? `system (${theme.resolved})` : theme.preference}`; const ThemeIcon = theme.preference === 'dark' ? Moon : theme.preference === 'light' ? Sun : SunMoon
        return <button className="nav-toggle theme-toggle" onClick={theme.cycle} aria-label={`${label}. Change theme`} data-tip={collapsed ? 'Change theme' : undefined}><ThemeIcon size={20} /><span>{theme.preference === 'system' ? 'System theme' : theme.preference === 'dark' ? 'Dark theme' : 'Light theme'}</span></button> })()}
      <button ref={navToggle} className="nav-toggle" aria-controls="main-navigation" onClick={() => setCollapsed(v => !v)} aria-expanded={!collapsed} aria-label={collapsed ? 'Expand navigation' : 'Collapse navigation'} data-tip={collapsed ? 'Expand sidebar' : undefined}>{collapsed ? <PanelLeftOpen size={20} /> : <PanelLeftClose size={20} />}<span>Collapse</span></button>
    </aside>}
    {mobileNavigationOpen && <button className="navigation-scrim" aria-label="Close navigation" onClick={closeNavigation} />}
    <div className="main-shell" inert={mobileNavigationOpen}>
      <WorkspaceHeader tools={narrow ? <Button variant="ghost" size="icon" className="header-theme" aria-label={`Theme: ${theme.preference}. Change theme`} onClick={theme.cycle}>{theme.preference === 'dark' ? <Moon size={17} /> : theme.preference === 'light' ? <Sun size={17} /> : <SunMoon size={17} />}</Button> : undefined} title={title} analysis={analysis} runs={runs} busy={busy || saving} contextOpen={contextOpen} onContextOpen={setContextOpen} onNew={() => setRepoOpen(true)} onRun={id => void loadRun(id)} onStatus={status => { setView('pool'); changeFilter('status', status) }} onHighImpact={() => { setView('pool'); changeFilter('impact', filters.impact === 'high' ? 'all' : 'high') }} />
      <main id="main-content" className={reviewWorkspace ? 'review-main' : undefined} tabIndex={-1}>
        {error && <div className="alert alert-error" role="alert"><span>{error}</span>{!analysis && <Button variant="outline" size="sm" onClick={() => void loadWorkspace()}>Retry connection</Button>}<Button variant="ghost" size="icon" aria-label="Dismiss error" onClick={() => setError('')}><X size={16} /></Button></div>}
        {analysis && assessmentStatus(analysis) === 'missing_requirements' && <div className="scope-warning" role="status"><ShieldQuestion size={18} /><span><strong>Assumption assessment not run.</strong> No recognized requirements baseline was included. Zero candidates does not mean the repository is free of assumptions. Include the project instructions or requirements in a new review.</span><Button variant="outline" size="sm" onClick={() => setContextOpen(true)}>Inspect selected sources</Button></div>}
        {notice && <div className="alert scope-warning" role="status"><ShieldQuestion size={16} /><span>{notice}</span><Button variant="ghost" size="icon" aria-label="Dismiss notice" onClick={() => setNotice('')}><X size={16} /></Button></div>}
        {loading ? <div className="loading-state" role="status"><LoaderCircle className="spin" size={24} />Loading saved reviews…</div> : analysis ? <>
          <section className={`workspace-panel ${view === 'pool' ? 'pool-workspace' : view === 'graph' ? 'graph-page-workspace' : view === 'map' ? 'map-workspace' : ''}`} aria-label={title} aria-busy={busy} inert={busy}>
            {view === 'pool' ? <>
              <ReviewToolbar filters={filters} sort={sort} pending={pending} onFilter={changeFilter} onSort={setSort} narrow={narrow} visible={visible.length} total={findings.length} comparisons={comparisonIds.length} onCompare={() => { setComparing(true); setMobileDetail(true) }} onClearComparison={() => { setComparisonIds([]); setComparing(false) }} onClearFilters={() => { setFilters(initialFilters); setArea('all'); setMobileDetail(false) }} />
              <AreaBar map={areaMap} value={area} onChange={value => { setArea(value); setMobileDetail(false); setComparing(false) }} />
              {comparing ? <div className="comparison-view"><div className="comparison-heading"><h2>Compare candidate assumptions</h2><Button variant="outline" size="sm" onClick={() => setComparing(false)}>Back to review</Button></div><div className="comparison-columns">{compareFindings.map(f => <div key={f.id}><Button variant="outline" size="sm" onClick={() => openFinding(f.id)}>Review this assumption</Button><FindingDetail artifacts={analysis.snapshot.artifacts} smells={smells} finding={f} number={findings.indexOf(f) + 1} onSource={openSource} onTrace={() => { selectGraphFinding(f.id); changeView('graph', 'focused') }} /></div>)}</div></div> : <ReviewSplit detailOpen={mobileDetail} list={
                <div ref={listPanel} className={`finding-list ${comparisonIds.length ? 'comparing' : ''}`} role="region" aria-label="Candidate assumptions" onKeyDown={listKeys}>{visible.length ? visible.map(f => <div className={`finding-list-item ${selectedId === f.id ? 'selected' : ''}`} key={f.id}><FindingRow finding={f} index={findings.indexOf(f) + 1} chain={chainStates.get(f.id)} history={activeHistory(f, historyOf.get(f.id))} area={areaOf.get(f.id)?.label} selected={selectedId === f.id} onClick={() => inspect(f.id)} /><label className="compare-choice"><input type="checkbox" aria-label={`Compare ${f.title}`} checked={comparisonIds.includes(f.id)} disabled={comparisonIds.length === 2 && !comparisonIds.includes(f.id)} onChange={e => setComparisonIds(ids => e.target.checked ? [...ids, f.id] : ids.filter(id => id !== f.id))} /><span>Compare</span></label></div>) : <div className="empty-list"><Search size={24} /><h2>{findings.length ? 'No assumptions match' : analysis.mode === 'unconfigured' ? 'Analysis is not configured' : assessmentStatus(analysis) === 'missing_requirements' ? 'Requirements baseline missing' : 'No supported candidates identified'}</h2><p>{findings.length ? 'Try a different search or clear the filters.' : assessmentStatus(analysis) === 'missing_requirements' ? 'The selected snapshot could not be checked for unauthorized assumptions. Inspect omitted instructions and include a requirements baseline.' : 'This does not establish that the repository is free of hidden assumptions.'}</p>{findings.length > 0 && <Button variant="outline" onClick={() => setFilters(initialFilters)}>Clear filters</Button>}</div>}</div>
              } detail={
                <div className="detail-panel" ref={detailPanel} role="region" aria-label="Assumption inspector">{selected && visible.some(f => f.id === selected.id) ? <><div className="inspector-navigation"><Button variant="ghost" size="sm" className="mobile-back" onClick={returnToList}><ArrowLeft size={16} />List</Button><Button variant="ghost" size="sm" className="inspector-link" aria-label="Trace provenance" title="Trace where this assumption comes from (T)" onClick={() => changeView('graph', 'focused')}><Network size={14} />Trace</Button><Button variant="ghost" size="sm" className="inspector-link" aria-label="Show on map" title="Show on the dependency map" onClick={() => changeView('map')}><Waypoints size={14} />Map</Button><span className="inspector-position">{selectedIndex + 1} of {visible.length}</span><Button variant="ghost" size="icon" aria-label="Previous assumption" disabled={selectedIndex <= 0} onClick={() => navigateFinding(-1)}><ChevronLeft size={18} /></Button><Button variant="ghost" size="icon" aria-label="Next assumption" disabled={selectedIndex >= visible.length - 1} onClick={() => navigateFinding(1)}><ChevronRight size={18} /></Button></div><FindingDetail artifacts={analysis.snapshot.artifacts} smells={smells} key={selected.id} finding={selected} number={findings.indexOf(selected) + 1} chain={chainStates.get(selected.id)} areaSlot={<AreaPicker key={areaOf.get(selected.id)?.label} assignment={areaOf.get(selected.id)} map={areaMap} reviewer={reviewer} onSave={(label, name) => moveArea(selected.id, label, name)} />} historySlot={(() => { const h = activeHistory(selected, historyOf.get(selected.id)); return h && <HistoryBanner entry={h} onAccept={() => { setCarryError(''); setCarryOpen(true) }} onReview={() => { setReviewError(''); setReviewAction(h.prior!.action) }} /> })()} onChain={() => changeView('map')} onSource={openSource} onReview={action => { setReviewError(''); setReviewAction(action) }} /></> : <div className="detail-placeholder"><p>Select an assumption to see its evidence.</p></div>}</div>
              } />}
            </> : view === 'map' ? <div className="map-column">{chainFailed && <div className="alert alert-error" role="alert"><span>Dependency states could not be loaded. The map shows recorded decisions only.</span><Button variant="outline" size="sm" onClick={() => { const id = analysis.id; setChainFailed(false); fetchChain(id, map => { if (isCurrent(id)) setChainMap(map) }, () => { if (isCurrent(id)) setChainFailed(true) }) }}>Retry</Button></div>}<AreaBar map={areaMap} value={area} onChange={setArea} /><AssumptionMap onSource={openSource} scope={inArea} areas={areaOf} findings={findings} map={chainMap} selectedId={selectedId} reviewer={reviewer} busy={linkBusy} error={linkError} onSelect={selectMapFinding} onReview={(action, id) => { setSelectedId(id); setReviewError(''); setReviewAction(action) }} onOpen={openFinding} onLink={editLink} /></div> : view === 'graph' ? <TraceabilityView mode={graphMode} onModeChange={setGraphMode} narrow={narrow} analysis={analysis} selectedFindingId={selectedId} onFinding={selectGraphFinding} onSource={openSource} /> : view === 'coverage' ? <CoverageMatrix analysis={analysis} onFinding={openFinding} onSource={openSource} /> : view === 'repository' ? <RepositoryBrowser smells={smells} analysis={analysis} {...source} onSelect={(path, line) => setSource({ path, line, endLine: line, highlight: false })} onBack={selected ? () => openFinding(selected.id) : undefined} backLabel={selected ? `ASM-${String(findings.indexOf(selected) + 1).padStart(3, '0')}` : undefined} /> : <div className="activity-list">
              <div className="activity-overview">
                <div>
                  <h2>Review progress</h2>
                  <p>{findings.length - pending} of {findings.length} assumptions decided</p>
                  <div className="decision-meter" aria-hidden="true">
                    {findings.map(f => <i key={f.id} className={`meter-${f.status}`} />)}
                  </div>
                </div>
                {(['approved', 'rejected', 'clarify', 'pending'] as const).map(status =>
                  <button key={status} onClick={() => {
                    setArea('all')
                    setComparing(false)
                    setFilters({ ...initialFilters, status })
                    setMobileDetail(false)
                    setView('pool')
                  }}>
                    <strong>{findings.filter(f => f.status === status).length}</strong>
                    <Status status={status} />
                  </button>)}
              </div>
              {activity.length > 0 && <AgreementPanel analysis={analysis} onFinding={openFinding} />}
              <div className="view-context"><span><strong>Decisions</strong> {activity.length}</span><span>Names are self-reported</span></div>
              {activity.length ? activity.map(d => <article className="activity-entry" key={d.id}>
                <div>
                  <div><strong>{d.reviewer}</strong><Status status={d.action} />
                    <time dateTime={d.created_at} title={absoluteTime(d.created_at)}>{relativeTime(d.created_at)}</time>
                  </div>
                  <button className="text-button" onClick={() => openFinding(d.finding.id)}>{d.finding.title}</button>
                  <p>{d.note}</p>
                </div>
              </article>) : <div className="detail-placeholder">
                <History size={28} /><h2>No decisions yet</h2>
                <p>Decisions you record on assumptions appear here.</p>
                <Button variant="outline" onClick={() => setView('pool')}>Go to assumptions</Button>
              </div>}
            </div>}
          </section>
        </> : <div className="welcome"><h2>Review the assumptions behind AI-generated code</h2><p>TrustLens finds places where generated specs, code or tests made a decision your requirements never asked for. You decide whether each one is acceptable.</p><ol className="welcome-steps"><li>Start a review of the demo, a public GitHub repo, or a local repository.</li><li>Read each assumption with its source evidence.</li><li>Approve, reject, or ask for clarification. Every decision is logged.</li></ol><div className="welcome-actions"><Button onClick={() => { void run({ source: 'demo', repository_url: '', branch: 'main', scope: '', max_files: 30 }).catch(e => setError(message(e))) }} disabled={busy}><FlaskConical size={16} />Explore the demo</Button><Button variant="outline" onClick={() => setRepoOpen(true)} disabled={busy}>Review a repository</Button></div><p className="small muted">Nothing has been analyzed yet. Read-only: repository code is never executed.</p></div>}
        {busy && !repoOpen && <div className="working-indicator" role="status"><LoaderCircle size={17} className="spin" />Loading review…</div>}
      </main>
    </div>
    <RepositoryDialog open={repoOpen} onOpenChange={setRepoOpen} onRun={run} busy={busy} />
    {selected && <ReviewDialog key={`${selected.id}-${reviewAction}`} action={reviewAction} finding={selected} onClose={() => setReviewAction(null)} onSubmit={saveDecision} busy={saving} error={reviewError} defaultReviewer={reviewer} />}
    {selected && <CarryOverDialog key={`carry-${selected.id}-${carryOpen}`} open={carryOpen} entry={activeHistory(selected, historyOf.get(selected.id))} finding={selected} busy={saving} error={carryError} defaultReviewer={reviewer} onClose={() => setCarryOpen(false)} onSubmit={(name, note) => void acceptPrior(name, note)} />}
    {analysis && <Dialog open={sourcePreview} onOpenChange={setSourcePreview} title="Source evidence" description={`Stored snapshot ${analysis.snapshot.revision.slice(0, 12)}. Cited lines are highlighted.`} wide><div className="source-preview-actions"><Button variant="outline" size="sm" onClick={() => { setSourcePreview(false); setView('repository') }}>Open repository explorer</Button></div><RepositoryBrowser smells={smells} analysis={analysis} {...source} onSelect={(path, line) => setSource({ path, line, endLine: line, highlight: false })} /></Dialog>}
    <ShortcutSheet open={shortcutsOpen} onOpenChange={setShortcutsOpen} />
    <Toaster />
  </div>
}

/** History is advisory; failures never block reviewing. */
function loadHistory(id: string) { return Promise.resolve().then(() => api.history(id)).then(h => h ?? null, () => null) }
function loadAreas(id: string) { return Promise.resolve().then(() => api.areas(id)).then(map => map ?? null, () => null) }
/** Wording hints are optional; failures never block reviewing. */
function loadSmells(id: string) { return Promise.resolve().then(() => api.requirementSmells(id)).then(report => report?.smells ?? [], () => []) }
/** Deep links such as `?view=map` or `?view=graph&mode=overview` open a view directly. */
function linkedView(): { view: View; mode: GraphMode } {
  const query = new URLSearchParams(window.location.search), view = query.get('view') as View
  return { view: views.some(v => v.id === view) ? view : 'pool', mode: query.get('mode') === 'overview' ? 'overview' : 'focused' }
}
/** The map is an optional view; failures never block reviewing. */
function fetchChain(id: string, onLoad: (map: ChainMap | null) => void, onError: () => void) { void Promise.resolve().then(() => api.assumptionMap(id)).then(map => onLoad(map ?? null), onError) }
function loadChain(id: string) { return Promise.resolve().then(() => api.assumptionMap(id)).then(map => map ?? null, () => null) }
function findingRow(list: HTMLElement | null, id: string) { return [...(list?.querySelectorAll<HTMLElement>('[data-finding]') ?? [])].find(row => row.dataset.finding === id) }
function message(error: unknown) { return error instanceof Error ? error.message : 'Something went wrong. Please try again.' }
const flagged = new Set(['blocked', 'covered', 'invalidated'])
function FindingRow({ finding: f, index, chain, history, area, selected, onClick }: { finding: Finding; index: number; chain?: AssumptionState; history?: FindingHistory; area?: string; selected: boolean; onClick: () => void }) {
  return <button data-finding={f.id} className="finding-row" onClick={onClick} aria-pressed={selected}><div className="row-l1"><span className="finding-id" title={`Assumption ASM-${String(index).padStart(3, '0')}`}>Assumption {String(index).padStart(2, '0')}</span><h3 title={f.title}>{f.title}</h3></div><p>{f.rationale.split(/(?<=[.!?])\s+(?=[A-Z])/, 1)[0]}</p><div className="row-meta"><Severity severity={f.severity} /><Status status={f.status} />{chain && flagged.has(chain.state) && <span className={`chain-pill chain-pill-${chain.state}`}>{chainLabel[chain.state]}</span>}<HistoryTag entry={history} /><span className="row-area">{area ?? f.category}</span><span title={f.affected_artifacts.join(', ')}><FileCode2 size={14} />{f.affected_artifacts.length} {f.affected_artifacts.length === 1 ? 'file' : 'files'}</span></div></button>
}
