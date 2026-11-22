import { act, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { TraceabilityView } from './TraceabilityView'
import { api, type Analysis, type GraphEdge, type GraphNode, type KnowledgeGraph, type PropagationReport } from '../api'

vi.mock('../api', () => ({ api: { graph: vi.fn(), propagation: vi.fn(), traverse: vi.fn() } }))

// Synthetic contract fixture for UI interaction tests; never imported by the app.
const ref = { path: 'requirements.md', revision: 'revision-1', start_line: 1, end_line: 1 }
const nodes: GraphNode[] = [
  { id: 'r', kind: 'Requirement', label: 'Members may cancel.', source: ref, finding_id: null, review_status: null, attributes: { authorship: 'curated_demo' } },
  { id: 'a', kind: 'Assumption', label: 'A deadline became policy', source: null, finding_id: 'f', review_status: 'pending', attributes: {} },
  { id: 's', kind: 'SpecificationElement', label: 'Cancel before 24 hours.', source: { ...ref, path: 'spec.md' }, finding_id: null, review_status: null, attributes: {} },
  { id: 'c', kind: 'CodeArtifact', label: 'cancel', source: { ...ref, path: 'code.py' }, finding_id: null, review_status: null, attributes: { ast_extracted: true } },
  { id: 't', kind: 'TestArtifact', label: 'assert at line 1', source: { ...ref, path: 'test_code.py' }, finding_id: null, review_status: null, attributes: { structure_kind: 'assertion' } },
  { id: 'e', kind: 'Evidence', label: 'Requirement evidence', source: ref, finding_id: null, review_status: null, attributes: { quote: 'Members may cancel.' } },
]
const edge = (id: string, source: string, target: string, kind: GraphEdge['kind'] = 'PROPAGATES_TO'): GraphEdge => ({ id, source, target, kind, provenance: 'deterministic', verification: 'hypothesis', confidence: null, rule: 'fixture_alignment_v1', explanation: 'A curated semantic hypothesis, not a verified runtime dependency.', evidence_ids: ['e'] })
const graph: KnowledgeGraph = { analysis_id: 'run', revision: 'revision-1', schema_version: 1, nodes, edges: [edge('origin', 'a', 'r', 'DERIVED_FROM'), edge('as', 'a', 's'), edge('sc', 's', 'c'), edge('ct', 'c', 't')], warnings: ['Semantic links are hypotheses.'] }
const path = { node_ids: ['a', 's', 'c', 't'], edge_ids: ['as', 'sc', 'ct'], depth: 3, uncertain: true }
const report: PropagationReport = { finding_id: 'f', assumption_node_id: 'a', authorization: 'pending', paths: [path], affected_artifacts: ['spec.md', 'code.py', 'test_code.py'], max_depth: 3, truncated: false, promotions: [{ rule: 'promotion_v1', finding_id: 'f', path, evidence_ids: ['e'], explanation: 'The unresolved interpretation became an assertion.' }], impact_kind: 'graph_derived_potential', clarification_question: 'Do you authorize the deadline?' }
const analysis: Analysis = { id: 'run', created_at: '2026-11-18T00:00:00Z', mode: 'deterministic_demo', model: null, snapshot: { repository: 'fixture', revision: 'revision-1', branch: 'main', source: 'demo', scope: '', artifacts: [], warnings: [] }, findings: [{ id: 'f', title: 'A deadline became policy', category: 'policy', severity: 'high', rationale: 'Unresolved', alternatives: ['Allow later'], affected_artifacts: ['code.py'], impact: 'Potential', confidence: 0.9, evidence: [], status: 'pending', decisions: [] }] }

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.graph).mockResolvedValue(graph)
  vi.mocked(api.propagation).mockResolvedValue(report)
  vi.mocked(api.traverse).mockResolvedValue({ start: 'a', direction: 'upstream', paths: [{ node_ids: ['a', 'r'], edge_ids: ['origin'], depth: 1, uncertain: true }], truncated: false })
})

it('loads backend graph, displays promotion, and inspects exact source evidence', async () => {
  const user = userEvent.setup(), onSource = vi.fn()
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={onSource} />)
  expect(await screen.findByText('Potential assumption promotion')).toBeInTheDocument()
  expect(api.graph).toHaveBeenCalledWith('run')
  expect(api.propagation).toHaveBeenCalledWith('run', 'f', false)
  await user.click(screen.getByRole('button', { name: 'Inspect Requirement: Members may cancel.' }))
  const inspector = screen.getByRole('complementary', { name: 'Graph inspector' })
  expect(within(inspector).getByText('Members may cancel.', { selector: 'pre' })).toBeInTheDocument()
  await user.click(within(inspector).getAllByRole('button', { name: /requirements.md:L1/ })[0])
  expect(onSource).toHaveBeenCalledWith('requirements.md', 1, 1)
})

