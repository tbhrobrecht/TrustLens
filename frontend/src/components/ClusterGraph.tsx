import { useMapPreview } from './MapPreview'
import { forwardRef, useEffect, useImperativeHandle, useMemo, useRef, useState, type ReactNode, type PointerEvent as ReactPointerEvent } from 'react'
import { anchors, bounds, hulls, seed, settle, tick, type Arrangement, type SimNode } from '../lib/force-layout'

// A clustered, Obsidian-style graph. Nodes are dots pulled into labelled group
// regions; links between regions show how groups relate. Shared by the
// assumption map and the traceability graph.

export type ClusterNode = {
  id: string; label: string; group: string
  /** Extra CSS classes, e.g. a state or kind. */
  className?: string
  /** Relative importance; bigger nodes for more connections when omitted. */
  size?: number
  ariaLabel?: string; title?: string
  selectable?: boolean
  /** Short identifier shown above the label, e.g. ASM-003. */
  preview?: ReactNode
  code?: string
}
export type ClusterEdge = {
  id: string; source: string; target: string
  variant?: 'solid' | 'dashed' | 'dotted' | 'approved' | 'faint'
  preview?: ReactNode
  arrow?: boolean; ariaLabel?: string; title?: string; selectable?: boolean
}
export type ClusterGroup = { id: string; label: string; tone: number; preview?: ReactNode }
export type ClusterGraphHandle = { fit: () => void; reset: () => void; zoom: (factor: number) => void; focusSelection: () => void }
type Camera = { x: number; y: number; k: number }

type Props = {
  nodes: ClusterNode[]; edges: ClusterEdge[]; groups: ClusterGroup[]
  arrangement?: Arrangement
  selectedId?: string | null
  dimmed?: (id: string) => boolean
  onSelect: (kind: 'node' | 'edge', id: string) => void
  onScale?: (scale: number) => void
  busy?: boolean
  viewKey?: string
  label: string
  empty?: ReactNode
  overlay?: ReactNode
  /** Always show every node label (small graphs); otherwise labels appear on zoom or focus. */
  allLabels?: boolean
}

const clip = (text: string, max = 30) => text.length > max ? `${text.slice(0, max - 1)}…` : text

