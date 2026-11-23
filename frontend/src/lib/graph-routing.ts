import type { GraphEdge, GraphNode, NodeKind } from '../api'

export type Point = { x: number; y: number }
export type Route = Point & { path: string; points?: Point[]; bounds?: { x: number; y: number; width: number; height: number }; labelVisible?: boolean; feedback?: boolean; sourceSide?: 'left' | 'right'; targetSide?: 'left' | 'right' }
export type GraphLayout = { positions: Map<string, Point>; relationships: Map<string, Route>; width: number; height: number; groups: { kind: NodeKind; x: number; width: number; height: number; count: number }[]; routed?: boolean; regions?: { x: number; y: number; width: number; height: number; nodeIds: string[]; edgeCount: number }[] }
const W = 210, H = 130, portMargin = 15, trackSpacing = 8
const stableNode = (a: GraphNode, b: GraphNode) => a.kind.localeCompare(b.kind) || (a.source?.path ?? '').localeCompare(b.source?.path ?? '') || a.label.localeCompare(b.label) || a.id.localeCompare(b.id)

// Tiny binary heap used for interval coloring. Reuse tracks only for disjoint
// spans; neither parallel nor reciprocal relationships are collapsed into buses.
class Heap<T> {
  items: T[] = []
  constructor(private compare: (a: T, b: T) => number) {}
  peek() { return this.items[0] }
  push(value: T) {
    const a = this.items; a.push(value)
    let i = a.length - 1
    while (i) { const p = (i - 1) >> 1; if (this.compare(a[p], value) <= 0) break; a[i] = a[p]; i = p }
    a[i] = value
  }
  pop() {
    const a = this.items, first = a[0], last = a.pop()!
    if (a.length) {
      let i = 0
      while (i * 2 + 1 < a.length) { let c = i * 2 + 1; if (c + 1 < a.length && this.compare(a[c + 1], a[c]) < 0) c++; if (this.compare(last, a[c]) <= 0) break; a[i] = a[c]; i = c }
      a[i] = last
    }
    return first
  }
}
type Span = { id: string; start: number; end: number; lane: number }
function colorTracks(spans: Span[]) {
  const active = new Heap<{ end: number; lane: number }>((a, b) => a.end - b.end || a.lane - b.lane), free = new Heap<number>((a, b) => a - b)
  let count = 0
  spans.sort((a, b) => a.start - b.start || a.end - b.end || a.id.localeCompare(b.id))
  for (const span of spans) {
    while (active.items.length && active.peek().end + .02 < span.start) free.push(active.pop().lane)
    span.lane = free.items.length ? free.pop() : count++
    active.push({ end: span.end, lane: span.lane })
  }
  return count
}