it('inspects relationship provenance and distinguishes unassigned confidence', async () => {
  const user = userEvent.setup()
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await user.click(await screen.findByRole('button', { name: /Inspect PROPAGATES_TO relationship: cancel to assert/ }))
  const inspector = screen.getByRole('complementary', { name: 'Graph inspector' })
  expect(within(inspector).getByText('deterministic')).toBeInTheDocument()
  expect(within(inspector).getByText('hypothesis')).toBeInTheDocument()
  expect(within(inspector).getByText('Not assigned')).toBeInTheDocument()
  expect(within(inspector).getByText(/not a verified runtime dependency/)).toBeInTheDocument()
})

it('queries upstream and explicitly opts into proposed relationships', async () => {
  const user = userEvent.setup()
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await user.click(await screen.findByRole('button', { name: 'Upstream' }))
  expect(api.traverse).toHaveBeenCalledWith('run', 'a', 'upstream', false)
  expect(await screen.findByText('upstream paths · 1')).toBeInTheDocument()
  await user.click(screen.getByRole('checkbox', { name: 'Include LLM-proposed links' }))
  await waitFor(() => expect(api.propagation).toHaveBeenCalledWith('run', 'f', true))
})

it('does not equate an approved or missing pattern with measured correctness', async () => {
  vi.mocked(api.propagation).mockResolvedValue({ ...report, authorization: 'approved', promotions: [] })
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  expect(await screen.findByText(/Explicit approval recorded/)).toBeInTheDocument()
  expect(screen.getByText(/No behavioral experiment was executed/)).toBeInTheDocument()
  expect(screen.queryByText('Potential assumption promotion')).not.toBeInTheDocument()
})

it('shows graph API errors without a fake canvas', async () => {
  vi.mocked(api.graph).mockRejectedValue(new Error('Graph unavailable'))
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Graph unavailable')
  expect(screen.queryByRole('button', { name: /Inspect Assumption/ })).not.toBeInTheDocument()
})

it('shows discovered relationships even when no unauthorized assumption is found', async () => {
  vi.mocked(api.graph).mockResolvedValue({ ...graph, edges: [edge('implementation', 'c', 's', 'IMPLEMENTS'), edge('test-target', 't', 'c', 'TESTS')] })
  render(<TraceabilityView analysis={{ ...analysis, findings: [] }} selectedFindingId="" onFinding={vi.fn()} onSource={vi.fn()} />)
  expect(await screen.findByRole('button', { name: 'Inspect Code: cancel' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Inspect TESTS relationship/ })).toBeInTheDocument()
  expect(api.propagation).not.toHaveBeenCalled()
})


it('does not show a node traversal result after switching to a relationship inspector', async () => {
  let resolveQuery!: (value: Awaited<ReturnType<typeof api.traverse>>) => void
  vi.mocked(api.traverse).mockReturnValue(new Promise(resolve => { resolveQuery = resolve }))
  const user = userEvent.setup()
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await user.click(await screen.findByRole('button', { name: 'Upstream' }))
  expect(screen.getByText('Querying graph…')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Inspect PROPAGATES_TO relationship: cancel to assert/ }))
  await act(async () => { resolveQuery({ start: 'a', direction: 'upstream', paths: [{ node_ids: ['a', 'r'], edge_ids: ['origin'], depth: 1, uncertain: true }], truncated: false }) })
  expect(screen.queryByText('upstream paths · 1')).not.toBeInTheDocument()
  expect(screen.queryByText('Querying graph…')).not.toBeInTheDocument()
  expect(within(screen.getByRole('complementary', { name: 'Graph inspector' })).getByText('PROPAGATES TO')).toBeInTheDocument()
})

it('provides an explicit empty graph state under the current query policy', async () => {
  vi.mocked(api.graph).mockResolvedValue({ ...graph, nodes: [], edges: [] })
  render(<TraceabilityView analysis={{ ...analysis, findings: [] }} selectedFindingId="" onFinding={vi.fn()} onSource={vi.fn()} />)
  expect(await screen.findByText('No visible provenance nodes under the current query policy.')).toHaveAttribute('role', 'status')
})
