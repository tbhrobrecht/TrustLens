import type { GraphEdge, GraphNode, NodeKind } from '../api'

const columns: Record<NodeKind, number> = { Requirement: 0, Assumption: 1, SpecificationElement: 2, CodeArtifact: 3, TestArtifact: 4, DocumentationArtifact: 4, Evidence: 5, HumanDecision: 5, VerificationResult: 5 }
const nodeWidth = 210, nodeHeight = 130, gutter = 210
export const relationshipLabelWidth = 180
const labelHeight = 48, labelGap = 12

// Reserve a gutter for relationship controls rather than placing them over nodes.
// Labels sharing a gutter receive separate lanes, including same-column edges.
export function layoutGraph(nodes: GraphNode[], edges: GraphEdge[]) {
  const rows = new Map<number, number>()
  const positions = new Map<string, { x: number; y: number }>()
  for (const node of [...nodes].sort((a, b) => columns[a.kind] - columns[b.kind] || a.label.localeCompare(b.label) || a.id.localeCompare(b.id))) {
    const column = columns[node.kind], row = rows.get(column) ?? 0
    positions.set(node.id, { x: 30 + column * (nodeWidth + gutter), y: 56 + row * 170 })
    rows.set(column, row + 1)
  }
  const relationships = new Map<string, { x: number; y: number; path: string }>()
  for (const edge of [...edges].sort((a, b) => a.id.localeCompare(b.id))) {
    const a = positions.get(edge.source), b = positions.get(edge.target)
    if (!a || !b) continue
    const forward = b.x > a.x, sameColumn = b.x === a.x
    const x = forward || sameColumn ? a.x + nodeWidth + gutter / 2 : a.x - gutter / 2
    let y = (a.y + b.y + nodeHeight) / 2
    const occupied = [...relationships.values()].filter(label => label.x === x).sort((left, right) => left.y - right.y)
    for (const label of occupied) {
      if (Math.abs(y - label.y) < labelHeight + labelGap) y = label.y + labelHeight + labelGap
    }
    const x1 = forward || sameColumn ? a.x + nodeWidth : a.x
    const x2 = forward ? b.x : b.x + nodeWidth
    const y1 = a.y + nodeHeight / 2, y2 = b.y + nodeHeight / 2
    relationships.set(edge.id, { x, y, path: `M ${x1} ${y1} C ${x} ${y1}, ${x} ${y}, ${x} ${y} S ${x} ${y2}, ${x2} ${y2}` })
  }
  const width = Math.max(800, ...[...positions.values()].map(p => p.x + nodeWidth + 30), ...[...relationships.values()].map(p => p.x + relationshipLabelWidth / 2 + 30))
  const height = Math.max(290, ...[...positions.values()].map(p => p.y + nodeHeight + 30), ...[...relationships.values()].map(p => p.y + labelHeight / 2 + 30))
  return { positions, relationships, width, height }
}
