import { expect, it } from 'vitest'
import type { GraphEdge, GraphNode } from '../api'
import { layoutGraph, relationshipLabelWidth } from './graph-layout'

const node = (id: string, kind: GraphNode['kind']): GraphNode => ({ id, kind, label: id.repeat(150), source: null, finding_id: null, review_status: null, attributes: {} })
const edge = (id: string, source: string, target: string): GraphEdge => ({ id, source, target, kind: 'PROPAGATES_TO', provenance: 'deterministic', verification: 'hypothesis', confidence: null, rule: 'fixture', explanation: 'A hypothesis', evidence_ids: [] })
const nodes = [node('a', 'Assumption'), node('b', 'CodeArtifact'), node('c', 'CodeArtifact'), node('d', 'HumanDecision')]
const edges = [edge('ab', 'a', 'b'), edge('ac', 'a', 'c'), edge('bc', 'b', 'c'), edge('cb', 'c', 'b'), edge('db', 'd', 'b'), edge('ad', 'a', 'd')]

it('keeps every relationship control clear of nodes and other controls', () => {
  const layout = layoutGraph(nodes, edges)
  const labels = [...layout.relationships.values()]
  for (const label of labels) {
    for (const position of layout.positions.values()) {
      const overlapsX = label.x + relationshipLabelWidth / 2 > position.x && label.x - relationshipLabelWidth / 2 < position.x + 210
      const overlapsY = label.y + 24 > position.y && label.y - 24 < position.y + 130
      expect(overlapsX && overlapsY).toBe(false)
    }
    for (const other of labels) {
      if (label === other) continue
      expect(Math.abs(label.x - other.x) >= relationshipLabelWidth || Math.abs(label.y - other.y) >= 48).toBe(true)
    }
    expect(label.x - relationshipLabelWidth / 2).toBeGreaterThanOrEqual(0)
    expect(label.x + relationshipLabelWidth / 2).toBeLessThanOrEqual(layout.width)
    expect(label.y + 24).toBeLessThanOrEqual(layout.height)
  }
})

it('keeps positions stable when API node and edge ordering changes', () => {
  const layout = layoutGraph(nodes, edges), reordered = layoutGraph([...nodes].reverse(), [...edges].reverse())
  expect(reordered).toEqual(layout)
})

it('reserves enough height for many parallel relationships', () => {
  const relationships = Array.from({ length: 40 }, (_, i) => edge(`edge-${i}`, 'a', 'b'))
  const layout = layoutGraph(nodes, relationships)
  expect(layout.relationships.size).toBe(40)
  const positions = [...layout.relationships.values()].sort((a, b) => a.y - b.y)
  for (let i = 1; i < positions.length; i++) expect(positions[i].y - positions[i - 1].y).toBeGreaterThanOrEqual(48)
  expect(layout.height).toBeGreaterThan(positions.at(-1)!.y + 24)
})
