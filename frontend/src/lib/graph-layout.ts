import type { GraphEdge, GraphNode, NodeKind } from '../api'
import { layoutOverview, type GraphLayout } from './graph-routing'

const columns: Record<NodeKind, number> = { Requirement: 0, Assumption: 1, SpecificationElement: 2, CodeArtifact: 3, TestArtifact: 4, DocumentationArtifact: 5, Evidence: 6, HumanDecision: 7, VerificationResult: 8 }
const nodeWidth = 210, nodeHeight = 130, gutter = 210
export const relationshipLabelWidth = 180
const labelHeight = 48, labelGap = 12

// Reserve a gutter for relationship controls rather than placing them over nodes.
// Labels sharing a gutter receive separate lanes, including same-column edges.
export function layoutGraph(nodes: GraphNode[], edges: GraphEdge[], compact = false): GraphLayout {
  if (compact) return layoutOverview(nodes, edges)
  const positions = new Map<string, { x: number; y: number }>()
  const groups: { kind: NodeKind; x: number; width: number; height: number; count: number }[] = []
  let start = 30
  for (const kind of Object.keys(columns) as NodeKind[]) {
    const members = nodes.filter(node => node.kind === kind).sort((a, b) => (a.source?.path ?? '').localeCompare(b.source?.path ?? '') || a.label.localeCompare(b.label) || a.id.localeCompare(b.id))
    if (!members.length) continue
    const columnCount = Math.max(1, Math.ceil(Math.sqrt(members.length * 170 / (nodeWidth + gutter))))
    const rowCount = Math.ceil(members.length / columnCount)
    members.forEach((node, index) => positions.set(node.id, { x: start + Math.floor(index / rowCount) * (nodeWidth + gutter), y: 56 + index % rowCount * 170 }))
    const width = columnCount * (nodeWidth + gutter) - gutter
    groups.push({ kind, x: start, width, height: 56 + rowCount * 170, count: members.length })
    start += width + gutter
  }
  const relationships = new Map<string, { x: number; y: number; path: string }>()
  const lanes = new Map<number, number>()
  const routes = edges.flatMap(edge => {
    const a = positions.get(edge.source), b = positions.get(edge.target)
    if (!a || !b) return []
    const forward = b.x > a.x, sameColumn = b.x === a.x
    const x = forward || sameColumn ? a.x + nodeWidth + gutter / 2 : a.x - gutter / 2
    return [{ edge, a, b, forward, sameColumn, x, desiredY: (a.y + b.y + nodeHeight) / 2 }]
  }).sort((a, b) => a.x - b.x || a.desiredY - b.desiredY || a.edge.id.localeCompare(b.edge.id))
  for (const { edge, a, b, forward, sameColumn, x, desiredY } of routes) {
    // The focused view retains its full relationship controls in distinct lanes.
    const y = Math.max(desiredY, (lanes.get(x) ?? -Infinity) + labelHeight + labelGap)
    lanes.set(x, y)
    const x1 = forward || sameColumn ? a.x + nodeWidth : a.x
    const x2 = forward ? b.x : b.x + nodeWidth
    const y1 = a.y + nodeHeight / 2, y2 = b.y + nodeHeight / 2
    relationships.set(edge.id, { x, y, path: `M ${x1} ${y1} C ${x} ${y1}, ${x} ${y}, ${x} ${y} S ${x} ${y2}, ${x2} ${y2}` })
  }
  const width = Math.max(800, ...[...positions.values()].map(p => p.x + nodeWidth + 30), ...[...relationships.values()].map(p => p.x + relationshipLabelWidth / 2 + 30))
  const height = Math.max(290, ...[...positions.values()].map(p => p.y + nodeHeight + 30), ...[...relationships.values()].map(p => p.y + labelHeight / 2 + 30))
  return { positions, relationships, width, height, groups }
}
