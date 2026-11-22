import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { ArrowDownLeft, ArrowUpRight, ChevronRight, FileCode2, LoaderCircle, Network, ShieldQuestion, ZoomIn, ZoomOut } from 'lucide-react'
import { api, type Analysis, type GraphEdge, type GraphNode, type KnowledgeGraph, type NodeKind, type PropagationReport, type TraversalResult } from '../api'
import { statusLabel } from './FindingDetail'
import { Button } from './ui/button'

const columns: Record<NodeKind, number> = { Requirement: 0, Assumption: 1, SpecificationElement: 2, CodeArtifact: 3, TestArtifact: 4, DocumentationArtifact: 4, Evidence: 5, HumanDecision: 5, VerificationResult: 5 }
const kindLabels: Record<NodeKind, string> = { Requirement: 'Requirement', Assumption: 'Assumption', SpecificationElement: 'Specification', CodeArtifact: 'Code', TestArtifact: 'Test', DocumentationArtifact: 'Documentation', Evidence: 'Evidence', HumanDecision: 'Human decision', VerificationResult: 'Verification' }

export function TraceabilityView({ analysis, selectedFindingId, onFinding, onSource }: { analysis: Analysis; selectedFindingId: string; onFinding: (id: string) => void; onSource: (path: string, line: number) => void }) {
  const [graph, setGraph] = useState<KnowledgeGraph | null>(null)
  const [report, setReport] = useState<PropagationReport | null>(null)
  const [selection, setSelection] = useState<{ kind: 'node' | 'edge'; id: string } | null>(null)
  const [query, setQuery] = useState<TraversalResult | null>(null)
  const [queryBusy, setQueryBusy] = useState(false)
  const [includeProposed, setIncludeProposed] = useState(false)
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(true)
  const [zoom, setZoom] = useState(1)
  const [retry, setRetry] = useState(0)
  const graphRequest = useRef<{ analysis: Analysis; request: Promise<KnowledgeGraph> } | null>(null)
  const queryGeneration = useRef(0)
  const marker = useId().replace(/:/g, '')
  const findingId = selectedFindingId || analysis.findings[0]?.id || ''

  useEffect(() => {
    let active = true
    setLoading(true); setError(''); setGraph(null); setReport(null); setSelection(null); setQuery(null); setQueryBusy(false)
    async function load() {
      try {
        if (graphRequest.current?.analysis !== analysis) graphRequest.current = { analysis, request: api.graph(analysis.id) }
        const [data, propagation] = await Promise.all([graphRequest.current.request, findingId ? api.propagation(analysis.id, findingId, includeProposed) : Promise.resolve(null)])
        if (active) { setGraph(data); setReport(propagation); setSelection(propagation ? { kind: 'node', id: propagation.assumption_node_id } : null) }
      } catch (e) { if (active) { graphRequest.current = null; setError(e instanceof Error ? e.message : 'Could not load graph') } }
      finally { if (active) setLoading(false) }
    }
    void load()
    return () => { active = false; queryGeneration.current++ }
  }, [analysis, findingId, includeProposed, retry])

  const nodes = useMemo(() => new Map(graph?.nodes.map(n => [n.id, n]) ?? []), [graph])
  const edges = useMemo(() => new Map(graph?.edges.map(e => [e.id, e]) ?? []), [graph])
  const focused = useMemo(() => {
    if (!graph) return { nodes: [], edges: [] }
    const ids = new Set<string>(report ? [report.assumption_node_id, ...report.paths.flatMap(p => p.node_ids)] : graph.nodes.filter(n => n.kind !== 'Evidence' && n.attributes.structure_kind === 'file').map(n => n.id))
    if (!report) {
      for (const edge of graph.edges) {
        if (['IMPLEMENTS', 'TESTS'].includes(edge.kind) && (includeProposed || edge.provenance !== 'llm_proposed')) { ids.add(edge.source); ids.add(edge.target) }
      }
    }
    // Include origins and explicit human decisions; evidence is inspected in the
    // side panel instead of making the canvas a dense star of citation nodes.
    for (const edge of graph.edges) {
      if ((edge.source === report?.assumption_node_id || edge.target === report?.assumption_node_id) && edge.kind !== 'SUPPORTS' && (includeProposed || edge.provenance !== 'llm_proposed')) {
        ids.add(edge.source); ids.add(edge.target)
      }
    }
    return { nodes: graph.nodes.filter(n => ids.has(n.id) && n.kind !== 'Evidence'), edges: graph.edges.filter(e => ids.has(e.source) && ids.has(e.target) && e.kind !== 'SUPPORTS' && (includeProposed || e.provenance !== 'llm_proposed')) }
  }, [graph, report, includeProposed])
  const layout = useMemo(() => {
    const used = new Map<number, number>()
    const positions = new Map<string, { x: number; y: number }>()
    for (const node of [...focused.nodes].sort((a, b) => columns[a.kind] - columns[b.kind] || a.label.localeCompare(b.label))) {
      const col = columns[node.kind], row = used.get(col) ?? 0
      positions.set(node.id, { x: 30 + col * 250, y: 56 + row * 150 })
      used.set(col, row + 1)
    }
    return { positions, width: Math.max(800, ...[...positions.values()].map(p => p.x + 240)), height: Math.max(290, ...[...positions.values()].map(p => p.y + 145)) }
  }, [focused])
  const selectedNode = selection?.kind === 'node' ? nodes.get(selection.id) : null
  const selectedEdge = selection?.kind === 'edge' ? edges.get(selection.id) : null
  const evidenceIds = selectedEdge?.evidence_ids ?? (selectedNode ? [...new Set(graph?.edges.filter(e => e.source === selectedNode.id || e.target === selectedNode.id).flatMap(e => e.evidence_ids))] : [])

  async function runQuery(direction: 'upstream' | 'downstream') {
    if (!selectedNode) return
    const generation = ++queryGeneration.current
    setQueryBusy(true); setError('')
    try { const result = await api.traverse(analysis.id, selectedNode.id, direction, includeProposed); if (generation === queryGeneration.current) setQuery(result) }
    catch (e) { if (generation === queryGeneration.current) setError(e instanceof Error ? e.message : 'Traversal failed') }
    finally { if (generation === queryGeneration.current) setQueryBusy(false) }
  }
  function selectNode(node: GraphNode) { queryGeneration.current++; setQueryBusy(false); setSelection({ kind: 'node', id: node.id }); setQuery(null) }

  return <section className="traceability-view" aria-label="Traceability graph">
    <div className="graph-toolbar"><label>Assumption<select aria-label="Graph assumption" value={findingId} onChange={e => onFinding(e.target.value)} disabled={!analysis.findings.length}>{!analysis.findings.length && <option value="">No candidate assumptions</option>}{analysis.findings.map(f => <option key={f.id} value={f.id}>{f.title}</option>)}</select></label><label className="proposed-toggle"><input type="checkbox" checked={includeProposed} onChange={e => setIncludeProposed(e.target.checked)} />Include LLM-proposed links</label></div>
    {error && <div role="alert" className="alert alert-error"><span>{error}</span><Button variant="outline" size="sm" onClick={() => setRetry(v => v + 1)}>Retry graph</Button></div>}
    {loading ? <div className="detail-placeholder" role="status"><LoaderCircle size={24} className="spin" /><p>Loading persisted provenance…</p></div> : graph && <>
      <div className="graph-context"><Network size={15} /><span>{graph.nodes.length} persisted nodes · {graph.edges.length} relationships</span><span className="mono">{graph.revision.slice(0, 12)}</span></div>
      <div className="graph-workspace"><div className="graph-main"><div className="graph-canvas-toolbar"><span>Origin and downstream representations</span><div><Button variant="ghost" size="icon" aria-label="Zoom out" onClick={() => setZoom(v => Math.max(0.4, v - 0.15))}><ZoomOut size={15} /></Button><span>{Math.round(zoom * 100)}%</span><Button variant="ghost" size="icon" aria-label="Zoom in" onClick={() => setZoom(v => Math.min(1.3, v + 0.15))}><ZoomIn size={15} /></Button></div></div><div className="graph-scroll" tabIndex={0} aria-label="Graph canvas; scroll horizontally to explore">
        <div style={{ width: layout.width * zoom, height: layout.height * zoom }}><div className="graph-canvas" style={{ width: layout.width, height: layout.height, transform: `scale(${zoom})` }}>
          <svg width={layout.width} height={layout.height} className="graph-lines" aria-hidden="true"><defs><marker id={marker} markerWidth="8" markerHeight="8" refX="7" refY="4" orient="auto"><path d="M0,0 L8,4 L0,8" fill="#91a3bf" /></marker></defs>{focused.edges.map(edge => { const a = layout.positions.get(edge.source), b = layout.positions.get(edge.target); if (!a || !b) return null; const forward = b.x >= a.x; const x1 = a.x + (forward ? 210 : 0), x2 = b.x + (forward ? 0 : 210); return <path key={edge.id} className={`${edge.verification === 'hypothesis' ? 'uncertain' : ''} ${selectedEdge?.id === edge.id ? 'selected' : ''}`} d={`M ${x1} ${a.y + 53} C ${(x1 + x2) / 2} ${a.y + 53}, ${(x1 + x2) / 2} ${b.y + 53}, ${x2} ${b.y + 53}`} markerEnd={`url(#${marker})`} /> })}</svg>
          {focused.edges.map(edge => { const a = layout.positions.get(edge.source), b = layout.positions.get(edge.target); if (!a || !b) return null; return <button key={edge.id} className={`graph-edge-label ${selectedEdge?.id === edge.id ? 'selected' : ''}`} style={{ left: (a.x + b.x) / 2 + 105, top: (a.y + b.y) / 2 + 51 }} onClick={() => { setSelection({ kind: 'edge', id: edge.id }); setQuery(null) }} aria-label={`Inspect ${edge.kind} relationship: ${nodes.get(edge.source)?.label} to ${nodes.get(edge.target)?.label}`}>{edge.kind.replaceAll('_', ' ').toLowerCase()}</button> })}
          {focused.nodes.map(node => { const position = layout.positions.get(node.id)!; return <button key={node.id} className={`graph-node kind-${node.kind} ${selectedNode?.id === node.id ? 'selected' : ''}`} style={{ left: position.x, top: position.y }} onClick={() => selectNode(node)} aria-label={`Inspect ${kindLabels[node.kind]}: ${node.label}`} aria-pressed={selectedNode?.id === node.id}><span className="graph-node-kind"><i />{kindLabels[node.kind]}{node.attributes.ast_extracted === true && <span>AST</span>}</span><strong>{node.label}</strong><small>{node.review_status ? statusLabel[node.review_status] : node.source ? `${node.source.path}:L${node.source.start_line}` : 'Explicit human event'}</small></button> })}
        </div></div>
      </div><div className="graph-legend"><span><i />Observed syntax / explicit human event</span><span><i className="dashed" />Hypothesized semantic relationship</span></div>
      {report && <div className="propagation-summary"><div className="section-label"><h3>Graph-derived potential impact</h3><span>{report.affected_artifacts.length} files · depth {report.max_depth}</span></div><p>No behavioral experiment was executed. Depth and reach describe the selected graph, not causal certainty.</p>{report.truncated && <p>Traversal limit reached; results are partial.</p>}{report.promotions.length ? report.promotions.map((promotion, i) => <div className="promotion-alert" key={`${promotion.rule}-${i}`}><strong><ShieldQuestion size={14} />Potential assumption promotion</strong><p>{promotion.explanation}</p><div className="propagation-path">{promotion.path.node_ids.map((id, index) => <span key={id}>{index > 0 && <ChevronRight size={12} />}<button onClick={() => { const node = nodes.get(id); if (node) selectNode(node) }}>{kindLabels[nodes.get(id)!.kind]}</button></span>)}</div></div>) : <div className="no-promotion">{report.authorization === 'approved' ? 'Explicit approval recorded; the unresolved-promotion rule does not apply.' : 'No matching promotion pattern in available evidenced relationships. This does not establish absence of promotion.'}</div>}<div className="clarification-question"><strong>Human clarification</strong><p>{report.clarification_question}</p></div></div>}
      </div><aside className="graph-inspector" aria-label="Graph inspector">{selectedNode || selectedEdge ? <>
        <div className="eyebrow">{selectedEdge ? 'RELATIONSHIP' : 'GRAPH NODE'}</div><h3>{selectedNode?.label ?? selectedEdge?.kind.replaceAll('_', ' ')}</h3>
        {selectedNode && <><span className="tag">{kindLabels[selectedNode.kind]}</span>{selectedNode.review_status && <p className={`status status-${selectedNode.review_status}`}>{statusLabel[selectedNode.review_status]}</p>}{selectedNode.kind === 'Assumption' && <p className="inspector-warning">Candidate hypothesis; confidence is not a calibrated probability.</p>}<dl><dt>Associated assumption state</dt><dd>{report ? statusLabel[report.authorization] : 'No assumption selected'}</dd><dt>Confidence</dt><dd>{typeof selectedNode.attributes.confidence === 'number' ? `${selectedNode.attributes.confidence} · uncalibrated` : 'Not assigned'}</dd></dl>{selectedNode.attributes.authorship && <p className="small muted">Authorship: {String(selectedNode.attributes.authorship)}</p>}{selectedNode.source && <button className="source-link" onClick={() => onSource(selectedNode.source!.path, selectedNode.source!.start_line)}><FileCode2 size={13} />{selectedNode.source.path}:L{selectedNode.source.start_line}–{selectedNode.source.end_line}<ArrowUpRight size={12} /></button>}{selectedNode.kind === 'HumanDecision' && <><p>{String(selectedNode.attributes.note)}</p><p className="small muted">{String(selectedNode.attributes.created_at)}</p></>}<div className="graph-query-actions"><Button size="sm" variant="outline" disabled={queryBusy} onClick={() => void runQuery('upstream')}><ArrowDownLeft size={13} />Upstream</Button><Button size="sm" variant="outline" disabled={queryBusy} onClick={() => void runQuery('downstream')}><ArrowUpRight size={13} />Downstream</Button></div></>}
        {selectedEdge && <EdgeInspector edge={selectedEdge} nodes={nodes} />}
        {queryBusy && <p role="status">Querying graph…</p>}{query && <div className="query-results"><h4>{query.direction} paths · {query.paths.length}</h4>{query.truncated && <p>Result is partial.</p>}{!query.paths.length && <p>No reachable nodes under this query policy.</p>}{query.paths.map(path => { const node = nodes.get(path.node_ids.at(-1)!); return node && <button key={node.id} onClick={() => selectNode(node)}>{path.depth} step{path.depth === 1 ? '' : 's'} · {node.label}{path.uncertain && <span>Hypothesized path</span>}</button> })}</div>}
        <h4>Relationship evidence</h4>{evidenceIds.length ? evidenceIds.map(id => { const node = nodes.get(id); if (!node?.source) return null; return <div className="graph-evidence" key={id}><button className="source-link" onClick={() => onSource(node.source!.path, node.source!.start_line)}>{node.source.path}:L{node.source.start_line}–{node.source.end_line}<ArrowUpRight size={12} /></button><pre>{String(node.attributes.quote ?? '')}</pre></div> }) : <p className="small muted">No direct relationship evidence. Inspect a connected node or edge.</p>}
      </> : <div className="detail-placeholder"><Network size={24} /><p>Select a node or relationship to inspect its source and uncertainty.</p></div>}</aside></div>
      <div className="graph-notes">{graph.warnings.map(w => <p key={w}>{w}</p>)}</div>
    </>}
  </section>
}

function EdgeInspector({ edge, nodes }: { edge: GraphEdge; nodes: Map<string, GraphNode> }) {
  return <><p>{nodes.get(edge.source)?.label}<br /><ChevronRight size={12} />{nodes.get(edge.target)?.label}</p><dl><dt>Provenance</dt><dd>{edge.provenance.replaceAll('_', ' ')}</dd><dt>Verification</dt><dd>{edge.verification.replaceAll('_', ' ')}</dd><dt>Rule</dt><dd className="mono">{edge.rule}</dd><dt>Confidence</dt><dd>{edge.confidence === null ? 'Not assigned' : `${edge.confidence} · uncalibrated`}</dd></dl><p>{edge.explanation}</p></>
}

