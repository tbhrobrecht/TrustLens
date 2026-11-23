import type { GraphEdge, KnowledgeGraph, NodeKind } from '../api'

export type GraphMode = 'focused' | 'overview'
export type OverviewFilters = { search: string; nodeKind: NodeKind | 'all'; provenance: 'all' | 'observed' | 'hypothesis' | 'human_confirmed' | 'llm_proposed' }
export const defaultOverviewFilters: OverviewFilters = { search: '', nodeKind: 'all', provenance: 'all' }

export function overviewSearchIndex(graph: KnowledgeGraph) {
  return new Map(graph.nodes.map(node => [node.id, `${node.kind} ${node.label} ${node.source?.path ?? ''} ${JSON.stringify(node.attributes)}`.toLocaleLowerCase()]))
}

// Display filters never traverse, infer, aggregate or mutate persisted records.
export function selectOverview(graph: KnowledgeGraph, filters: OverviewFilters, edgeKind: GraphEdge['kind'] | 'all', index = overviewSearchIndex(graph)) {
  const terms = filters.search.trim().toLocaleLowerCase().split(/\s+/).filter(Boolean)
  const nodes = graph.nodes.filter(node => (filters.nodeKind === 'all' || node.kind === filters.nodeKind) && terms.every(term => index.get(node.id)?.includes(term)))
  const ids = new Set(nodes.map(node => node.id))
  const edges = graph.edges.filter(edge => ids.has(edge.source) && ids.has(edge.target) && (edgeKind === 'all' || edge.kind === edgeKind) && (filters.provenance === 'all' || (filters.provenance === 'llm_proposed' ? edge.provenance === 'llm_proposed' : edge.verification === filters.provenance)))
  return { nodes, edges }
}

export function relatedFindings(graph: KnowledgeGraph, selection: { kind: 'node' | 'edge'; id: string } | null) {
  if (!selection) return []
  const nodes = new Map(graph.nodes.map(node => [node.id, node])), ids = new Set<string>()
  const add = (nodeId: string) => { const id = nodes.get(nodeId)?.finding_id; if (id) ids.add(id) }
  if (selection.kind === 'node') {
    add(selection.id)
    // Only explicit, incident candidate/citation associations; connectivity is
    // not used to infer ownership, authorization or causal responsibility.
    for (const edge of graph.edges) {
      if (edge.source === selection.id && nodes.get(edge.target)?.kind === 'Assumption') add(edge.target)
      if (edge.target === selection.id && nodes.get(edge.source)?.kind === 'Assumption') add(edge.source)
    }
  } else {
    const edge = graph.edges.find(item => item.id === selection.id)
    if (edge) { add(edge.source); add(edge.target) }
  }
  return [...ids]
}
