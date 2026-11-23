import { expect, it } from 'vitest'
import type { GraphEdge, GraphNode } from '../api'
import { layoutOverview, type GraphLayout, type Point } from './graph-routing'

const node = (id: string): GraphNode => ({ id, kind: 'CodeArtifact', label: `Long source label ${id}`.repeat(20), source: null, finding_id: null, review_status: null, attributes: {} })
const edge = (id: string, source: string, target: string): GraphEdge => ({ id, source, target, kind: 'REFERENCES', provenance: 'observed', verification: 'observed', rule: 'test', confidence: null, explanation: 'Persisted syntax, not causation', evidence_ids: [] })
const crosses = (a: Point, b: Point, p: Point) => a.x === b.x ? a.x > p.x && a.x < p.x + 210 && Math.max(a.y, b.y) > p.y && Math.min(a.y, b.y) < p.y + 130 : a.y > p.y && a.y < p.y + 130 && Math.max(a.x, b.x) > p.x && Math.min(a.x, b.x) < p.x + 210
function checkGeometry(layout: GraphLayout, edges: GraphEdge[]) {
  for (const edge of edges) {
    const route = layout.relationships.get(edge.id)!, points = route.points!, source = layout.positions.get(edge.source)!, target = layout.positions.get(edge.target)!
    expect(points.length).toBeGreaterThanOrEqual(4)
    expect(points.length).toBeLessThanOrEqual(6)
    expect(points[0].x).toBe(route.sourceSide === 'right' ? source.x + 213 : source.x - 3)
    expect(points.at(-1)!.x).toBe(route.targetSide === 'left' ? target.x - 4 : target.x + 214)
    expect(points[0].y).toBeGreaterThan(source.y)
    expect(points[0].y).toBeLessThan(source.y + 130)
    expect(points.at(-1)!.y).toBeGreaterThan(target.y)
    expect(points.at(-1)!.y).toBeLessThan(target.y + 130)
    const dx = points.at(-1)!.x - points.at(-2)!.x
    expect(route.targetSide === 'left' ? dx > 0 : dx < 0).toBe(true)
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1], b = points[i]
      expect(a.x === b.x || a.y === b.y).toBe(true)
      expect(Number.isFinite(b.x) && Number.isFinite(b.y)).toBe(true)
      for (const position of layout.positions.values()) expect(crosses(a, b, position)).toBe(false)
      expect(b.x).toBeGreaterThanOrEqual(0); expect(b.y).toBeGreaterThanOrEqual(0)
      expect(b.x).toBeLessThanOrEqual(layout.width); expect(b.y).toBeLessThanOrEqual(layout.height)
    }
  }
}

it('routes layered forward and long links through corridors without crossing any node card', () => {
  const nodes = ['a', 'b', 'c', 'd', 'e', 'f', 'isolated'].map(node), edges = [edge('ac', 'a', 'c'), edge('bc', 'b', 'c'), edge('cd', 'c', 'd'), edge('de', 'd', 'e'), edge('ae', 'a', 'e'), edge('ef', 'e', 'f')]
  const layout = layoutOverview(nodes, edges)
  checkGeometry(layout, edges)
  for (const item of edges) expect(layout.positions.get(item.source)!.x).toBeLessThan(layout.positions.get(item.target)!.x)
  expect(layout.positions.size).toBe(nodes.length)
  expect(layout.relationships.size).toBe(edges.length)
  expect(layoutOverview([...nodes].reverse(), [...edges].reverse())).toEqual(layout)
})

it('separates parallel, reciprocal and self links without reversing or merging persisted edges', () => {
  const nodes = ['a', 'b', 'c'].map(node), edges = [edge('ab1', 'a', 'b'), edge('ab2', 'a', 'b'), edge('ba', 'b', 'a'), edge('aa', 'a', 'a'), edge('bc', 'b', 'c'), edge('ca', 'c', 'a')]
  const layout = layoutOverview(nodes, edges)
  checkGeometry(layout, edges)
  expect(new Set([...layout.relationships.values()].map(route => route.path)).size).toBe(edges.length)
  expect(new Set(edges.filter(e => e.source === 'a').map(e => layout.relationships.get(e.id)!.points![0].y)).size).toBe(3)
  expect([...layout.relationships.values()].some(route => route.feedback)).toBe(true)
  const segments = [...layout.relationships.values()].flatMap(route => route.points!.slice(1).map((p, i) => [route.points![i], p]))
  for (let i = 0; i < segments.length; i++) for (let j = i + 1; j < segments.length; j++) {
    const [a, b] = segments[i], [c, d] = segments[j]
    const overlap = a.x === b.x && c.x === d.x && a.x === c.x ? Math.min(Math.max(a.y, b.y), Math.max(c.y, d.y)) - Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)) : a.y === b.y && c.y === d.y && a.y === c.y ? Math.min(Math.max(a.x, b.x), Math.max(c.x, d.x)) - Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)) : 0
    expect(overlap).toBeLessThanOrEqual(0)
  }
})

it('places default labels outside nodes and each other while retaining all unlabeled paths', () => {
  const nodes = Array.from({ length: 12 }, (_, i) => node(`n${i}`)), edges = Array.from({ length: 32 }, (_, i) => edge(`e${i}`, `n${i % 6}`, `n${6 + i % 6}`))
  const layout = layoutOverview(nodes, edges), labels = [...layout.relationships.values()].filter(route => route.labelVisible)
  expect(labels.length).toBeGreaterThan(0)
  expect(layout.relationships.size).toBe(32)
  for (const label of labels) {
    for (const p of layout.positions.values()) expect(label.x + 90 > p.x && label.x - 90 < p.x + 210 && label.y + 24 > p.y && label.y - 24 < p.y + 130).toBe(false)
    for (const other of labels) if (other !== label) expect(Math.abs(label.x - other.x) >= 180 || Math.abs(label.y - other.y) >= 48).toBe(true)
  }
})

it('balances a wide citation fan-in instead of allocating one tall column per source', () => {
  const nodes = [...Array.from({ length: 40 }, (_, i) => node(`citation${i}`)), node('candidate')], edges = nodes.slice(0, -1).map((n, i) => edge(`s${i}`, n.id, 'candidate'))
  const layout = layoutOverview(nodes, edges)
  checkGeometry(layout, edges)
  expect(new Set(nodes.slice(0, -1).map(n => layout.positions.get(n.id)!.x)).size).toBeGreaterThan(1)
  expect(layout.height).toBeLessThan(40 * 130)
})

it('orders directed layers to uncross opposing source-to-target pairs', () => {
  const nodes = ['a', 'b', 'c', 'd'].map(node), edges = [edge('ad', 'a', 'd'), edge('bc', 'b', 'c'), edge('ac', 'a', 'c')]
  const { positions } = layoutOverview(nodes, edges)
  expect((positions.get('a')!.y - positions.get('b')!.y) * (positions.get('d')!.y - positions.get('c')!.y)).toBeGreaterThan(0)
})

it('handles deep chains iteratively and retains every directed relationship', () => {
  const nodes = Array.from({ length: 1600 }, (_, i) => node(`n${i}`)), edges = nodes.slice(1).map((n, i) => edge(`e${i}`, nodes[i].id, n.id))
  const before = JSON.stringify({ nodes, edges }), layout = layoutOverview(nodes, edges)
  expect(layout.positions.size).toBe(1600)
  expect(layout.relationships.size).toBe(1599)
  expect([...layout.relationships.values()].every(route => route.points!.length <= 6 && !route.feedback)).toBe(true)
  expect(JSON.stringify({ nodes, edges })).toBe(before)
})