function connectedLayout(nodes: GraphNode[], edges: GraphEdge[]) {
  const byId = new Map(nodes.map((node, i) => [node.id, i])), outgoing = nodes.map(() => [] as number[]), incoming = nodes.map(() => [] as number[])
  for (const edge of edges) { const s = byId.get(edge.source)!, t = byId.get(edge.target)!; outgoing[s].push(t); incoming[t].push(s) }
  outgoing.forEach(items => items.sort((a, b) => a - b)); incoming.forEach(items => items.sort((a, b) => a - b))
  // Iterative Kosaraju avoids stack overflow on long provenance chains.
  const visited = new Set<number>(), finish: number[] = []
  for (let root = 0; root < nodes.length; root++) {
    if (visited.has(root)) continue
    visited.add(root)
    const stack = [{ node: root, index: 0 }]
    while (stack.length) {
      const top = stack[stack.length - 1], next = outgoing[top.node][top.index++]
      if (next === undefined) { finish.push(top.node); stack.pop() }
      else if (!visited.has(next)) { visited.add(next); stack.push({ node: next, index: 0 }) }
    }
  }
  const owner = nodes.map(() => -1), components: number[][] = []
  for (const root of finish.reverse()) {
    if (owner[root] !== -1) continue
    const id = components.length, members: number[] = [], stack = [root]; owner[root] = id
    while (stack.length) { const n = stack.pop()!; members.push(n); for (const next of incoming[n]) if (owner[next] === -1) { owner[next] = id; stack.push(next) } }
    // A deterministic degree ordering reduces backward links within cycles.
    members.sort((a, b) => (outgoing[b].length - incoming[b].length) - (outgoing[a].length - incoming[a].length) || a - b)
    components.push(members)
  }
  const successors = components.map(() => new Set<number>()), predecessors = components.map(() => new Set<number>())
  for (let n = 0; n < nodes.length; n++) for (const t of outgoing[n]) if (owner[n] !== owner[t]) { successors[owner[n]].add(owner[t]); predecessors[owner[t]].add(owner[n]) }
  const degree = predecessors.map(items => items.size), rank = components.map(() => 0), ready = degree.flatMap((n, i) => n ? [] : [i])
  for (let i = 0; i < ready.length; i++) for (const next of successors[ready[i]]) { rank[next] = Math.max(rank[next], rank[ready[i]] + 1); if (--degree[next] === 0) ready.push(next) }
  const layers: number[][] = []
  components.forEach((_, i) => (layers[rank[i]] ??= []).push(i))
  layers.forEach(layer => layer.sort((a, b) => Math.min(...components[a]) - Math.min(...components[b])))
  const centers = new Map<number, number>()
  const updateCenters = () => layers.forEach(layer => { let row = 0; for (const id of layer) { centers.set(id, row + components[id].length / 2); row += components[id].length + 1 } })
  // Fixed work, no force simulation or camera-dependent recomputation.
  for (let sweep = 0; sweep < 4; sweep++) {
    updateCenters()
    const forward = sweep % 2 === 0, order = forward ? layers : [...layers].reverse()
    for (const layer of order) {
      const score = (id: number) => { const neighbors = [...(forward ? predecessors[id] : successors[id])]; return neighbors.length ? neighbors.reduce((sum, n) => sum + centers.get(n)!, 0) / neighbors.length : centers.get(id)! }
      const scores = new Map(layer.map(id => [id, score(id)]))
      layer.sort((a, b) => scores.get(a)! - scores.get(b)! || Math.min(...components[a]) - Math.min(...components[b]))
    }
  }
  const grid = new Map<string, { col: number; row: number }>()
  let column = 0, maxRow = 0
  for (const layer of layers) {
    // Wide source layers (especially citations) must not become one enormous
    // vertical stack. Pack SCC blocks into a balanced band, while every later
    // DAG rank still starts to their right.
    const targetRows = Math.max(1, Math.ceil(Math.sqrt(layer.reduce((sum, id) => sum + components[id].length, 0) * 450 / 194)))
    let row = 0, layerWidth = 1, bandColumn = 0, bandWidth = 1, usedRows = 0
    for (const id of layer) {
      const members = components[id], columns = Math.max(1, Math.ceil(Math.sqrt(members.length * 194 / 450))), rows = Math.ceil(members.length / columns)
      if (row && row + rows > targetRows) { bandColumn += bandWidth; bandWidth = 1; row = 0 }
      members.forEach((n, i) => grid.set(nodes[n].id, { col: column + bandColumn + Math.floor(i / rows), row: row + i % rows }))
      row += rows; bandWidth = Math.max(bandWidth, columns); layerWidth = Math.max(layerWidth, bandColumn + columns); usedRows = Math.max(usedRows, row)
    }
    maxRow = Math.max(maxRow, usedRows - 1); column += layerWidth
  }
  type Plan = { edge: GraphEdge; s: { col: number; row: number }; t: { col: number; row: number }; right: boolean; same: boolean; sy: number; ty: number; sg: number; tg: number; row: number; v1: Span; v2: Span; horizontal: Span }
  const plans = edges.map(edge => {
    const s = grid.get(edge.source)!, t = grid.get(edge.target)!, right = t.col > s.col, same = s.col === t.col
    return { edge, s, t, right, same, sy: 0, ty: 0, sg: right || same ? s.col : s.col - 1, tg: right ? t.col - 1 : t.col, row: Math.floor((s.row + t.row) / 2) } as Plan
  })
  const ports = new Map<string, { plan: Plan; source: boolean; other: { col: number; row: number } }[]>()
  const port = (key: string, value: { plan: Plan; source: boolean; other: { col: number; row: number } }) => { const values = ports.get(key) ?? []; values.push(value); ports.set(key, values) }
  for (const plan of plans) { port(`${plan.edge.source}:${plan.right || plan.same ? 'R' : 'L'}`, { plan, source: true, other: plan.t }); port(`${plan.edge.target}:${plan.right ? 'L' : 'R'}`, { plan, source: false, other: plan.s }) }
  for (const values of ports.values()) {
    values.sort((a, b) => a.other.row - b.other.row || a.other.col - b.other.col || a.plan.edge.id.localeCompare(b.plan.edge.id) || Number(b.source) - Number(a.source))
    values.forEach((item, i) => { item.plan[item.source ? 'sy' : 'ty'] = portMargin + (i + 1) * (H - 2 * portMargin) / (values.length + 1) })
  }
  const vertical = new Map<number, Span[]>(), horizontal = new Map<number, Span[]>()
  const span = (table: Map<number, Span[]>, key: number, id: string, a: number, b: number) => { const value = { id, start: Math.min(a, b), end: Math.max(a, b), lane: 0 }; const list = table.get(key) ?? []; list.push(value); table.set(key, list); return value }
  for (const plan of plans) {
    const a = plan.s.row + .1 + plan.sy / H * .6, b = plan.t.row + .1 + plan.ty / H * .6, middle = plan.row + .9
    plan.v1 = span(vertical, plan.sg, `${plan.edge.id}:s`, a, plan.sg === plan.tg ? b : middle)
    if (plan.sg !== plan.tg) { plan.v2 = span(vertical, plan.tg, `${plan.edge.id}:t`, middle, b); plan.horizontal = span(horizontal, plan.row, plan.edge.id, plan.sg, plan.tg) }
  }
  const columnGaps = new Map([...vertical].map(([col, spans]) => [col, Math.max(236, 220 + (colorTracks(spans) - 1) * trackSpacing)]))
  const rowGaps = new Map([...horizontal].map(([row, spans]) => [row, Math.max(64, 64 + (colorTracks(spans) - 1) * trackSpacing)]))
  const xs = [30], ys = [56]
  for (let c = 0; c < column; c++) xs[c + 1] = xs[c] + W + (columnGaps.get(c) ?? 236)
  for (let r = 0; r <= maxRow; r++) ys[r + 1] = ys[r] + H + (rowGaps.get(r) ?? 64)
  const positions = new Map([...grid].map(([id, p]) => [id, { x: xs[p.col], y: ys[p.row] }]))
  const relationships = new Map<string, Route>()
  for (const p of plans) {
    const source = positions.get(p.edge.source)!, target = positions.get(p.edge.target)!, sx = source.x + (p.right || p.same ? W + 3 : -3), tx = target.x + (p.right ? -4 : W + 4)
    const sourceY = source.y + p.sy, targetY = target.y + p.ty, x1 = xs[p.sg] + W + 110 + p.v1.lane * trackSpacing
    let points: Point[], label: Point
    if (p.sg === p.tg) { points = [{ x: sx, y: sourceY }, { x: x1, y: sourceY }, { x: x1, y: targetY }, { x: tx, y: targetY }]; label = { x: x1, y: (sourceY + targetY) / 2 } }
    else {
      const x2 = xs[p.tg] + W + 110 + p.v2.lane * trackSpacing, y = ys[p.row] + H + 32 + p.horizontal.lane * trackSpacing
      points = [{ x: sx, y: sourceY }, { x: x1, y: sourceY }, { x: x1, y }, { x: x2, y }, { x: x2, y: targetY }, { x: tx, y: targetY }]; label = { x: (x1 + x2) / 2, y }
    }
    const minX = Math.min(...points.map(p => p.x)), minY = Math.min(...points.map(p => p.y))
    relationships.set(p.edge.id, { ...label, points, path: points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' '), bounds: { x: minX, y: minY, width: Math.max(...points.map(p => p.x)) - minX, height: Math.max(...points.map(p => p.y)) - minY }, feedback: !p.right, sourceSide: p.right || p.same ? 'right' : 'left', targetSide: p.right ? 'left' : 'right', labelVisible: false })
  }
  // Collision-free default label subset, not an edge filter. Every path and its
  // exact source/target remain available to hover, focus and the inspector.
  const cells = new Map<string, { x: number; y: number }[]>()
  for (const route of relationships.values()) {
    const occupied = [] as string[]
    for (let x = Math.floor((route.x - 96) / 200); x <= Math.floor((route.x + 96) / 200); x++) for (let y = Math.floor((route.y - 30) / 60); y <= Math.floor((route.y + 30) / 60); y++) occupied.push(`${x}:${y}`)
    if (occupied.some(key => cells.get(key)?.some(other => Math.abs(other.x - route.x) < 192 && Math.abs(other.y - route.y) < 60))) continue
    route.labelVisible = true
    for (const key of occupied) { const list = cells.get(key) ?? []; list.push(route); cells.set(key, list) }
  }
  return { positions, relationships, width: Math.max(W + 60, ...[...relationships.values()].map(p => p.bounds!.x + p.bounds!.width + 96), ...[...positions.values()].map(p => p.x + W + 30)), height: Math.max(H + 86, ...[...relationships.values()].map(p => p.bounds!.y + p.bounds!.height + 32), ...[...positions.values()].map(p => p.y + H + 32)) }
}