export const ClusterGraph = forwardRef<ClusterGraphHandle, Props>(function ClusterGraph({ nodes, edges, groups, arrangement = 'ring', selectedId = null, dimmed, onSelect, onScale, busy = false, viewKey = 'default', label, empty, overlay, allLabels }, ref) {
  const preview = useMapPreview()
  const [hover, setHover] = useState<string | null>(null)
  const [size, setSize] = useState({ width: 0, height: 0 })
  const [camera, setCamera] = useState<Camera>({ x: 0, y: 0, k: 1 })
  const [, setFrame] = useState(0)
  const frame = useRef<HTMLDivElement>(null)
  const positions = useRef(new Map<string, SimNode>())
  const cameras = useRef(new Map<string, Camera>())
  const shownKey = useRef('')
  // Set once the person pans, zooms or drags; until then the view keeps fitting the content.
  const touched = useRef(false)
  const alpha = useRef(0)
  const drag = useRef<{ mode: 'pan' | 'node'; onTap?: () => void; id?: string; x: number; y: number; moved: boolean; camera: Camera; pointer: number } | null>(null)
  const cameraRef = useRef(camera); cameraRef.current = camera

  const groupOf = useMemo(() => new Map(nodes.map(n => [n.id, n.group])), [nodes])
  const nodeById = useMemo(() => new Map(nodes.map(n => [n.id, n])), [nodes])
  const visibleGroups = useMemo(() => groups.filter(g => nodes.some(n => n.group === g.id)), [groups, nodes])
  const degree = useMemo(() => {
    const out = new Map<string, number>()
    for (const e of edges) { out.set(e.source, (out.get(e.source) ?? 0) + 1); out.set(e.target, (out.get(e.target) ?? 0) + 1) }
    return out
  }, [edges])
  const neighbours = useMemo(() => {
    const out = new Map<string, Set<string>>()
    const add = (a: string, b: string) => { if (!out.has(a)) out.set(a, new Set()); out.get(a)!.add(b) }
    for (const e of edges) { add(e.source, e.target); add(e.target, e.source) }
    return out
  }, [edges])

  // Synchronous clustered layout: deterministic, reuses known positions so the graph never jumps.
  const sim = useMemo(() => {
    const anchorOf = anchors(visibleGroups.map(g => ({ id: g.id, count: nodes.filter(n => n.group === g.id).length })), arrangement)
    const radius = (id: string) => { const n = nodeById.get(id)!; return n.size ?? 4.5 + 1.6 * Math.sqrt(degree.get(id) ?? 0) }
    const fresh = seed(nodes.map(n => n.id), radius, positions.current, id => ({ weight: allLabels ? 1.6 : 1, pad: nodeById.get(id)?.code ? 68 : allLabels ? 52 : 14 }))
    // A node is "settled" only if it existed before AND its region did not move:
    // regrouping (e.g. areas arriving after the first draw) must re-run the layout.
    let moved = 0
    for (const node of fresh) {
      const a = anchorOf.get(groupOf.get(node.id)!)
      const before = positions.current.get(node.id)?.anchor
      node.anchor = a ? { x: a.x, y: a.y } : undefined
      if (!positions.current.has(node.id) && a) { node.x += a.x; node.y += a.y }
      else if (a && (!before || Math.hypot(before.x - a.x, before.y - a.y) > 1)) { node.x += a.x - (before?.x ?? 0); node.y += a.y - (before?.y ?? 0); moved++ }
    }
    // Links inside a group are springy; links across groups are weak so regions stay apart.
    const links = edges.filter(e => nodeById.has(e.source) && nodeById.has(e.target)).map(e => {
      const same = groupOf.get(e.source) === groupOf.get(e.target)
      return { source: e.source, target: e.target, distance: same ? 60 : 200, strength: same ? .25 : .015 }
    })
    const known = fresh.filter(n => positions.current.has(n.id)).length
    settle(fresh, links, known === fresh.length && known && !moved ? 0 : 300)
    positions.current = new Map(fresh.map(n => [n.id, n]))
    return { nodes: fresh, links }
  }, [nodes, edges, visibleGroups, arrangement, groupOf, nodeById, degree, allLabels])
  const byId = new Map(sim.nodes.map(n => [n.id, n]))
  const regions = hulls(sim.nodes, id => groupOf.get(id) ?? '')

  for (const group of visibleGroups) {
    const region = regions.get(group.id)
    if (group.preview && region) region.r += 50
  }

  const extent = () => {
    const b = bounds(sim.nodes)
    let x0 = b.x, y0 = b.y, x1 = b.x + b.width, y1 = b.y + b.height
    for (const r of regions.values()) { x0 = Math.min(x0, r.x - r.r); y0 = Math.min(y0, r.y - r.r - 18); x1 = Math.max(x1, r.x + r.r); y1 = Math.max(y1, r.y + r.r) }
    return { x: x0, y: y0, width: x1 - x0, height: y1 - y0 }
  }
  const fitTo = (b: { x: number; y: number; width: number; height: number }, max = 1.6) => {
    // Leave room for the overlaid controls (top) and legend (bottom) so nothing hides under them.
    const w = size.width || 800, h = size.height || 600, padX = Math.min(92, w * .12)
    const padTop = Math.min(56, h * .2)
    const padBottom = arrangement === 'flow' ? padTop : Math.min(68, h * .2)
    const k = Math.min(max, Math.max(.05, Math.min((w - padX * 2) / (b.width || 1), (h - padTop - padBottom) / (b.height || 1))))
    return { k, x: w / 2 - (b.x + b.width / 2) * k, y: padTop + (h - padTop - padBottom) / 2 - (b.y + b.height / 2) * k }
  }

  useEffect(() => {
    const el = frame.current
    if (!el) return
    const measure = () => setSize(prev => (prev.width === el.clientWidth && prev.height === el.clientHeight ? prev : { width: el.clientWidth, height: el.clientHeight }))
    measure()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(measure); observer.observe(el)
    return () => observer.disconnect()
  }, [])
  // One camera per view; first visit fits the graph.
  useEffect(() => {
    if (busy || shownKey.current === viewKey) return
    if (shownKey.current) cameras.current.set(shownKey.current, cameraRef.current)
    shownKey.current = viewKey
    setCamera(cameras.current.get(viewKey) ?? fitTo(extent()))
  })
  // Regions can change after the first draw (e.g. areas load later): refit until the person takes over.
  const groupSignature = visibleGroups.map(g => g.id).join('|')
  useEffect(() => { if (!touched.current && size.width && shownKey.current === viewKey) setCamera(fitTo(extent())) }, [groupSignature]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (size.width && !cameras.current.size && shownKey.current === viewKey) setCamera(fitTo(extent())) }, [size.width, size.height]) // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { onScale?.(camera.k) }, [camera.k, onScale])

  useImperativeHandle(ref, () => ({
    fit: () => setCamera(fitTo(extent())),
    reset: () => setCamera(fitTo(extent(), 1)),
    zoom: factor => setCamera(c => { const k = Math.min(4, Math.max(.05, c.k * factor)), cx = (size.width || 800) / 2, cy = (size.height || 600) / 2; return { k, x: cx - (cx - c.x) * k / c.k, y: cy - (cy - c.y) * k / c.k } }),
    focusSelection: () => {
      const n = selectedId ? byId.get(selectedId) : null
      const e = selectedId ? edges.find(edge => edge.id === selectedId) : null
      const pts = n ? [n] : e ? [byId.get(e.source), byId.get(e.target)].filter((p): p is SimNode => !!p) : []
      if (pts.length) setCamera(fitTo(bounds(pts.map(p => ({ ...p, r: p.r + 80 }))), 1.6))
    },
  }))

  useEffect(() => {
    const el = frame.current
    if (!el) return
    const wheel = (event: WheelEvent) => {
      preview.hide()
      touched.current = true
      if (busy) return
      event.preventDefault()
      const rect = el.getBoundingClientRect(), px = event.clientX - rect.left, py = event.clientY - rect.top
      setCamera(c => { const k = Math.min(4, Math.max(.05, c.k * Math.exp(-event.deltaY * .0015))); return { k, x: px - (px - c.x) * k / c.k, y: py - (py - c.y) * k / c.k } })
    }
    el.addEventListener('wheel', wheel, { passive: false })
    return () => el.removeEventListener('wheel', wheel)
  }, [busy])

  function reheat() {
    const idle = alpha.current <= .01
    alpha.current = Math.max(alpha.current, .3)
    if (!idle || typeof requestAnimationFrame === 'undefined') return
    const step = () => { tick(sim.nodes, sim.links, alpha.current); alpha.current *= .94; setFrame(f => f + 1); if (alpha.current > .01) requestAnimationFrame(step); else alpha.current = 0 }
    requestAnimationFrame(step)
  }
  function down(event: ReactPointerEvent, id?: string, onTap?: () => void) {
    touched.current = true
    if (busy || event.button !== 0) return
    preview.hide()
    if (id || onTap) event.stopPropagation()
    drag.current = { mode: id ? 'node' : 'pan', id, onTap, x: event.clientX, y: event.clientY, moved: false, camera, pointer: event.pointerId }
    frame.current?.setPointerCapture?.(event.pointerId)
  }
  function move(event: ReactPointerEvent) {
    const d = drag.current
    if (!d || d.pointer !== event.pointerId) return
    const dx = event.clientX - d.x, dy = event.clientY - d.y
    if (!d.moved && Math.abs(dx) + Math.abs(dy) < 4) return
    d.moved = true
    if (d.mode === 'pan') { setCamera({ ...d.camera, x: d.camera.x + dx, y: d.camera.y + dy }); return }
    const node = byId.get(d.id!), rect = frame.current!.getBoundingClientRect()
    if (node) { node.fixed = true; node.x = (event.clientX - rect.left - camera.x) / camera.k; node.y = (event.clientY - rect.top - camera.y) / camera.k; reheat(); setFrame(f => f + 1) }
  }
  function up(event: ReactPointerEvent) {
    const d = drag.current
    drag.current = null
    if (frame.current?.hasPointerCapture?.(event.pointerId)) frame.current.releasePointerCapture(event.pointerId)
    if (d && !d.moved) d.onTap?.()
    if (d?.mode === 'node' && d.id) {
      const node = byId.get(d.id)
      if (node) node.fixed = false
      if (!d.moved && nodeById.get(d.id)?.selectable !== false) onSelect('node', d.id)
    }
  }

  const focus = hover ?? selectedId
  const focusNode = focus && byId.has(focus) ? focus : null
  const focusEdge = edges.find(e => e.id === hover && e.preview)
  const lit = (id: string) => focusEdge ? [focusEdge.source, focusEdge.target].includes(id) : !hover || !byId.has(hover) || id === hover || !!neighbours.get(hover)?.has(id)
  const fontScale = 1 / Math.pow(camera.k, .65)
  const compact = camera.k <= .42
  const markerScale = Math.min(compact ? 3.8 : 1.55, Math.max(.75, 1 / camera.k))
  const showLabel = (id: string) => allLabels || camera.k > .9 || id === focusNode || (!!focusNode && !!neighbours.get(focusNode)?.has(id))

  return <div className="cg" ref={frame} tabIndex={0} role="region" aria-label={label} aria-busy={busy}
    data-graph-x={camera.x} data-graph-y={camera.y} data-graph-scale={camera.k}
    onPointerDown={event => down(event)} onPointerMove={move} onPointerUp={up} onPointerCancel={() => { drag.current = null }}
    onKeyDown={event => {
      if (event.target === event.currentTarget) touched.current = true
      if (busy || event.target !== event.currentTarget || event.ctrlKey || event.metaKey) return
      const pan: Record<string, [number, number]> = { ArrowLeft: [80, 0], ArrowRight: [-80, 0], ArrowUp: [0, 80], ArrowDown: [0, -80] }
      if (pan[event.key]) { event.preventDefault(); const [dx, dy] = pan[event.key]; setCamera(c => ({ ...c, x: c.x + dx, y: c.y + dy })) }
      else if (['+', '=', '-'].includes(event.key)) { event.preventDefault(); const f = event.key === '-' ? 1 / 1.2 : 1.2; setCamera(c => ({ k: c.k * f, x: (size.width / 2) - ((size.width / 2) - c.x) * f, y: (size.height / 2) - ((size.height / 2) - c.y) * f })) }
      else if (event.key.toLowerCase() === 'f') { event.preventDefault(); setCamera(fitTo(extent())) }
    }}>
    <svg className="cg-svg" aria-hidden={false}>
      <defs>
        <marker id="cg-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,1 L10,5 L0,9 z" className="cg-arrowhead" /></marker>
        <marker id="cg-arrow-lit" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0,1 L10,5 L0,9 z" className="cg-arrowhead lit" /></marker>
      </defs>
      <g transform={`translate(${camera.x},${camera.y}) scale(${camera.k})`} pointerEvents={busy ? "none" : undefined}>
        {visibleGroups.map(g => { const r = regions.get(g.id)
          if (!r) return null
          const zoom = () => {
            preview.hide()
            setCamera(fitTo({ x: r.x - r.r, y: r.y - r.r - 22, width: 2 * r.r, height: 2 * r.r + 22 }, 2))
          }
          return <g key={g.id} {...preview.bind(g.preview)}
          {...(g.preview && {
            role: 'button', tabIndex: 0, 'aria-label': 'Zoom to ' + g.label,
            onPointerDown: event => down(event, undefined, zoom),
            onClick: event => { if (!event.detail) zoom() },
            onKeyDown: (event) => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); zoom() } },
          })} className={`cg-region tone-${g.tone % 8}`}>
          <circle cx={r.x} cy={r.y} r={r.r} />
          <text x={r.x} y={r.y - r.r - 8} fontSize={g.preview ? 13 / Math.min(1, Math.max(.32, camera.k)) : 12 * Math.max(1, fontScale)}>{g.label} <tspan className="cg-region-count">{nodes.filter(n => n.group === g.id).length}</tspan></text>
        </g> })}
        {edges.map(e => {
          const a = byId.get(e.source), b = byId.get(e.target)
          if (!a || !b) return null
          const dx = b.x - a.x, dy = b.y - a.y, d = Math.hypot(dx, dy) || 1
          const cross = groupOf.get(e.source) !== groupOf.get(e.target)
          // Gentle curves for links between regions so parallel links separate.
          const bend = cross ? Math.min(60, d * .18) : 0, mx = (a.x + b.x) / 2 - dy / d * bend, my = (a.y + b.y) / 2 + dx / d * bend
          const inset = (node: SimNode) => {
            if (!nodeById.get(node.id)?.code) return node.r
            if (compact) return 14 * markerScale
            const length = Math.hypot(mx - node.x, my - node.y)
            return markerScale * Math.min(43, 14 * length / (Math.abs(my - node.y) || .01))
          }
          const sx = a.x + (mx - a.x) / (Math.hypot(mx - a.x, my - a.y) || 1) * inset(a), sy = a.y + (my - a.y) / (Math.hypot(mx - a.x, my - a.y) || 1) * inset(a)
          const ex = b.x - (b.x - mx) / (Math.hypot(b.x - mx, b.y - my) || 1) * (inset(b) + 2), ey = b.y - (b.y - my) / (Math.hypot(b.x - mx, b.y - my) || 1) * (inset(b) + 2)
          const path = `M${sx},${sy} Q${mx},${my} ${ex},${ey}`
          const on = focusEdge ? focusEdge === e : e.id === selectedId || (!!focusNode && (e.source === focusNode || e.target === focusNode))
          const faded = (!!focusEdge && !on) || (!!hover && byId.has(hover) && !on) || dimmed?.(e.source) || dimmed?.(e.target)
          return <g key={e.id} className={`cg-edge cg-edge-${e.variant ?? 'solid'} ${on ? 'lit' : ''} ${faded ? 'faded' : ''} ${e.id === selectedId ? 'selected' : ''}`}>
            <path d={path} className="cg-edge-line" markerEnd={e.arrow === false ? undefined : `url(#${on ? 'cg-arrow-lit' : 'cg-arrow'})`} />
            {e.selectable !== false && <path {...preview.bind(e.preview)} d={path} className="cg-edge-hit" role="button" tabIndex={0} aria-label={e.ariaLabel} aria-pressed={e.id === selectedId}
              onPointerDown={event => event.stopPropagation()} onClick={() => onSelect('edge', e.id)}
              onKeyDown={event => { if (event.key === 'Enter' || event.key === ' ') { event.preventDefault(); onSelect('edge', e.id) } }}
              onPointerEnter={() => setHover(e.id)} onPointerLeave={() => setHover(h => h === e.id ? null : h)}>{!e.preview && <title>{e.title ?? e.ariaLabel}</title>}</path>}
          </g>
        })}
        {sim.nodes.map(n => {
          const node = nodeById.get(n.id)!
          const classes = `cg-node tone-${(visibleGroups.find(g => g.id === node.group)?.tone ?? 0) % 8} ${node.className ?? ''} ${n.id === selectedId ? 'selected' : ''} ${lit(n.id) ? '' : 'faded'} ${dimmed?.(n.id) ? 'out' : ''}`
          return <g key={n.id} {...preview.bind(node.preview)} className={classes} transform={`translate(${n.x},${n.y})`} data-graph-node={n.id}
            role={node.selectable === false ? undefined : 'button'} tabIndex={node.selectable === false ? undefined : 0}
            aria-label={node.ariaLabel ?? node.label} aria-pressed={node.selectable === false ? undefined : n.id === selectedId}
            onPointerDown={event => down(event, n.id)} onPointerEnter={() => setHover(n.id)} onPointerLeave={() => setHover(h => h === n.id ? null : h)}
            onClick={event => { if (event.detail === 0 && node.selectable !== false) onSelect('node', n.id) }}
            onKeyDown={event => { if ((event.key === 'Enter' || event.key === ' ') && node.selectable !== false) { event.preventDefault(); onSelect('node', n.id) } }}>
            {!node.preview && <title>{node.title ?? node.label}</title>}
            {!node.code && n.id === selectedId && <circle r={n.r + 4.5} className="cg-halo" />}
            {!node.code && <circle r={n.r} className="cg-dot" />}
            {showLabel(n.id) && (node.code ? <g transform={`scale(${markerScale})`}>
              {compact ? <>
                <circle className="map-marker" r="14" />
                <text className="cg-code" y="4" fontSize="12">{Number(node.code.split('-')[1])}</text>
                <circle className="cg-dot" cx="10" cy="-10" r="4" />
              </> : <>
                <rect className="map-marker" x="-43" y="-14" width="86" height="28" rx="14" />
                <circle className="cg-dot" cx="-29" r="5" />
                <text className="cg-code" x="8" y="4" fontSize="12">{node.code}</text>
                <text y="29" fontSize="12">{clip(node.label, camera.k < .8 ? 15 : 22)}</text>
              </>}
            </g> : <text y={n.r + 11 * Math.max(.8, fontScale)} fontSize={12 * Math.max(.8, fontScale)}>{clip(node.label)}</text>)}
          </g>
        })}
      </g>
    </svg>
    {!nodes.length && !busy && <div className="cg-empty" role="status">{empty}</div>}
    {preview.popup}
    {overlay}
  </div>
})
