// A small force-directed layout in the spirit of Obsidian's graph view.
// Many-body repulsion, spring links and a gentle pull to the centre. Pure and
// deterministic: the same input and the same number of ticks give the same picture.

/** `weight` scales repulsion; `pad` is extra personal space (room for a label). */
export type SimNode = { id: string; x: number; y: number; vx: number; vy: number; r: number; fixed?: boolean; weight?: number; pad?: number; anchor?: { x: number; y: number } }
export type SimLink = { source: string; target: string; distance: number; strength: number }

const charge = 4200
const gravity = 0.018
const decay = 0.55
const cluster = 0.09

/** Spread new nodes on a sunflower spiral so they start untangled and stable. */
export function seed(ids: string[], radius: (id: string) => number, previous?: Map<string, SimNode>, extra: (id: string) => { weight: number; pad: number } = () => ({ weight: 1, pad: 6 })): SimNode[] {
  return ids.map((id, i) => {
    const old = previous?.get(id)
    if (old) return { ...old, ...extra(id), r: radius(id), fixed: false }
    const angle = i * 2.399963, distance = 28 * Math.sqrt(i + 1)
    return { id, x: Math.cos(angle) * distance, y: Math.sin(angle) * distance, vx: 0, vy: 0, r: radius(id), ...extra(id) }
  })
}

export function tick(nodes: SimNode[], links: SimLink[], alpha: number) {
  const index = new Map(nodes.map(node => [node.id, node]))
  for (let i = 0; i < nodes.length; i++) {
    const a = nodes[i]
    for (let j = i + 1; j < nodes.length; j++) {
      const b = nodes[j]
      let dx = b.x - a.x, dy = b.y - a.y
      if (dx === 0 && dy === 0) { dx = (j - i) * 0.01; dy = 0.01 }
      const d2 = Math.max(dx * dx + dy * dy, 25)
      const d = Math.sqrt(d2)
      // Repulsion, plus a hard push when circles would overlap.
      let force = charge * (a.weight ?? 1) * (b.weight ?? 1) * alpha / d2
      const minimum = a.r + b.r + (a.pad ?? 6) + (b.pad ?? 6)
      if (d < minimum) force += (minimum - d) * 0.5
      const fx = dx / d * force, fy = dy / d * force
      a.vx -= fx; a.vy -= fy; b.vx += fx; b.vy += fy
    }
  }
  for (const link of links) {
    const a = index.get(link.source), b = index.get(link.target)
    if (!a || !b) continue
    const dx = b.x - a.x, dy = b.y - a.y
    const d = Math.sqrt(dx * dx + dy * dy) || 1
    const pull = (d - link.distance) / d * link.strength * alpha
    a.vx += dx * pull; a.vy += dy * pull; b.vx -= dx * pull; b.vy -= dy * pull
  }
  for (const node of nodes) {
    if (node.fixed) { node.vx = 0; node.vy = 0; continue }
    // Clustered layouts pull each node to its group's anchor instead of the centre.
    const ax = node.anchor?.x ?? 0, ay = node.anchor?.y ?? 0, pull = node.anchor ? cluster : gravity
    node.vx -= (node.x - ax) * pull * alpha; node.vy -= (node.y - ay) * pull * alpha
    node.vx *= decay; node.vy *= decay
    node.x += node.vx; node.y += node.vy
  }
}

export function settle(nodes: SimNode[], links: SimLink[], ticks = 260) {
  for (let i = 0; i < ticks; i++) tick(nodes, links, 1 - i / ticks * 0.9)
  return nodes
}

export function bounds(nodes: SimNode[]) {
  if (!nodes.length) return { x: -100, y: -100, width: 200, height: 200 }
  const xs = nodes.flatMap(n => [n.x - n.r, n.x + n.r]), ys = nodes.flatMap(n => [n.y - n.r, n.y + n.r])
  const x = Math.min(...xs), y = Math.min(...ys)
  return { x, y, width: Math.max(...xs) - x, height: Math.max(...ys) - y }
}

export type Arrangement = 'ring' | 'flow'
/** Anchor points for groups: a left-to-right flow (pipelines) or a ring (peers). */
export function anchors(groups: { id: string; count: number }[], arrangement: Arrangement) {
  const radius = (count: number) => 64 + 44 * Math.sqrt(count)
  const out = new Map<string, { x: number; y: number; r: number }>()
  if (arrangement === 'flow') {
    let x = 0
    groups.forEach((g, i) => {
      const r = radius(g.count)
      if (i) x += r
      out.set(g.id, { x, y: i % 2 ? 50 : -50, r })
      x += r + 120
    })
    const shift = x / 2
    for (const value of out.values()) value.x -= shift
    return out
  }
  if (groups.length === 1) { out.set(groups[0].id, { x: 0, y: 0, r: radius(groups[0].count) }); return out }
  // Neighbouring anchors must sit at least two of the largest regions apart (plus a gap).
  const largest = Math.max(...groups.map(g => radius(g.count)))
  const ring = Math.max((2 * largest + 120) / (2 * Math.sin(Math.PI / groups.length)), 160)
  groups.forEach((g, i) => {
    const angle = -Math.PI / 2 + i * 2 * Math.PI / groups.length
    out.set(g.id, { x: Math.cos(angle) * ring, y: Math.sin(angle) * ring, r: radius(g.count) })
  })
  return out
}

/** A circle around each group's settled members, for drawing labelled regions. */
export function hulls(nodes: SimNode[], groupOf: (id: string) => string) {
  const members = new Map<string, SimNode[]>()
  for (const node of nodes) { const g = groupOf(node.id); members.set(g, [...(members.get(g) ?? []), node]) }
  const out = new Map<string, { x: number; y: number; r: number }>()
  for (const [g, list] of members) {
    const x = list.reduce((s, n) => s + n.x, 0) / list.length, y = list.reduce((s, n) => s + n.y, 0) / list.length
    const r = Math.max(...list.map(n => Math.hypot(n.x - x, n.y - y) + n.r)) + 26
    out.set(g, { x, y, r: Math.max(r, 44) })
  }
  return out
}
