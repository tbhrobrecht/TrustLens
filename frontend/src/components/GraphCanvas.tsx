import { forwardRef, useCallback, useEffect, useId, useImperativeHandle, useLayoutEffect, useMemo, useRef, useState } from 'react'
import type { GraphEdge, GraphNode, NodeKind } from '../api'
import { layoutGraph, relationshipLabelWidth } from '../lib/graph-layout'
import { fitGraph, revealGraphRect, zoomAt, type GraphCamera, type GraphRect } from '../lib/graph-viewport'
import { statusLabel } from './FindingDetail'

export type GraphSelection = { kind: 'node' | 'edge'; id: string } | null
export type GraphCanvasHandle = { fit: () => void; reset: () => void; zoom: (factor: number) => void; focusSelection: () => void }
export const kindLabels: Record<NodeKind, string> = { Requirement: 'Requirement', Assumption: 'Assumption', SpecificationElement: 'Specification', CodeArtifact: 'Code', TestArtifact: 'Test', DocumentationArtifact: 'Documentation', Evidence: 'Evidence', HumanDecision: 'Human decision', VerificationResult: 'Verification' }
const panKeys: Record<string, readonly [number, number]> = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }

export const GraphCanvas = forwardRef<GraphCanvasHandle, {
  nodes: GraphNode[]; edges: GraphEdge[]; layout: ReturnType<typeof layoutGraph>; selection: GraphSelection;
  resetKey: string; viewKey?: string; overview?: boolean; busy: boolean; onSelect: (selection: NonNullable<GraphSelection>) => void; onScale: (scale: number) => void;
}>(function GraphCanvas({ nodes, edges, layout, selection, resetKey, viewKey = 'focused', overview = false, busy, onSelect, onScale }, ref) {
  const frame = useRef<HTMLDivElement>(null)
  const [camera, setCamera] = useState<GraphCamera>({ x: 24, y: 24, scale: 1 })
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null)
  const [focusedPath, setFocusedPath] = useState<string | null>(null)
  const cameraRef = useRef(camera), sizeRef = useRef(size), selectRef = useRef(onSelect)
  cameraRef.current = camera; sizeRef.current = size; selectRef.current = onSelect
  const initialized = useRef('')
  const cameras = useRef(new Map<string, GraphCamera>())
  const cameraKey = `${resetKey}:${viewKey}`
  const drag = useRef<{ pointer: number; x: number; y: number; camera: GraphCamera } | null>(null)
  const marker = useId().replace(/:/g, '')
  const nodeNames = useMemo(() => new Map(nodes.map(node => [node.id, node.label])), [nodes])
  const edgeMap = useMemo(() => new Map(edges.map(edge => [edge.id, edge])), [edges])
  const visibleGroups = useMemo(() => {
    const groups = new Map<NodeKind, { kind: NodeKind; x: number; y: number; count: number }>()
    for (const node of nodes) {
      const point = layout.positions.get(node.id)
      if (!point) continue
      const previous = groups.get(node.kind)
      groups.set(node.kind, { kind: node.kind, x: Math.min(previous?.x ?? Infinity, point.x), y: Math.min(previous?.y ?? Infinity, point.y), count: (previous?.count ?? 0) + 1 })
    }
    return [...groups.values()]
  }, [nodes, layout])
  const regionHeaders = useMemo(() => {
    if (!overview || !layout.routed) return []
    const visible = new Set(nodes.map(node => node.id)), regions = (layout.regions ?? []).filter(region => region.nodeIds.every(id => visible.has(id)))
    let isolatedShown = false
    return regions.flatMap(region => {
      if (!region.edgeCount) { if (isolatedShown) return []; isolatedShown = true }
      return [{ x: region.x + 30, y: region.y + 10, label: region.edgeCount ? `Connected records (${region.nodeIds.length})` : 'Unconnected records' }]
    })
  }, [nodes, layout, overview])

  const rectFor = useCallback((item: NonNullable<GraphSelection>): GraphRect | null => {
    if (item.kind === 'node') { const point = layout.positions.get(item.id); return point ? { ...point, width: 210, height: 130 } : null }
    const point = layout.relationships.get(item.id)
    if (point?.bounds) {
      const edge = edgeMap.get(item.id), a = edge && layout.positions.get(edge.source), b = edge && layout.positions.get(edge.target)
      const boxes = [point.bounds, ...[a, b].filter((p): p is { x: number; y: number } => !!p).map(p => ({ ...p, width: 210, height: 130 }))]
      const x = Math.min(...boxes.map(p => p.x)), y = Math.min(...boxes.map(p => p.y))
      return { x, y, width: Math.max(...boxes.map(p => p.x + p.width)) - x, height: Math.max(...boxes.map(p => p.y + p.height)) - y }
    }
    return point ? { x: point.x - relationshipLabelWidth / 2, y: point.y - 24, width: relationshipLabelWidth, height: 48 } : null
  }, [layout, edgeMap])
  const bounds = useMemo(() => {
    const boxes = [...nodes.map(node => rectFor({ kind: 'node', id: node.id })), ...edges.flatMap(edge => [rectFor({ kind: 'edge', id: edge.id }), (() => { const p = layout.relationships.get(edge.id); return p ? { x: p.x - 90, y: p.y - 24, width: 180, height: 48 } : null })()]), ...(overview && !layout.routed ? visibleGroups.map(group => ({ x: group.x, y: group.y - 46, width: 210, height: 30 })) : []), ...regionHeaders.map(header => ({ ...header, width: 210, height: 30 }))].filter((box): box is GraphRect => !!box)
    if (!boxes.length) return { x: 0, y: 0, width: 1, height: 1 }
    const x = Math.min(...boxes.map(box => box.x)), y = Math.min(...boxes.map(box => box.y))
    return { x, y, width: Math.max(...boxes.map(box => box.x + box.width)) - x, height: Math.max(...boxes.map(box => box.y + box.height)) - y }
  }, [nodes, edges, rectFor, overview, visibleGroups, layout, regionHeaders])

  useLayoutEffect(() => {
    const element = frame.current
    if (!element) return
    const measure = () => setSize(previous => {
      const next = { width: element.clientWidth, height: element.clientHeight }
      return previous.width === next.width && previous.height === next.height ? previous : next
    })
    measure()
    if (typeof ResizeObserver === 'undefined') { window.addEventListener('resize', measure); return () => window.removeEventListener('resize', measure) }
    const observer = new ResizeObserver(measure); observer.observe(element)
    return () => observer.disconnect()
  }, [])
  useLayoutEffect(() => {
    if (size.width > 0 && size.height > 0 && initialized.current !== cameraKey && !busy) {
      if (initialized.current) cameras.current.set(initialized.current, cameraRef.current)
      initialized.current = cameraKey; setCamera(cameras.current.get(cameraKey) ?? (nodes.length ? fitGraph(bounds, size, 1) : { x: 24, y: 24, scale: 1 }))
    }
  }, [cameraKey, size, bounds, nodes.length, busy])
  useEffect(() => onScale(camera.scale), [camera.scale, onScale])

  useEffect(() => {
    const element = frame.current
    if (!element) return
    function wheel(event: WheelEvent) {
      if (busy) return
      event.preventDefault()
      if (event.ctrlKey || event.metaKey) {
        const rect = element!.getBoundingClientRect()
        setCamera(current => zoomAt(current, current.scale * Math.exp(-event.deltaY * .002), { x: event.clientX - rect.left, y: event.clientY - rect.top }))
      } else {
        const unit = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? sizeRef.current.height : 1
        setCamera(current => ({ ...current, x: current.x - (event.shiftKey ? event.deltaY : event.deltaX) * unit, y: current.y - (event.shiftKey ? 0 : event.deltaY) * unit }))
      }
    }
    element.addEventListener('wheel', wheel, { passive: false })
    return () => element.removeEventListener('wheel', wheel)
  }, [busy])

  useImperativeHandle(ref, () => ({
    fit: () => { if (size.width && size.height) setCamera(fitGraph(bounds, size)) },
    reset: () => setCamera({ x: 24 - bounds.x, y: 24 - bounds.y, scale: 1 }),
    zoom: factor => setCamera(current => zoomAt(current, current.scale * factor, { x: size.width / 2, y: size.height / 2 })),
    focusSelection: () => { const box = selection && rectFor(selection); if (box && size.width && size.height) setCamera(fitGraph(box, size, 1)) },
  }), [size, bounds, selection, rectFor])

  const reveal = useCallback((item: NonNullable<GraphSelection>, readable = false) => {
    const rect = rectFor(item), currentSize = sizeRef.current
    if (rect && currentSize.width && currentSize.height) setCamera(current => overview && readable && current.scale < .55 ? fitGraph(rect, currentSize, 1) : revealGraphRect(current, rect, currentSize))
  }, [rectFor, overview])
  const compact = overview && camera.scale < .28
  const summary = overview && camera.scale < .55
  const labelVisible = (edge: GraphEdge) => {
    // Semantic zoom must never remove/hide the currently focused control.
    if (overview && focusedPath === edge.id) return false
    if (!overview || selection?.kind === 'edge' && selection.id === edge.id) return true
    const point = layout.relationships.get(edge.id), selected = selection?.kind === 'edge' ? layout.relationships.get(selection.id) : null
    return !!layout.routed && !summary && !!point?.labelVisible && (!selected || Math.abs(selected.x - point.x) >= 192 || Math.abs(selected.y - point.y) >= 60)
  }
  const preview = hoveredEdge ? edgeMap.get(hoveredEdge) : null
  // Panning changes one transform, not the graph layout or hundreds of node trees.
  const scene = useMemo(() => <>
    {overview && !compact && regionHeaders.map(header => <span className="graph-region-label" key={`${header.x}:${header.y}`} style={{ left: header.x, top: header.y }}>{header.label}</span>)}
    {overview && !compact && !layout.routed && visibleGroups.map(group => <span className="graph-group-label" key={group.kind} style={{ left: group.x, top: group.y - 46, width: 210 }}>{kindLabels[group.kind]} - {group.count}</span>)}
    <svg width={layout.width} height={layout.height} className="graph-lines" aria-hidden={overview ? undefined : true}>
      {edges.map(edge => {
        const point = layout.relationships.get(edge.id)
        if (!point) return null
        const authorized = edge.kind === 'AUTHORIZED_BY' && edge.verification === 'human_confirmed'
        const description = `${nodeNames.get(edge.source)} -> ${edge.kind.replaceAll('_', ' ')} -> ${nodeNames.get(edge.target)}; ${edge.provenance.replaceAll('_', ' ')}; ${edge.verification.replaceAll('_', ' ')}`
        return <path key={edge.id} data-graph-edge={edge.id} data-source={edge.source} data-target={edge.target} data-source-side={point.sourceSide} data-target-side={point.targetSide} aria-description={`${edge.provenance.replaceAll('_', ' ')}; ${edge.verification.replaceAll('_', ' ')}. Inspect to read the persisted explanation and evidence.`}
          className={`${edge.verification === 'hypothesis' ? 'uncertain' : ''} ${edge.provenance === 'llm_proposed' ? 'proposed' : ''} ${authorized ? 'authorized' : ''} ${point.feedback ? 'return-link' : ''} ${selection?.kind === 'node' && [edge.source, edge.target].includes(selection.id) ? 'connected' : ''} ${selection?.kind === 'edge' && selection.id === edge.id ? 'selected' : ''}`}
          d={point.path} vectorEffect="non-scaling-stroke" markerStart={`url(#${marker}-source)`} markerEnd={`url(#${marker}-${authorized ? 'approved' : 'arrow'})`}
          role={overview && !labelVisible(edge) ? 'button' : undefined} tabIndex={overview && !labelVisible(edge) ? 0 : undefined} aria-hidden={overview && labelVisible(edge) ? true : undefined}
          aria-pressed={overview && !labelVisible(edge) ? selection?.kind === 'edge' && selection.id === edge.id : undefined}
          aria-label={overview && !labelVisible(edge) ? `Inspect ${edge.kind} relationship: ${nodeNames.get(edge.source)} to ${nodeNames.get(edge.target)}` : undefined}
          onMouseEnter={() => setHoveredEdge(edge.id)} onMouseLeave={() => setHoveredEdge(null)}
          onFocus={event => { setFocusedPath(edge.id); setHoveredEdge(edge.id); reveal({ kind: 'edge', id: edge.id }, event.currentTarget.matches(':focus-visible')) }} onBlur={() => { setFocusedPath(null); setHoveredEdge(null) }}
          onClick={overview ? () => selectRef.current({ kind: 'edge', id: edge.id }) : undefined} onKeyDown={event => { if (overview && ['Enter', ' '].includes(event.key)) { event.preventDefault(); selectRef.current({ kind: 'edge', id: edge.id }) } }}><title>{description}</title></path>
      })}
    </svg>
    {edges.filter(labelVisible).map(edge => {
      const point = layout.relationships.get(edge.id)
      return point && <button key={edge.id} className={`graph-edge-label ${selection?.kind === 'edge' && selection.id === edge.id ? 'selected' : ''}`} style={{ left: point.x, top: point.y, width: relationshipLabelWidth }}
        onMouseEnter={() => setHoveredEdge(edge.id)} onMouseLeave={() => setHoveredEdge(null)} onFocus={event => { setHoveredEdge(edge.id); reveal({ kind: 'edge', id: edge.id }, event.currentTarget.matches(':focus-visible')) }} onBlur={() => setHoveredEdge(null)} onClick={() => selectRef.current({ kind: 'edge', id: edge.id })}
        title={`${nodeNames.get(edge.source)} -> ${edge.kind} -> ${nodeNames.get(edge.target)}; ${edge.provenance}; ${edge.verification}`}
        aria-label={`Inspect ${edge.kind} relationship: ${nodeNames.get(edge.source)} to ${nodeNames.get(edge.target)}`} aria-pressed={selection?.kind === 'edge' && selection.id === edge.id}>{edge.kind.replaceAll('_', ' ').toLowerCase()}{point.feedback && <span className="visually-hidden">; return link, not reversed</span>}</button>
    })}
    {nodes.map(node => { const point = layout.positions.get(node.id); return point && <button key={node.id} data-graph-node={node.id} className={`graph-node kind-${node.kind} ${selection?.kind === 'node' && selection.id === node.id ? 'selected' : ''}`} style={{ left: point.x, top: point.y }} onFocus={event => reveal({ kind: 'node', id: node.id }, event.currentTarget.matches(':focus-visible'))} onClick={() => selectRef.current({ kind: 'node', id: node.id })} aria-label={`Inspect ${kindLabels[node.kind]}: ${node.label}`} title={node.label} aria-pressed={selection?.kind === 'node' && selection.id === node.id}><span className="graph-node-kind">{kindLabels[node.kind]}{node.attributes.ast_extracted === true && <span>AST</span>}</span><strong>{node.label}</strong><small>{node.review_status ? statusLabel[node.review_status] : node.source ? `${node.source.path}:L${node.source.start_line}` : node.kind === 'HumanDecision' ? 'Explicit human decision' : node.kind === 'VerificationResult' ? 'Recorded verification result' : 'No direct source reference'}</small></button> })}
  </>, [nodes, edges, layout, selection, marker, reveal, nodeNames, visibleGroups, regionHeaders, overview, compact, summary, focusedPath])

  return <div className="graph-scroll" ref={frame} tabIndex={0} role="region" aria-label="Graph canvas; drag background or use arrow keys to pan" aria-describedby={`${marker}-help`} aria-busy={busy} data-graph-x={camera.x} data-graph-y={camera.y} data-graph-scale={camera.scale} onKeyDown={event => {
    if (busy || event.ctrlKey || event.metaKey || event.altKey) return
    const nodeId = (event.target as HTMLElement).closest<HTMLElement>('[data-graph-node]')?.dataset.graphNode
    const point = nodeId && layout.positions.get(nodeId)
    if (point && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(event.key)) {
      const candidates = nodes.filter(node => node.id !== nodeId).map(node => ({ node, point: layout.positions.get(node.id)! })).filter(item => event.key === 'ArrowLeft' ? item.point.x < point.x : event.key === 'ArrowRight' ? item.point.x > point.x : event.key === 'ArrowUp' ? item.point.y < point.y : item.point.y > point.y).sort((a, b) => Math.hypot(a.point.x - point.x, a.point.y - point.y) - Math.hypot(b.point.x - point.x, b.point.y - point.y))
      event.preventDefault()
      const target = candidates[0] && [...(frame.current?.querySelectorAll<HTMLButtonElement>('[data-graph-node]') ?? [])].find(button => button.dataset.graphNode === candidates[0].node.id)
      target?.focus({ preventScroll: true }); return
    }
    if (event.target !== event.currentTarget) return
    const delta = panKeys[event.key]
    if (delta) { event.preventDefault(); setCamera(current => ({ ...current, x: current.x + delta[0], y: current.y + delta[1] })) }
    else if (['+', '=', '-'].includes(event.key)) { event.preventDefault(); setCamera(current => zoomAt(current, current.scale * (event.key === '-' ? 1 / 1.2 : 1.2), { x: size.width / 2, y: size.height / 2 })) }
    else if (event.key.toLowerCase() === 'f' && size.width && size.height) { event.preventDefault(); setCamera(fitGraph(bounds, size)) }
    else if (event.key === 'Enter' && selection) { event.preventDefault(); selectRef.current(selection) }
  }} onPointerDown={event => {
    if (busy || ![0, 1].includes(event.button) || (event.target as Element).closest('button, [data-graph-edge]') || !event.currentTarget.setPointerCapture) return
    drag.current = { pointer: event.pointerId, x: event.clientX, y: event.clientY, camera: cameraRef.current }
    event.currentTarget.setPointerCapture(event.pointerId); event.currentTarget.focus({ preventScroll: true }); event.preventDefault()
  }} onPointerMove={event => {
    const start = drag.current
    if (start && start.pointer === event.pointerId) setCamera({ ...start.camera, x: start.camera.x + event.clientX - start.x, y: start.camera.y + event.clientY - start.y })
  }} onPointerUp={event => { drag.current = null; if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }} onPointerCancel={() => { drag.current = null }} onLostPointerCapture={() => { drag.current = null }}>
    <svg className="graph-marker-definitions" width="0" height="0" aria-hidden="true"><defs>
      <marker id={`${marker}-source`} viewBox="0 0 10 10" markerUnits="userSpaceOnUse" markerWidth={Math.min(28, 7 / camera.scale)} markerHeight={Math.min(28, 7 / camera.scale)} refX="5" refY="5"><circle cx="5" cy="5" r="2.5" fill="white" stroke="#526071" strokeWidth="1.5" /></marker>
      {['arrow', 'approved'].map(kind => <marker key={kind} id={`${marker}-${kind}`} viewBox="0 0 10 10" markerUnits="userSpaceOnUse" markerWidth={Math.min(40, 8 / camera.scale)} markerHeight={Math.min(40, 8 / camera.scale)} refX="10" refY="5" orient="auto"><path d="M 0 0 L 10 5 L 0 10 Z" fill={kind === 'approved' ? '#17623e' : '#526071'} /></marker>)}
    </defs></svg>
    {preview && <div className="graph-relationship-preview" role="status"><strong>{nodeNames.get(preview.source)} <span aria-label="points to">&#8594;</span> {nodeNames.get(preview.target)}</strong><span>{preview.kind.replaceAll('_', ' ')} - {preview.provenance.replaceAll('_', ' ')} - {preview.verification.replaceAll('_', ' ')}</span></div>}
    <span className="visually-hidden" id={`${marker}-help`}>Drag the background or use wheel/arrow keys to pan. Ctrl+wheel and plus/minus zoom. F fits the graph. Tab or arrow between nodes; Enter inspects. Focus selection restores readable detail.</span>
    {!nodes.length && !busy && <p className="graph-empty" role="status">{overview ? 'No persisted nodes match these display filters. Clear filters to restore the review overview.' : 'No visible provenance nodes under the current query policy.'}</p>}
    <div className={`graph-canvas ${compact ? 'graph-semantic-compact' : ''} ${summary ? 'graph-semantic-summary' : ''} ${overview ? 'graph-overview' : ''}`} inert={busy} style={{ width: layout.width, height: layout.height, transform: `translate(${camera.x}px, ${camera.y}px) scale(${camera.scale})` }}>{scene}</div>
  </div>
})
