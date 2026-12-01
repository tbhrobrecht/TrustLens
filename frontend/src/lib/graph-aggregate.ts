import type { GraphEdge, GraphNode, NodeKind } from '../api'

// Display-only aggregation for the overview. Nothing here is persisted, sent to
// the backend or used by traversal: grouped boxes and bundled links are a view of
// the selected records, and every underlying record stays reachable by expanding.

export const groupPrefix = 'group:'
export const bundlePrefix = 'bundle:'

/** Kinds that are always drawn individually: they are what reviewers act on. */
const standaloneKinds = new Set<NodeKind>(['Assumption', 'HumanDecision', 'VerificationResult'])
const verificationRank: Record<GraphEdge['verification'], number> = { human_confirmed: 0, observed: 1, hypothesis: 2 }

/** `showCitations` applies to the grouped view only. */
export type AggregateOptions = { grouped: boolean; showCitations: boolean; expanded: ReadonlySet<string> }
export type AggregatedOverview = {
  nodes: GraphNode[]
  edges: GraphEdge[]
  /** Group node id -> the real nodes it stands for. */
  groups: Map<string, GraphNode[]>
  /** Bundled edge id -> the real edges between the same two boxes, of any kind. */
  bundles: Map<string, GraphEdge[]>
  /** Real node id -> id of the group it is drawn inside, for collapsed members only. */
  memberOf: Map<string, string>
  hiddenCitations: number
}

export const isGroupId = (id: string) => id.startsWith(groupPrefix)
export const isBundleId = (id: string) => id.startsWith(bundlePrefix)
export const groupIdForPath = (path: string) => `${groupPrefix}${path}`

function groupPath(node: GraphNode) {
  return standaloneKinds.has(node.kind) || !node.source?.path ? null : node.source.path
}

function groupKind(members: GraphNode[]): NodeKind {
  const file = members.find(node => node.attributes.structure_kind === 'file' && node.kind !== 'Evidence')
  if (file) return file.kind
  const counts = new Map<NodeKind, number>()
  for (const node of members) if (node.kind !== 'Evidence') counts.set(node.kind, (counts.get(node.kind) ?? 0) + 1)
  return [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? 'Evidence'
}

export function aggregateOverview(nodes: GraphNode[], edges: GraphEdge[], options: AggregateOptions): AggregatedOverview {
  // "All records" is the exact, complete view: every selected record, citations included.
  if (!options.grouped) return { nodes, edges, groups: new Map(), bundles: new Map(), memberOf: new Map(), hiddenCitations: 0 }
  const visible = options.showCitations ? nodes : nodes.filter(node => node.kind !== 'Evidence')
  const hiddenCitations = nodes.length - visible.length
  const visibleIds = new Set(visible.map(node => node.id))
  const visibleEdges = edges.filter(edge => visibleIds.has(edge.source) && visibleIds.has(edge.target))

  const byPath = new Map<string, GraphNode[]>()
  for (const node of visible) {
    const path = groupPath(node)
    if (path && !options.expanded.has(path)) byPath.set(path, [...(byPath.get(path) ?? []), node])
  }
  const groups = new Map<string, GraphNode[]>(), memberOf = new Map<string, string>(), output: GraphNode[] = []
  for (const [path, members] of byPath) {
    if (members.length < 2) continue
    const id = groupIdForPath(path)
    groups.set(id, members)
    for (const node of members) memberOf.set(node.id, id)
    const kinds = new Map<NodeKind, number>()
    for (const node of members) kinds.set(node.kind, (kinds.get(node.kind) ?? 0) + 1)
    output.push({ id, kind: groupKind(members), label: path, source: null, finding_id: null, review_status: null, attributes: { group: true, path, member_count: members.length, member_kinds: Object.fromEntries(kinds) } })
  }
  for (const node of visible) if (!memberOf.has(node.id)) output.push(node)

  const represent = (id: string) => memberOf.get(id) ?? id
  const buckets = new Map<string, GraphEdge[]>()
  for (const edge of visibleEdges) {
    const source = represent(edge.source), target = represent(edge.target)
    if (source === target) continue // Containment inside one collapsed file.
    const key = `${source}|${target}`
    buckets.set(key, [...(buckets.get(key) ?? []), edge])
  }
  const bundles = new Map<string, GraphEdge[]>(), outEdges: GraphEdge[] = []
  for (const [key, members] of buckets) {
    const [source, target] = key.split('|')
    if (members.length === 1 && source === members[0].source && target === members[0].target) { outEdges.push(members[0]); continue }
    const kinds = new Map<GraphEdge['kind'], number>()
    for (const edge of members) kinds.set(edge.kind, (kinds.get(edge.kind) ?? 0) + 1)
    const kind = [...kinds].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0][0]
    const id = `${bundlePrefix}${key}`
    bundles.set(id, members)
    // Draw a bundle with its least certain member's style so grouping never makes
    // hypotheses or LLM proposals look observed.
    const weakest = [...members].sort((a, b) => verificationRank[b.verification] - verificationRank[a.verification])[0]
    outEdges.push({
      id, kind, source, target,
      provenance: members.some(edge => edge.provenance === 'llm_proposed') ? 'llm_proposed' : weakest.provenance,
      verification: weakest.verification,
      confidence: null, rule: 'display_bundle', evidence_ids: [],
      explanation: `${members.length} relationship${members.length === 1 ? '' : 's'} (${[...kinds.keys()].map(k => k.replaceAll('_', ' ').toLowerCase()).join(', ')}) grouped for display. Expand the files to inspect each one.`,
    })
  }
  return { nodes: output, edges: outEdges, groups, bundles, memberOf, hiddenCitations }
}
