import { useId, useMemo } from 'react'
import { ChevronRight, FileCode2, Network, ShieldQuestion } from 'lucide-react'
import type { GraphEdge, GraphNode, KnowledgeGraph, PropagationReport, TraversalResult } from '../api'
import { statusLabel } from './FindingDetail'
import { kindLabels } from '../lib/graph-kinds'
import { Button } from './ui/button'
import { VisibleText } from '../lib/visible-text'

export type InspectorTab = 'details' | 'impact' | 'notes'
const tabs: { id: InspectorTab; label: string }[] = [{ id: 'details', label: 'Details' }, { id: 'impact', label: 'Impact' }, { id: 'notes', label: 'Notes' }]

export function GraphInspector({ tab, onTab, graph, report, selectedNode, selectedEdge, query, queryBusy, includeProposed, hiddenSelection, onQuery, onNode, onSource, overview = false, focusFindings = [], onFocusFinding, onEdge }: {
  tab: InspectorTab; onTab: (tab: InspectorTab) => void; graph: KnowledgeGraph; report: PropagationReport | null;
  selectedNode: GraphNode | null; selectedEdge: GraphEdge | null; query: TraversalResult | null; queryBusy: boolean;
  includeProposed: boolean; hiddenSelection: boolean; onQuery: (direction: 'upstream' | 'downstream') => void;
  onNode: (node: GraphNode) => void; onSource: (path: string, line: number, endLine?: number) => void;
  overview?: boolean; focusFindings?: { id: string; title: string }[]; onFocusFinding?: (id: string) => void; onEdge?: (edge: GraphEdge) => void;
}) {
  const id = useId()
  const nodes = useMemo(() => new Map(graph.nodes.map(node => [node.id, node])), [graph])
  const evidenceIds = selectedEdge?.evidence_ids ?? (selectedNode ? [...new Set(graph.edges.filter(edge => edge.source === selectedNode.id || edge.target === selectedNode.id).flatMap(edge => edge.evidence_ids))] : [])
  const focusLinks = overview && focusFindings.map(finding => <Button key={finding.id} size="sm" variant="outline" title={finding.title} onClick={() => onFocusFinding?.(finding.id)}>Focused provenance: {finding.title}</Button>)
  return <>
    <div className="inspector-tabs" role="tablist" aria-label="Graph inspector views">{tabs.map((item, index) => <button key={item.id} id={`${id}-${item.id}`} type="button" role="tab" aria-selected={tab === item.id} aria-controls={`${id}-panel`} tabIndex={tab === item.id ? 0 : -1} onClick={() => onTab(item.id)} onKeyDown={event => {
      const next = event.key === 'ArrowRight' ? (index + 1) % tabs.length : event.key === 'ArrowLeft' ? (index + tabs.length - 1) % tabs.length : event.key === 'Home' ? 0 : event.key === 'End' ? tabs.length - 1 : -1
      if (next < 0) return
      event.preventDefault(); onTab(tabs[next].id)
      event.currentTarget.parentElement?.querySelectorAll<HTMLButtonElement>('[role="tab"]')[next]?.focus()
    }}>{item.label}{item.id === 'notes' && graph.warnings.length > 0 ? ` (${graph.warnings.length})` : ''}</button>)}</div>
    <div key={tab} className="graph-inspector-body" id={`${id}-panel`} role="tabpanel" aria-labelledby={`${id}-${tab}`} tabIndex={0}>
      {tab === 'details' ? selectedNode || selectedEdge ? <>
        {hiddenSelection && <p className="scope-warning">This selection is outside the current canvas filter. Its provenance remains available here.</p>}
        <div className="eyebrow">{selectedEdge ? 'RELATIONSHIP' : 'GRAPH NODE'}</div><h3>{selectedNode?.label ?? selectedEdge?.kind.replaceAll('_', ' ')}</h3>
        <div className="graph-query-actions">{focusLinks}</div>
        {selectedNode && <>
          <span className="tag">{kindLabels[selectedNode.kind]}</span>{selectedNode.review_status && <p className={`status status-${selectedNode.review_status}`}>{statusLabel[selectedNode.review_status]}</p>}
          {selectedNode.kind === 'Assumption' && <p className="inspector-warning">Candidate hypothesis; confidence is not a calibrated probability.</p>}
          <dl><dt>{overview ? 'Recorded review status' : 'Associated assumption state'}</dt><dd>{overview ? selectedNode.review_status ? statusLabel[selectedNode.review_status] : 'No human authorization implied by connectivity' : report ? statusLabel[report.authorization] : 'No assumption selected'}</dd><dt>Confidence</dt><dd>{typeof selectedNode.attributes.confidence === 'number' ? `${selectedNode.attributes.confidence} · uncalibrated` : 'Not assigned'}</dd></dl>
          {selectedNode.attributes.authorship && <p className="small muted">Authorship: {String(selectedNode.attributes.authorship)}</p>}
          {selectedNode.source && <button className="source-link" onClick={() => onSource(selectedNode.source!.path, selectedNode.source!.start_line, selectedNode.source!.end_line)}><FileCode2 size={14} /><span>{selectedNode.source.path}:L{selectedNode.source.start_line}–{selectedNode.source.end_line}</span></button>}
          {selectedNode.kind === 'HumanDecision' && <><p>{String(selectedNode.attributes.note)}</p><p className="small muted">{String(selectedNode.attributes.created_at)}</p></>}
          {selectedNode.kind === 'Evidence' && !evidenceIds.includes(selectedNode.id) && <pre><VisibleText text={String(selectedNode.attributes.quote ?? '')} /></pre>}
          {overview && <details><summary>Persisted node metadata</summary><pre>{JSON.stringify(selectedNode.attributes, null, 2)}</pre></details>}
          <div className="graph-query-actions"><Button size="sm" variant="outline" disabled={queryBusy} onClick={() => onQuery('upstream')}>Upstream</Button><Button size="sm" variant="outline" disabled={queryBusy} onClick={() => onQuery('downstream')}>Downstream</Button></div>
          {overview && <details className="query-results"><summary>Incident relationships (all persisted)</summary>{graph.edges.filter(edge => edge.source === selectedNode.id || edge.target === selectedNode.id).map(edge => <button key={edge.id} onClick={() => onEdge?.(edge)}>{edge.source === selectedNode.id ? '→' : '←'} {edge.kind.replaceAll('_', ' ')} · {nodes.get(edge.source === selectedNode.id ? edge.target : edge.source)?.label}<span>{edge.provenance.replaceAll('_', ' ')} · {edge.verification.replaceAll('_', ' ')}</span></button>)}</details>}
        </>}
        {selectedEdge && <><p>{nodes.get(selectedEdge.source)?.label}<br /><ChevronRight size={12} />{nodes.get(selectedEdge.target)?.label}</p><dl><dt>Provenance</dt><dd>{selectedEdge.provenance.replaceAll('_', ' ')}</dd><dt>Verification</dt><dd>{selectedEdge.verification.replaceAll('_', ' ')}</dd><dt>Rule</dt><dd className="mono">{selectedEdge.rule}</dd><dt>Confidence</dt><dd>{selectedEdge.confidence === null ? 'Not assigned' : `${selectedEdge.confidence} · uncalibrated`}</dd></dl><p>{selectedEdge.explanation}</p></>}
        {queryBusy && <p role="status">Querying graph…</p>}
        {query && <div className="query-results"><h4>{query.direction} paths · {query.paths.length}</h4>{query.truncated && <p>Result is partial.</p>}{!query.paths.length && <p>No reachable nodes under this query policy.</p>}{query.paths.map((path, index) => { const node = nodes.get(path.node_ids.at(-1)!); return node && <button key={`${node.id}-${index}`} onClick={() => onNode(node)}>{path.depth} step{path.depth === 1 ? '' : 's'} · {node.label}{path.uncertain && <span>Hypothesized path</span>}</button> })}</div>}
        <h4>Relationship evidence</h4>{evidenceIds.length ? evidenceIds.map(evidenceId => { const node = nodes.get(evidenceId); return node?.source && <div className="graph-evidence" key={evidenceId}><button className="source-link" onClick={() => onSource(node.source!.path, node.source!.start_line, node.source!.end_line)}><span>{node.source.path}:L{node.source.start_line}–{node.source.end_line}</span></button><pre><VisibleText text={String(node.attributes.quote ?? '')} /></pre></div> }) : <p className="small muted">No direct relationship evidence. Inspect a connected node or edge.</p>}
      </> : <div className="detail-placeholder"><Network size={24} /><p>Select a node or relationship to inspect its source and uncertainty.</p></div> : tab === 'impact' ? report ? <>
        <h3>Graph-derived potential impact</h3><p className="small muted">{report.affected_artifacts.length} files · depth {report.max_depth}</p>
        <p>No behavioral experiment was executed. Depth and reach describe the selected graph, not causal certainty.</p>
        {report.truncated && <p className="scope-warning">Traversal limit reached; results are partial.</p>}
        {report.promotions.length ? report.promotions.map((promotion, index) => <div className="promotion-alert" key={`${promotion.rule}-${index}`}><strong><ShieldQuestion size={14} />Potential assumption promotion</strong><p>{promotion.explanation}</p><div className="propagation-path">{promotion.path.node_ids.map((nodeId, position) => { const node = nodes.get(nodeId); return node && <span key={`${nodeId}-${position}`}>{position > 0 && <ChevronRight size={12} />}<button onClick={() => onNode(node)}>{kindLabels[node.kind]}</button></span> })}</div></div>) : <p className="no-promotion">{report.authorization === 'approved' ? 'Explicit approval recorded; the unresolved-promotion rule does not apply.' : 'No matching promotion pattern in available evidenced relationships. This does not establish absence of promotion.'}</p>}
        <div className="clarification-question"><strong>Human clarification</strong><p>{report.clarification_question}</p></div>
      </> : <><p>{overview ? 'Potential impact is evaluated for one candidate assumption under its traversal policy. Overview connectivity is not a causal finding or human authorization.' : 'Select a candidate assumption to inspect its graph-derived potential impact.'}</p><div className="graph-query-actions">{focusLinks}</div></> : <>
        <h3>Provenance and query policy</h3><p className="mono">{graph.revision}</p>
        <p>Solid links represent observed syntax or explicit human events. Dashed links remain hypothesized semantic relationships.</p>
        {overview && <><p>Overview contains all persisted nodes and relationships from this selected review and revision, including isolated artifacts, citation attachments and recorded controlled verification. It does not include files outside the ingested scope or records from other reviews.</p><p>Dotted links are LLM proposals. All persisted links are displayed by default, independently of the query policy. SUPPORTS can record an exact citation attachment or a hypothesized verification mapping; inspect its verification and explanation. Connectivity does not establish causation, repository behavior or human authorization.</p><p>Overview uses directed layers and separate corridors outside node cards. Cycles remain explicit return links; no stored edge is reversed. A source circle and target arrow show direction. Crossings are not junctions or evidence of causation. Default labels are collision-checked at readable zoom; hover or focus any link to read both endpoints without selecting a node. At distant zoom only card text is reduced, not graph records. All links remain inspectable by keyboard and in each node’s incident relationship list.</p></>}
        <p>{includeProposed ? 'LLM-proposed links are included as hypotheses, not verified relationships.' : 'LLM-proposed links are excluded from the current traversal and impact policy.'}</p>
        <p>The relationship-kind filter changes the canvas only. Upstream/downstream queries and impact use the selected provenance policy.</p>
        {graph.warnings.map((warning, index) => <p className="scope-warning" key={index}>{warning}</p>)}
        <h4>Canvas controls</h4><p>Drag the background or use the wheel to pan. Ctrl+wheel or +/− zooms around the pointer or canvas center. F fits visible content; Reset restores 100%. Focus selection brings the selected item into readable view. Arrow between nodes and press Enter to inspect.</p>
      </>}
    </div>
  </>
}
