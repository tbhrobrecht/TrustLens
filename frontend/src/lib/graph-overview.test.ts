import { expect, it } from 'vitest'
import type { GraphEdge, GraphNode, KnowledgeGraph } from '../api'
import { defaultOverviewFilters, overviewSearchIndex, relatedFindings, selectOverview } from './graph-overview'

const node = (id: string, kind: GraphNode['kind'], finding_id: string | null = null): GraphNode => ({ id, kind, label: id, finding_id, source: null, review_status: null, attributes: {} })
const edge = (id: string, source: string, target: string, provenance: GraphEdge['provenance'], verification: GraphEdge['verification']): GraphEdge => ({ id, source, target, kind: 'SUPPORTS', provenance, verification, confidence: null, rule: 'fixture', explanation: 'Persisted relationship', evidence_ids: ['quote'] })
const graph: KnowledgeGraph = {
  analysis_id: 'only-this-review', revision: 'stored-revision', schema_version: 1, warnings: [],
  nodes: [node('candidate', 'Assumption', 'finding'), { ...node('quote', 'Evidence'), attributes: { quote: 'Long exact evidence from src/module.py' } }, node('isolated', 'CodeArtifact'), node('decision', 'HumanDecision', 'finding'), node('verification', 'VerificationResult', 'finding'), node('transitive', 'DocumentationArtifact')],
  edges: [edge('attachment', 'quote', 'candidate', 'observed', 'observed'), edge('proposal', 'candidate', 'isolated', 'llm_proposed', 'hypothesis'), edge('authorization', 'candidate', 'decision', 'human_confirmed', 'human_confirmed'), edge('mapping', 'verification', 'candidate', 'curated', 'hypothesis'), edge('remote', 'isolated', 'transitive', 'deterministic', 'hypothesis')],
}

it('returns every persisted record by default including citations, proposals, controlled results and disconnected nodes', () => {
  const before = JSON.stringify(graph), result = selectOverview(graph, defaultOverviewFilters, 'all')
  expect(result.nodes).toEqual(graph.nodes)
  expect(result.edges).toEqual(graph.edges)
  expect(JSON.stringify(graph)).toBe(before)
  expect(selectOverview({ ...graph, edges: [] }, defaultOverviewFilters, 'all').nodes).toEqual(graph.nodes)
})

it('filters literal node metadata without inferring links or dropping unmatched edges into the result', () => {
  const result = selectOverview(graph, { ...defaultOverviewFilters, search: 'exact SRC/module.py' }, 'all', overviewSearchIndex(graph))
  expect(result.nodes.map(item => item.id)).toEqual(['quote'])
  expect(result.edges).toEqual([])
  expect(selectOverview(graph, { ...defaultOverviewFilters, nodeKind: 'CodeArtifact' }, 'all').nodes.map(item => item.id)).toEqual(['isolated'])
  expect(selectOverview(graph, { ...defaultOverviewFilters, search: 'absent' }, 'all')).toEqual({ nodes: [], edges: [] })
})

it('distinguishes verification status from provenance and keeps nodes when filtering links', () => {
  for (const [provenance, ids] of [['observed', ['attachment']], ['hypothesis', ['proposal', 'mapping', 'remote']], ['human_confirmed', ['authorization']], ['llm_proposed', ['proposal']]] as const) {
    const result = selectOverview(graph, { ...defaultOverviewFilters, provenance }, 'all')
    expect(result.edges.map(item => item.id)).toEqual(ids)
    expect(result.nodes).toEqual(graph.nodes)
  }
  expect(selectOverview(graph, defaultOverviewFilters, 'TESTS').edges).toEqual([])
})

it('offers only explicit finding identifiers or directly incident assumptions for focused navigation', () => {
  for (const id of ['candidate', 'quote', 'decision', 'verification', 'isolated']) expect(relatedFindings(graph, { kind: 'node', id })).toEqual(['finding'])
  expect(relatedFindings(graph, { kind: 'node', id: 'transitive' })).toEqual([])
  expect(relatedFindings(graph, { kind: 'edge', id: 'mapping' })).toEqual(['finding'])
  expect(relatedFindings(graph, null)).toEqual([])
  expect(relatedFindings(graph, { kind: 'edge', id: 'missing' })).toEqual([])
})