export function layoutOverview(nodes: GraphNode[], edges: GraphEdge[]): GraphLayout {
  const ordered = [...nodes].sort(stableNode), byId = new Map(ordered.map((node, i) => [node.id, i])), parents = ordered.map((_, i) => i)
  const root = (n: number): number => { while (parents[n] !== n) { parents[n] = parents[parents[n]]; n = parents[n] } return n }
  const valid = edges.filter(edge => byId.has(edge.source) && byId.has(edge.target)).sort((a, b) => a.id.localeCompare(b.id))
  for (const edge of valid) { const a = root(byId.get(edge.source)!), b = root(byId.get(edge.target)!); if (a !== b) parents[Math.max(a, b)] = Math.min(a, b) }
  const components = new Map<number, { nodes: GraphNode[]; edges: GraphEdge[] }>()
  ordered.forEach((node, i) => { const id = root(i), part = components.get(id) ?? { nodes: [], edges: [] }; part.nodes.push(node); components.set(id, part) })
  for (const edge of valid) components.get(root(byId.get(edge.source)!))!.edges.push(edge)
  const parts = [...components.values()].map(part => ({ ...connectedLayout(part.nodes, part.edges), nodeIds: part.nodes.map(node => node.id) })).sort((a, b) => b.width * b.height - a.width * a.height || a.nodeIds[0].localeCompare(b.nodeIds[0]))
  const shelfWidth = Math.max(800, ...parts.map(part => part.width), Math.sqrt(parts.reduce((sum, part) => sum + part.width * part.height, 0)) * 1.4)
  const positions = new Map<string, Point>(), relationships = new Map<string, Route>(), regions: NonNullable<GraphLayout['regions']> = []
  let x = 0, y = 0, shelfHeight = 0, width = 800, height = 290
  for (const part of parts) {
    if (x && x + part.width > shelfWidth) { x = 0; y += shelfHeight + 60; shelfHeight = 0 }
    for (const [id, p] of part.positions) positions.set(id, { x: x + p.x, y: y + p.y })
    for (const [id, r] of part.relationships) { const points = r.points!.map(p => ({ x: x + p.x, y: y + p.y })); relationships.set(id, { ...r, x: x + r.x, y: y + r.y, points, path: points.map((p, i) => `${i ? 'L' : 'M'} ${p.x} ${p.y}`).join(' '), bounds: { ...r.bounds!, x: x + r.bounds!.x, y: y + r.bounds!.y } }) }
    regions.push({ x, y, width: part.width, height: part.height, nodeIds: part.nodeIds, edgeCount: part.relationships.size })
    width = Math.max(width, x + part.width); height = Math.max(height, y + part.height); x += part.width + 60; shelfHeight = Math.max(shelfHeight, part.height)
  }
  return { positions, relationships, width, height, regions, groups: [], routed: true }
}
