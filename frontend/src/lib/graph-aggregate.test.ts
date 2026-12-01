import { describe, expect, it } from 'vitest'
import type { GraphEdge, GraphNode } from '../api'
import { aggregateOverview, groupIdForPath } from './graph-aggregate'

const at = (path: string) => ({ path, revision: 'r', start_line: 1, end_line: 1 })
const node = (id: string, kind: GraphNode['kind'], path: string | null, structure?: string): GraphNode =>
  ({ id, kind, label: id, source: path ? at(path) : null, finding_id: null, review_status: null, attributes: structure ? { structure_kind: structure } : {} })
const link = (id: string, source: string, target: string, kind: GraphEdge['kind'] = 'PROPAGATES_TO', verification: GraphEdge['verification'] = 'observed', provenance: GraphEdge['provenance'] = 'deterministic'): GraphEdge =>
  ({ id, source, target, kind, provenance, verification, confidence: null, rule: 'r', explanation: '', evidence_ids: [] })

const nodes = [
  node('a', 'Assumption', null),
  node('code-file', 'CodeArtifact', 'src/app.py', 'file'), node('fn1', 'CodeArtifact', 'src/app.py', 'function'), node('fn2', 'CodeArtifact', 'src/app.py', 'function'),
  node('test-file', 'TestArtifact', 'tests/test_app.py', 'file'), node('t1', 'TestArtifact', 'tests/test_app.py', 'assertion'),
  node('readme', 'DocumentationArtifact', 'README.md', 'file'),
  node('cite', 'Evidence', 'src/app.py'),
]
const edges = [
  link('contain1', 'code-file', 'fn1', 'REFERENCES'), link('contain2', 'code-file', 'fn2', 'REFERENCES'),
  link('a-fn1', 'a', 'fn1'), link('a-fn2', 'a', 'fn2', 'DERIVED_FROM', 'hypothesis'),
  link('fn1-t1', 'fn1', 't1', 'TESTS'), link('cite-a', 'cite', 'a', 'SUPPORTS'),
]
const grouped = { grouped: true, showCitations: false, expanded: new Set<string>() }

describe('aggregateOverview', () => {
  it('draws one box per file, keeps assumptions and single-record files individual', () => {
    const view = aggregateOverview(nodes, edges, grouped)
    expect(view.nodes.map(n => n.id).sort()).toEqual(['a', groupIdForPath('src/app.py'), groupIdForPath('tests/test_app.py'), 'readme'].sort())
    const code = view.nodes.find(n => n.id === groupIdForPath('src/app.py'))!
    expect(code.kind).toBe('CodeArtifact')
    expect(code.attributes.member_count).toBe(3)
    expect(view.memberOf.get('fn1')).toBe(groupIdForPath('src/app.py'))
  })

  it('hides citations and containment inside a file, and bundles links between the same boxes', () => {
    const view = aggregateOverview(nodes, edges, grouped)
    expect(view.hiddenCitations).toBe(1)
    expect(view.edges).toHaveLength(2)
    const toCode = view.edges.find(e => e.source === 'a')!
    expect(view.bundles.get(toCode.id)!.map(e => e.id).sort()).toEqual(['a-fn1', 'a-fn2'])
    // A bundle is drawn as its least certain member, never as observed.
    expect(toCode.verification).toBe('hypothesis')
  })

  it('marks a bundle as an LLM proposal if any member is one', () => {
    const view = aggregateOverview(nodes, [link('x', 'a', 'fn1'), link('y', 'a', 'fn2', 'PROPAGATES_TO', 'hypothesis', 'llm_proposed')], grouped)
    expect(view.edges[0].provenance).toBe('llm_proposed')
  })

  it('shows the records of an expanded file individually', () => {
    const view = aggregateOverview(nodes, edges, { ...grouped, expanded: new Set(['src/app.py']) })
    expect(view.nodes.map(n => n.id)).toEqual(expect.arrayContaining(['code-file', 'fn1', 'fn2']))
    expect(view.edges.map(e => e.id)).toEqual(expect.arrayContaining(['contain1', 'contain2', 'a-fn1', 'a-fn2']))
    expect(view.memberOf.has('fn1')).toBe(false)
  })

  it('returns every record unchanged in the ungrouped view, citations included', () => {
    const view = aggregateOverview(nodes, edges, { ...grouped, grouped: false })
    expect(view.nodes).toBe(nodes)
    expect(view.edges).toBe(edges)
    expect(view.hiddenCitations).toBe(0)
  })

  it('can show citations while grouped', () => {
    const view = aggregateOverview(nodes, edges, { ...grouped, showCitations: true })
    expect(view.hiddenCitations).toBe(0)
    expect(view.groups.get(groupIdForPath('src/app.py'))!.map(n => n.id)).toContain('cite')
  })
})
