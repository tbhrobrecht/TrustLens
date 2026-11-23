import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react'
import { Focus, LoaderCircle, Maximize2, PanelRight, RotateCcw, SlidersHorizontal, X, ZoomIn, ZoomOut } from 'lucide-react'
import { api, type Analysis, type GraphEdge, type KnowledgeGraph, type PropagationReport, type TraversalResult } from '../api'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { GraphCanvas, kindLabels, type GraphCanvasHandle, type GraphSelection } from './GraphCanvas'
import { GraphInspector, type InspectorTab } from './GraphInspector'
import { layoutGraph } from '../lib/graph-layout'
import { defaultOverviewFilters, overviewSearchIndex, relatedFindings, selectOverview, type GraphMode, type OverviewFilters } from '../lib/graph-overview'

type GraphRequests = { analysis: Analysis; graph: Promise<KnowledgeGraph>; reports: Map<string, Promise<PropagationReport>> }

export function TraceabilityView({ analysis, selectedFindingId, onFinding, onSource, narrow = false, mode: controlledMode, onModeChange }: { analysis: Analysis; selectedFindingId: string; onFinding: (id: string) => void; onSource: (path: string, line: number, endLine?: number) => void; narrow?: boolean; mode?: GraphMode; onModeChange?: (mode: GraphMode) => void }) {
  const [localMode, setLocalMode] = useState<GraphMode>('focused')
  const mode = controlledMode ?? localMode, overview = mode === 'overview'
  const [overviewFilters, setOverviewFilters] = useState(defaultOverviewFilters)
  const [overviewEdgeKind, setOverviewEdgeKind] = useState<GraphEdge['kind'] | 'all'>('all')
  const [storedGraph, setGraph] = useState<KnowledgeGraph | null>(null)
  const graph = storedGraph?.analysis_id === analysis.id ? storedGraph : null
  const [report, setReport] = useState<PropagationReport | null>(null)
  const [selection, setSelection] = useState<GraphSelection>(null)
  const [query, setQuery] = useState<TraversalResult | null>(null)
  const [queryBusy, setQueryBusy] = useState(false)
  const [includeProposed, setIncludeProposed] = useState(false)
  const [edgeKind, setEdgeKind] = useState<GraphEdge['kind'] | 'all'>('all')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [loadedContext, setLoadedContext] = useState('')
  const [zoom, setZoom] = useState(1)
  const [retry, setRetry] = useState(0)
  const [inspectorOpen, setInspectorOpen] = useState(false)
  const [controlsOpen, setControlsOpen] = useState(false)
  const [tab, setTab] = useState<InspectorTab>('details')
  const [inspectorWidth, setInspectorWidth] = useState(() => {
    try { const value = Number(localStorage.getItem('trustlens.graphInspectorWidth')); return value >= 240 && value <= 520 ? value : 320 } catch { return 320 }
  })
  const requests = useRef<GraphRequests | null>(null)
  const rememberedSelections = useRef(new Map<string, GraphSelection>())
  const lastAnalysis = useRef('')
  const loadedFinding = useRef('')
  const queryGeneration = useRef(0)
  const canvas = useRef<GraphCanvasHandle>(null)
  const focusFinding = useRef('')
  const inspector = useRef<HTMLElement>(null)
  const inspectorButton = useRef<HTMLButtonElement>(null)
  const focusInspector = useRef(false)
  const resizing = useRef(false)
  const findingId = selectedFindingId || analysis.findings[0]?.id || ''
  const contextKey = overview ? `${analysis.id}:overview` : `${analysis.id}:focused:${findingId}:${includeProposed}`
  function changeMode(next: GraphMode) {
    rememberedSelections.current.set(contextKey, selection)
    setLocalMode(next); onModeChange?.(next)
  }

  useEffect(() => {
    let active = true
    setLoading(true); setError(''); setQuery(null); setQueryBusy(false)
    if (lastAnalysis.current !== analysis.id) { setGraph(null); setReport(null); setSelection(null); setOverviewFilters(defaultOverviewFilters); setOverviewEdgeKind('all'); setEdgeKind('all'); focusFinding.current = ''; rememberedSelections.current.clear(); lastAnalysis.current = analysis.id }
    async function load() {
      try {
        if (requests.current?.analysis !== analysis) {
          const fresh: GraphRequests = { analysis, graph: api.graph(analysis.id), reports: new Map() }
          fresh.graph = fresh.graph.catch(reason => { if (requests.current === fresh) requests.current = null; throw reason })
          requests.current = fresh
        }
        const cache = requests.current
        const key = `${findingId}:${includeProposed}`
        if (!overview && findingId && !cache.reports.has(key)) cache.reports.set(key, api.propagation(analysis.id, findingId, includeProposed).catch(reason => { cache.reports.delete(key); throw reason }))
        const [data, propagation] = await Promise.all([cache.graph, !overview && findingId ? cache.reports.get(key)! : Promise.resolve(null)])
        if (!active) return
        setGraph(data); setReport(propagation); setLoadedContext(contextKey)
        const saved = rememberedSelections.current.get(contextKey)
        const sameFinding = loadedFinding.current === `${analysis.id}:${mode}:${findingId}`
        const exists = (item: GraphSelection) => !!item && (item.kind === 'node' ? data.nodes.some(node => node.id === item.id) : data.edges.some(edge => edge.id === item.id))
        setSelection(previous => focusFinding.current === findingId && propagation ? { kind: 'node', id: propagation.assumption_node_id } : exists(saved ?? null) ? saved! : sameFinding && exists(previous) ? previous : propagation && data.nodes.some(node => node.id === propagation.assumption_node_id) ? { kind: 'node', id: propagation.assumption_node_id } : null)
        loadedFinding.current = `${analysis.id}:${mode}:${findingId}`
      } catch (reason) { if (active) { setReport(null); setError(reason instanceof Error ? reason.message : 'Could not load graph') } }
      finally { if (active) setLoading(false) }
    }
    void load()
    return () => { active = false; queryGeneration.current++ }
  }, [analysis, overview ? '' : findingId, includeProposed, retry, contextKey, overview, mode])

  useEffect(() => {
    if (!loading && !overview && focusFinding.current === findingId && selection?.kind === 'node' && selection.id === report?.assumption_node_id) {
      canvas.current?.focusSelection(); focusFinding.current = ''
    }
  }, [loading, overview, findingId, selection, report])

  useEffect(() => {
    if (focusInspector.current && inspectorOpen && !narrow && !loading) {
      inspector.current?.querySelector<HTMLButtonElement>('[role="tab"][aria-selected="true"]')?.focus({ preventScroll: true })
      focusInspector.current = false
    }
  }, [inspectorOpen, tab, narrow, loading])

  const nodes = useMemo(() => new Map(graph?.nodes.map(node => [node.id, node]) ?? []), [graph])
  const edges = useMemo(() => new Map(graph?.edges.map(edge => [edge.id, edge]) ?? []), [graph])
  // Positions belong to the snapshot. Changing focus or a display filter does not
  // reorder surviving nodes or rerun the layout during pan/zoom/panel operations.
  const focusedLayout = useMemo(() => layoutGraph(graph?.nodes.filter(node => node.kind !== 'Evidence') ?? [], graph?.edges.filter(edge => edge.kind !== 'SUPPORTS') ?? []), [graph])
  const overviewLayout = useMemo(() => layoutGraph(graph?.nodes ?? [], graph?.edges ?? [], true), [graph])
  const layout = overview ? overviewLayout : focusedLayout
  const searchIndex = useMemo(() => graph ? overviewSearchIndex(graph) : new Map<string, string>(), [graph])
  const focused = useMemo(() => {
    if (!graph) return { nodes: [], edges: [] }
    const ids = new Set<string>(report ? [report.assumption_node_id, ...report.paths.flatMap(path => path.node_ids)] : graph.nodes.filter(node => node.kind !== 'Evidence' && node.attributes.structure_kind === 'file').map(node => node.id))
    if (!report) for (const edge of graph.edges) {
      if (['IMPLEMENTS', 'TESTS'].includes(edge.kind) && (includeProposed || edge.provenance !== 'llm_proposed')) { ids.add(edge.source); ids.add(edge.target) }
    }
    for (const edge of graph.edges) {
      if ((edge.source === report?.assumption_node_id || edge.target === report?.assumption_node_id) && edge.kind !== 'SUPPORTS' && (includeProposed || edge.provenance !== 'llm_proposed')) { ids.add(edge.source); ids.add(edge.target) }
    }
    return { nodes: graph.nodes.filter(node => ids.has(node.id) && node.kind !== 'Evidence'), edges: graph.edges.filter(edge => ids.has(edge.source) && ids.has(edge.target) && nodes.get(edge.source)?.kind !== 'Evidence' && nodes.get(edge.target)?.kind !== 'Evidence' && edge.kind !== 'SUPPORTS' && (includeProposed || edge.provenance !== 'llm_proposed')) }
  }, [graph, report, includeProposed, nodes])
  const global = useMemo(() => graph ? selectOverview(graph, overviewFilters, overviewEdgeKind, searchIndex) : { nodes: [], edges: [] }, [graph, overviewFilters, overviewEdgeKind, searchIndex])
  const displayedNodes = overview ? global.nodes : focused.nodes
  const displayedEdges = useMemo(() => overview ? global.edges : focused.edges.filter(edge => edgeKind === 'all' || edge.kind === edgeKind), [overview, global, focused, edgeKind])
  const edgeKinds = useMemo(() => [...new Set(graph?.edges.filter(edge => overview || edge.kind !== 'SUPPORTS').map(edge => edge.kind))].sort(), [graph, overview])
  const associatedFindings = useMemo(() => graph ? relatedFindings(graph, selection).flatMap(id => analysis.findings.filter(finding => finding.id === id)) : [], [graph, selection, analysis])
  const selectedNode = selection?.kind === 'node' ? nodes.get(selection.id) ?? null : null
  const selectedEdge = selection?.kind === 'edge' ? edges.get(selection.id) ?? null : null
  const hiddenSelection = !!selection && (selection.kind === 'node' ? !displayedNodes.some(node => node.id === selection.id) : !displayedEdges.some(edge => edge.id === selection.id))
  function openFocused(id: string) { focusFinding.current = id; onFinding(id); changeMode('focused'); setTab('details') }

  function choose(next: NonNullable<GraphSelection>) {
    queryGeneration.current++; setQueryBusy(false); setQuery(null); setSelection(next)
    rememberedSelections.current.set(contextKey, next)
    focusInspector.current = false; setTab('details'); setInspectorOpen(true)
  }
  function openTab(next: InspectorTab) { focusInspector.current = true; setTab(next); setInspectorOpen(true) }
  function closeInspector() { setInspectorOpen(false); inspectorButton.current?.focus({ preventScroll: true }) }
  async function runQuery(direction: 'upstream' | 'downstream') {
    if (!selectedNode || loading) return
    const generation = ++queryGeneration.current
    setQueryBusy(true); setError('')
    try { const result = await api.traverse(analysis.id, selectedNode.id, direction, includeProposed); if (generation === queryGeneration.current) setQuery(result) }
    catch (reason) { if (generation === queryGeneration.current) setError(reason instanceof Error ? reason.message : 'Traversal failed') }
    finally { if (generation === queryGeneration.current) setQueryBusy(false) }
  }
  function resize(value: number) {
    const next = Math.round(Math.min(520, Math.max(240, value)))
    setInspectorWidth(next)
    try { localStorage.setItem('trustlens.graphInspectorWidth', String(next)) } catch { /* Optional layout preference. */ }
  }
  const inspectorContents = graph && <GraphInspector tab={tab} onTab={setTab} graph={graph} report={overview ? null : report} overview={overview} focusFindings={associatedFindings} onFocusFinding={openFocused} onEdge={edge => choose({ kind: 'edge', id: edge.id })} selectedNode={selectedNode} selectedEdge={selectedEdge} query={query} queryBusy={queryBusy} includeProposed={includeProposed} hiddenSelection={hiddenSelection} onQuery={direction => void runQuery(direction)} onNode={node => choose({ kind: 'node', id: node.id })} onSource={onSource} />
  const zoomPercent = zoom < .01 ? (zoom * 100).toFixed(1) : String(Math.round(zoom * 100))
  const activeEdgeKind = overview ? overviewEdgeKind : edgeKind
  const overviewControls = overview && <>
    <label>Node type<select aria-label="Filter overview node type" value={overviewFilters.nodeKind} onChange={event => setOverviewFilters(current => ({ ...current, nodeKind: event.target.value as OverviewFilters['nodeKind'] }))}><option value="all">All node types</option>{Object.entries(kindLabels).map(([kind, label]) => <option key={kind} value={kind}>{label}</option>)}</select></label>
    <label>Relationship certainty<select aria-label="Filter overview relationship certainty" value={overviewFilters.provenance} onChange={event => setOverviewFilters(current => ({ ...current, provenance: event.target.value as OverviewFilters['provenance'] }))}><option value="all">All persisted links</option><option value="observed">Observed</option><option value="hypothesis">Hypothesized</option><option value="human_confirmed">Human confirmed</option><option value="llm_proposed">LLM proposed</option></select></label>
    <Button variant="outline" onClick={() => { setOverviewFilters(defaultOverviewFilters); setOverviewEdgeKind('all') }}>Clear overview filters</Button>
    <p className="small muted">Filters show matching nodes and links whose endpoints both match. Isolated nodes remain visible. Filtering does not change traversal policy. Fit explicitly reframes matching content.</p>
  </>
  const relationshipControls = <>
    <label className="graph-kind-filter"><span className={narrow ? undefined : 'visually-hidden'}>Displayed relationships</span><select aria-label="Filter displayed relationships" title="Canvas display filter only; impact and traversal use the provenance policy" value={activeEdgeKind} onChange={event => (overview ? setOverviewEdgeKind : setEdgeKind)(event.target.value as typeof edgeKind)}><option value="all">All relationships</option>{edgeKinds.map(kind => <option key={kind} value={kind}>{kind.replaceAll('_', ' ').toLowerCase()}</option>)}</select></label>
    <label className="proposed-toggle" title={overview ? 'Overview displays all persisted links by default. This checkbox changes graph queries only.' : undefined}><input type="checkbox" aria-label={overview ? 'Include LLM-proposed links in graph queries' : 'Include LLM-proposed links'} checked={includeProposed} onChange={event => setIncludeProposed(event.target.checked)} />{overview ? 'LLM proposals in queries' : 'LLM-proposed links'}</label>
  </>

  return <section className="traceability-view" aria-label="Traceability graph" onKeyDown={event => { if (event.key === 'Escape' && inspectorOpen && !narrow && !controlsOpen && !event.defaultPrevented) { event.preventDefault(); closeInspector() } }}>
    <div className="graph-toolbar" role="group" aria-label="Graph exploration controls">
      <div className="graph-mode" role="group" aria-label="Graph mode"><Button size="sm" variant={overview ? 'outline' : 'default'} aria-pressed={!overview} onClick={() => changeMode('focused')}>Focused</Button><Button size="sm" variant={overview ? 'default' : 'outline'} aria-pressed={overview} onClick={() => changeMode('overview')}>Overview</Button></div>
      {overview ? <label className="graph-assumption"><span className="visually-hidden">Search overview nodes</span><input type="search" aria-label="Search overview nodes" placeholder="Find nodes or source paths..." value={overviewFilters.search} onChange={event => setOverviewFilters(current => ({ ...current, search: event.target.value }))} /></label> : <label className="graph-assumption"><span className="visually-hidden">Assumption</span><select aria-label="Graph assumption" title={analysis.findings.find(finding => finding.id === findingId)?.title ?? 'Graph assumption'} value={findingId} onChange={event => onFinding(event.target.value)} disabled={!analysis.findings.length}>{!analysis.findings.length && <option value="">No candidate assumptions</option>}{analysis.findings.map(finding => <option key={finding.id} value={finding.id}>{finding.title}</option>)}</select></label>}
      {!narrow && relationshipControls}
      {graph && <span className="graph-count" role="status" aria-label={`${graph.nodes.length} persisted nodes · ${graph.edges.length} relationships`} title={`${displayedNodes.length}/${graph.nodes.length} nodes · ${displayedEdges.length}/${graph.edges.length} links shown. ${overview ? 'All persisted records in this review; filters affect display only.' : 'Evidence nodes are inspected in the side panel.'}`}>{narrow ? `${displayedNodes.length} nodes · ${displayedEdges.length} links` : `${displayedNodes.length}/${graph.nodes.length} nodes · ${displayedEdges.length}/${graph.edges.length} links`}</span>}
      <div className="graph-navigation"><Button variant="ghost" size="icon" aria-label="Zoom out" disabled={!graph || loading || zoom <= .001} onClick={() => canvas.current?.zoom(1 / 1.2)}><ZoomOut size={16} /></Button><span className="zoom-value" aria-label={`Graph zoom ${zoomPercent} percent`}>{zoomPercent}%</span><Button variant="ghost" size="icon" aria-label="Zoom in" disabled={!graph || loading || zoom >= 2} onClick={() => canvas.current?.zoom(1.2)}><ZoomIn size={16} /></Button>
        <Button variant="outline" size={narrow ? 'icon' : 'sm'} aria-label="Fit graph to view" title="Fit graph to view" disabled={!displayedNodes.length || loading} onClick={() => canvas.current?.fit()}><Maximize2 size={14} />{!narrow && 'Fit'}</Button>{!narrow && <><Button variant="ghost" size="sm" aria-label="Reset graph view" disabled={!graph || loading} onClick={() => canvas.current?.reset()}><RotateCcw size={14} />Reset</Button><Button variant="ghost" size="sm" aria-label="Focus selected graph item" disabled={!selection || hiddenSelection || loading} onClick={() => canvas.current?.focusSelection()}><Focus size={14} />Focus</Button></>}
      </div>
      <div className="graph-panel-actions"><Button ref={inspectorButton} variant="outline" size={narrow ? 'icon' : 'sm'} aria-label="Toggle graph inspector" title={`Inspector: details, impact and notes${graph?.warnings.length ? ` (${graph.warnings.length} notes)` : ''}`} aria-expanded={inspectorOpen} aria-controls={narrow ? undefined : 'graph-inspector'} disabled={!graph} onClick={() => inspectorOpen ? closeInspector() : openTab(tab)}><PanelRight size={15} />{!narrow && 'Inspector'}</Button>{(narrow || overview) && <Button variant="outline" size="icon" aria-label="More graph controls" title="Relationship filters, reset and focus" onClick={() => setControlsOpen(true)}><SlidersHorizontal size={16} /></Button>}{!narrow && <><Button variant="ghost" size="sm" aria-label="Show graph impact" disabled={!graph} onClick={() => openTab('impact')}>Impact{report?.promotions.length ? ` (${report.promotions.length})` : ''}</Button><Button variant="ghost" size="sm" className={graph?.warnings.length ? 'warning-indicator' : undefined} aria-label="Show graph notes" title={graph?.warnings[0]} disabled={!graph} onClick={() => openTab('notes')}>Notes{graph?.warnings.length ? ` (${graph.warnings.length})` : ''}</Button></>}</div>
      {loading && <span className="graph-loading" role="status"><LoaderCircle size={14} className="spin" />{graph ? 'Updating provenance…' : 'Loading persisted provenance…'}</span>}
    </div>
    {error && <div role="alert" className="alert alert-error"><span>{error}</span><Button variant="outline" size="sm" onClick={() => { requests.current = null; setRetry(value => value + 1) }}>Retry graph</Button></div>}
    <div className={`graph-workspace ${inspectorOpen && !narrow && graph ? 'inspector-open' : ''}`} style={{ '--graph-inspector-width': `${inspectorWidth}px` } as CSSProperties}>
      <div className="graph-main">{graph ? <GraphCanvas ref={canvas} nodes={displayedNodes} overview={overview} viewKey={mode} edges={displayedEdges} layout={layout} selection={selection} resetKey={analysis.id} busy={loading || loadedContext !== contextKey} onSelect={choose} onScale={setZoom} /> : <div className="detail-placeholder"><p>{loading ? 'Preparing graph workspace…' : 'Provenance could not be loaded. Retry the graph request.'}</p></div>}
        <div className="graph-legend"><span><i />Observed / human event</span><span><i className="dashed" />Hypothesis</span><span><i className="dotted" />LLM proposed</span><span><i className="authorized" />Human approval</span>{overview && <span>Source circle to target arrow; hover links for endpoints. Selected review only; citation is not proof.</span>}<span className="gesture-hint">Drag to pan · Ctrl+wheel to zoom</span></div>
      </div>
      {inspectorOpen && !narrow && graph && <div className="graph-panel-resizer" role="separator" aria-label="Resize graph inspector" aria-orientation="vertical" aria-valuemin={240} aria-valuemax={520} aria-valuenow={inspectorWidth} aria-valuetext={`Preferred inspector width ${inspectorWidth} pixels`} tabIndex={0} title="Drag or use Left/Right to resize; Home/End set limits" onDoubleClick={() => resize(320)} onKeyDown={event => {
        const next = event.key === 'ArrowLeft' ? inspectorWidth + 16 : event.key === 'ArrowRight' ? inspectorWidth - 16 : event.key === 'Home' ? 240 : event.key === 'End' ? 520 : null
        if (next !== null) { event.preventDefault(); resize(next) }
      }} onPointerDown={event => { if (event.button !== 0 || !event.currentTarget.setPointerCapture) return; resizing.current = true; event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.focus(); event.preventDefault() }} onPointerMove={event => { if (resizing.current) resize(event.currentTarget.parentElement!.getBoundingClientRect().right - event.clientX) }} onPointerUp={event => { resizing.current = false; if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }} onPointerCancel={() => { resizing.current = false }} onLostPointerCapture={() => { resizing.current = false }} />}
      {!narrow && <aside ref={inspector} className="graph-inspector" id="graph-inspector" aria-label="Graph inspector" hidden={!inspectorOpen || !graph}><div className="graph-inspector-heading"><strong>Graph inspector</strong><Button variant="ghost" size="icon" aria-label="Close graph inspector" onClick={closeInspector}><X size={16} /></Button></div><div className="graph-inspector-content" inert={loading}>{inspectorContents}</div></aside>}
    </div>
    {narrow && <Dialog open={inspectorOpen && !!graph} onOpenChange={open => open ? setInspectorOpen(true) : closeInspector()} title="Graph inspector" description="Inspect provenance and potential impact without changing the canvas view."><div className="graph-inspector-content" inert={loading}>{inspectorContents}</div></Dialog>}
    {<Dialog open={controlsOpen} onOpenChange={setControlsOpen} title="Graph controls" description="Display filters do not change the selected provenance policy or verify hypotheses."><div className="graph-controls-form">{(narrow || !overview) && relationshipControls}{overviewControls}</div><div className="graph-query-actions"><Button variant="outline" disabled={!graph || loading} onClick={() => { canvas.current?.reset(); setControlsOpen(false) }}>Reset graph view</Button><Button variant="outline" disabled={!selection || hiddenSelection || loading} onClick={() => { canvas.current?.focusSelection(); setControlsOpen(false) }}>Focus selected graph item</Button><Button onClick={() => setControlsOpen(false)}>Done</Button></div></Dialog>}
  </section>
}
