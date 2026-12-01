import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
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
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear() })
// The overview groups records by file by default; these tests cover the exact "All records" view.
const showAllRecords = async () => { fireEvent.click(await screen.findByRole('button', { name: 'Graph filters' })); fireEvent.click(screen.getByRole('checkbox', { name: 'Group records by file' })); fireEvent.click(screen.getByRole('button', { name: 'Done' })) }

it('loads backend graph, displays promotion, and inspects exact source evidence', async () => {
  const user = userEvent.setup(), onSource = vi.fn()
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={onSource} />)
  await screen.findByRole('button', { name: 'Inspect Assumption: A deadline became policy' })
  await user.click(screen.getByRole('button', { name: 'Toggle graph inspector' })); await user.click(screen.getByRole('tab', { name: 'Impact' }))
  expect(screen.getByText('Potential assumption promotion')).toBeInTheDocument()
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
  await screen.findByRole('button', { name: 'Inspect Assumption: A deadline became policy' })
  await user.click(screen.getByRole('button', { name: 'Toggle graph inspector' }))
  await user.click(screen.getByRole('button', { name: 'Upstream' }))
  expect(api.traverse).toHaveBeenCalledWith('run', 'a', 'upstream', false)
  expect(await screen.findByText('upstream paths · 1')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Graph filters' }))
  await user.click(screen.getByRole('checkbox', { name: 'Include LLM-proposed links' }))
  await user.click(screen.getByRole('button', { name: 'Done' }))
  await waitFor(() => expect(api.propagation).toHaveBeenCalledWith('run', 'f', true))
})

it('does not equate an approved or missing pattern with measured correctness', async () => {
  vi.mocked(api.propagation).mockResolvedValue({ ...report, authorization: 'approved', promotions: [] })
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await screen.findByRole('button', { name: 'Inspect Assumption: A deadline became policy' })
  await userEvent.click(screen.getByRole('button', { name: 'Toggle graph inspector' })); await userEvent.click(screen.getByRole('tab', { name: 'Impact' }))
  expect(screen.getByText(/Explicit approval recorded/)).toBeInTheDocument()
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
  await screen.findByRole('button', { name: 'Inspect Assumption: A deadline became policy' })
  await user.click(screen.getByRole('button', { name: 'Toggle graph inspector' }))
  await user.click(screen.getByRole('button', { name: 'Upstream' }))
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

function nodePositions() {
  return new Map([...document.querySelectorAll('[data-graph-node]')].map(node => [node.getAttribute('data-graph-node'), node.getAttribute('transform')]))
}
function keptPositions(before: Map<string | null, string | null>) {
  const now = nodePositions()
  return [...before].filter(([id]) => now.has(id)).every(([id, at]) => now.get(id) === at)
}
function cameraState() {
  const frame = screen.getByRole('region', { name: /Graph canvas/ })
  return [frame.getAttribute('data-graph-x'), frame.getAttribute('data-graph-y'), frame.getAttribute('data-graph-scale')]
}

it('keeps selection, camera and layout stable across panel toggles, resize and display filtering', async () => {
  const user = userEvent.setup()
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await screen.findByRole('button', { name: 'Inspect Assumption: A deadline became policy' })
  expect(screen.queryByRole('complementary', { name: 'Graph inspector' })).not.toBeInTheDocument()
  const frame = screen.getByRole('region', { name: /Graph canvas/ })
  frame.focus(); await user.keyboard('{ArrowRight}{ArrowDown}')
  await user.click(screen.getByRole('button', { name: /Inspect PROPAGATES_TO relationship: cancel to assert/ }))
  const before = cameraState(), layoutBefore = nodePositions()
  await user.click(screen.getByRole('button', { name: 'Close graph inspector' }))
  expect(cameraState()).toEqual(before)
  await user.click(screen.getByRole('button', { name: 'Toggle graph inspector' }))
  const resizer = screen.getByRole('separator', { name: 'Resize graph inspector' })
  resizer.focus(); await user.keyboard('{ArrowLeft}{ArrowLeft}')
  expect(resizer).toHaveAttribute('aria-valuenow', '352')
  expect(localStorage.getItem('trustlens.graphInspectorWidth')).toBe('352')
  expect(cameraState()).toEqual(before)
  await user.click(screen.getByRole('button', { name: 'Graph filters' }))
  await user.selectOptions(screen.getByLabelText('Filter displayed relationships'), 'DERIVED_FROM')
  expect(screen.getByRole('button', { name: 'Focus selected graph item' })).toBeDisabled()
  await user.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.queryByRole('button', { name: /Inspect PROPAGATES_TO relationship: cancel to assert/ })).not.toBeInTheDocument()
  expect(screen.getByText(/This selection is outside the current canvas filter/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Graph filters' }))
  await user.selectOptions(screen.getByLabelText('Filter displayed relationships'), 'all')
  await user.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.getByRole('button', { name: /Inspect PROPAGATES_TO relationship: cancel to assert/ })).toHaveAttribute('aria-pressed', 'true')
  expect(cameraState()).toEqual(before)
  expect(keptPositions(layoutBefore)).toBe(true)
  expect(api.graph).toHaveBeenCalledTimes(1)
  expect(api.propagation).toHaveBeenCalledTimes(1)
})

it('preserves the camera and restores per-assumption selection without repeating cached requests', async () => {
  const secondNode: GraphNode = { ...nodes[1], id: 'a2', finding_id: 'f2', label: 'Second candidate' }
  const data = { ...analysis, findings: [...analysis.findings, { ...analysis.findings[0], id: 'f2', title: 'Second candidate' }] }
  vi.mocked(api.graph).mockResolvedValue({ ...graph, nodes: [...nodes, secondNode] })
  vi.mocked(api.propagation).mockImplementation(async (_, finding) => finding === 'f2' ? { ...report, finding_id: 'f2', assumption_node_id: 'a2' } : report)
  const user = userEvent.setup(), { rerender } = render(<TraceabilityView analysis={data} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await user.click(await screen.findByRole('button', { name: 'Inspect Requirement: Members may cancel.' }))
  const frame = screen.getByRole('region', { name: /Graph canvas/ })
  frame.focus(); await user.keyboard('{ArrowRight}')
  const before = cameraState()
  rerender(<TraceabilityView analysis={data} selectedFindingId="f2" onFinding={vi.fn()} onSource={vi.fn()} />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Inspect Assumption: Second candidate' })).toHaveAttribute('aria-pressed', 'true'))
  expect(cameraState()).toEqual(before)
  rerender(<TraceabilityView analysis={data} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await waitFor(() => expect(screen.getByRole('button', { name: 'Inspect Requirement: Members may cancel.' })).toHaveAttribute('aria-pressed', 'true'))
  expect(cameraState()).toEqual(before)
  expect(api.graph).toHaveBeenCalledTimes(1)
  expect(api.propagation).toHaveBeenCalledTimes(2)
})

it('keeps hidden/collapsed queries valid and uses accessible inspector tabs', async () => {
  const user = userEvent.setup()
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await screen.findByRole('button', { name: 'Inspect Assumption: A deadline became policy' })
  await user.click(screen.getByRole('button', { name: 'Toggle graph inspector' }))
  await user.click(screen.getByRole('button', { name: 'Upstream' }))
  await screen.findByText('upstream paths · 1')
  await user.click(screen.getByRole('button', { name: 'Close graph inspector' }))
  await user.click(screen.getByRole('button', { name: 'Toggle graph inspector' }))
  expect(screen.getByText('upstream paths · 1')).toBeInTheDocument()
  screen.getByRole('tab', { name: 'Details' }).focus()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('tab', { name: 'Impact' })).toHaveAttribute('aria-selected', 'true')
  expect(screen.getByRole('tabpanel')).toHaveTextContent('No behavioral experiment was executed')
  await user.keyboard('{End}')
  expect(screen.getByRole('tab', { name: 'Notes (1)' })).toHaveFocus()
  expect(screen.getByRole('tabpanel')).toHaveTextContent('canvas only')
  expect(api.traverse).toHaveBeenCalledTimes(1)
})

it('uses a mobile inspector dialog without remounting the canvas or losing tab/selection state', async () => {
  const user = userEvent.setup()
  render(<TraceabilityView narrow analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await screen.findByRole('button', { name: 'Inspect Assumption: A deadline became policy' })
  const frame = screen.getByRole('region', { name: /Graph canvas/ })
  frame.focus(); await user.keyboard('{ArrowDown}')
  const before = cameraState()
  const node = screen.getByRole('button', { name: 'Inspect Code: cancel' })
  await user.click(node)
  const dialog = screen.getByRole('dialog', { name: 'Graph inspector' })
  await user.click(within(dialog).getByRole('tab', { name: 'Impact' }))
  expect(within(dialog).getByText('Potential assumption promotion')).toBeInTheDocument()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(cameraState()).toEqual(before)
  expect(screen.getByRole('region', { name: /Graph canvas/ })).toBe(frame)
  expect(node).toHaveAttribute('aria-pressed', 'true')
  await user.click(screen.getByRole('button', { name: 'Toggle graph inspector' }))
  expect(screen.getByRole('tab', { name: 'Impact' })).toHaveFocus()
})

it('keeps mobile relationship controls available without changing the traversal policy silently', async () => {
  const user = userEvent.setup()
  render(<TraceabilityView narrow analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await screen.findByRole('button', { name: 'Inspect Assumption: A deadline became policy' })
  await user.click(screen.getByRole('button', { name: 'Graph filters' }))
  await user.selectOptions(screen.getByLabelText('Filter displayed relationships'), 'DERIVED_FROM')
  expect(api.propagation).toHaveBeenCalledTimes(1)
  await user.click(screen.getByLabelText('Include LLM-proposed links'))
  await waitFor(() => expect(api.propagation).toHaveBeenCalledWith('run', 'f', true))
  await user.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.queryByRole('button', { name: /Inspect PROPAGATES_TO relationship/ })).not.toBeInTheDocument()
  expect(api.graph).toHaveBeenCalledTimes(1)
  await user.click(screen.getByRole('button', { name: 'Toggle graph inspector' }))
  await user.click(screen.getByRole('tab', { name: 'Notes (1)' }))
  expect(screen.getByRole('tabpanel')).toHaveTextContent('included as hypotheses, not verified relationships')
})

it('resizes the inspector with pointer capture and stops after release', async () => {
  class TestPointerEvent extends MouseEvent {
    pointerId: number
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1 }
  }
  vi.stubGlobal('PointerEvent', TestPointerEvent)
  const user = userEvent.setup()
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await screen.findByRole('button', { name: 'Inspect Assumption: A deadline became policy' })
  await user.click(screen.getByRole('button', { name: 'Toggle graph inspector' }))
  const separator = screen.getByRole('separator', { name: 'Resize graph inspector' })
  separator.setPointerCapture = vi.fn(); separator.hasPointerCapture = vi.fn(() => true); separator.releasePointerCapture = vi.fn()
  vi.spyOn(separator.parentElement!, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600, toJSON() {} })
  const before = cameraState()
  fireEvent.pointerDown(separator, { button: 0, pointerId: 3, clientX: 680 })
  fireEvent.pointerMove(separator, { pointerId: 3, clientX: 560 })
  expect(separator).toHaveAttribute('aria-valuenow', '440')
  expect(separator.setPointerCapture).toHaveBeenCalledWith(3)
  fireEvent.pointerUp(separator, { pointerId: 3 })
  fireEvent.pointerMove(separator, { pointerId: 3, clientX: 800 })
  expect(separator).toHaveAttribute('aria-valuenow', '440')
  expect(cameraState()).toEqual(before)
})

it('retains an existing node selection when the proposed-link policy changes', async () => {
  const user = userEvent.setup()
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  const requirement = await screen.findByRole('button', { name: 'Inspect Requirement: Members may cancel.' })
  await user.click(requirement)
  const before = cameraState()
  await user.click(screen.getByRole('button', { name: 'Graph filters' }))
  await user.click(screen.getByLabelText('Include LLM-proposed links'))
  await user.click(screen.getByRole('button', { name: 'Done' }))
  await waitFor(() => expect(api.propagation).toHaveBeenCalledWith('run', 'f', true))
  await waitFor(() => expect(screen.getByRole('region', { name: /Graph canvas/ })).toHaveAttribute('aria-busy', 'false'))
  expect(requirement).toHaveAttribute('aria-pressed', 'true')
  expect(cameraState()).toEqual(before)
  await user.click(screen.getByRole('button', { name: 'Graph filters' }))
  await user.click(screen.getByLabelText('Include LLM-proposed links'))
  await user.click(screen.getByRole('button', { name: 'Done' }))
  await waitFor(() => expect(screen.getByRole('region', { name: /Graph canvas/ })).toHaveAttribute('aria-busy', 'false'))
  expect(requirement).toHaveAttribute('aria-pressed', 'true')
  expect(api.graph).toHaveBeenCalledTimes(1)
  expect(api.propagation).toHaveBeenCalledTimes(2)
})

it('opens a complete overview independently of propagation, including citations, isolated nodes and LLM proposals', async () => {
  const isolated: GraphNode = { ...nodes[3], id: 'isolated', label: 'Unconnected file' }
  const proposed = { ...edge('proposal', 'r', 'isolated', 'IMPLEMENTS'), provenance: 'llm_proposed' as const }
  const citation = { ...edge('citation', 'e', 'a', 'SUPPORTS'), provenance: 'observed' as const, verification: 'observed' as const }
  vi.mocked(api.graph).mockResolvedValue({ ...graph, nodes: [...nodes, isolated], edges: [...graph.edges, citation, proposed] })
  render(<TraceabilityView mode="overview" analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await showAllRecords()
  await screen.findByRole('button', { name: 'Inspect Code: Unconnected file' })
  expect(screen.getByRole('button', { name: 'Inspect Evidence: Requirement evidence' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Inspect SUPPORTS relationship/ })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Inspect IMPLEMENTS relationship/ })).toBeInTheDocument()
  expect(screen.getByRole('status', { name: /7 persisted nodes/ })).toHaveTextContent('7 of 7 nodes')
  // Query policy lives in the controls dialog in overview: it changes queries, not the canvas.
  fireEvent.click(screen.getByRole('button', { name: 'Graph filters' }))
  expect(screen.getByLabelText('Include LLM-proposed links in graph queries')).not.toBeChecked()
  expect(api.propagation).not.toHaveBeenCalled()
  expect(api.graph).toHaveBeenCalledTimes(1)
})

it('preserves per-mode selection, filters and camera while reusing graph requests and layout', async () => {
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) { return this.classList.contains('graph-scroll') ? 900 : 0 })
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) { return this.classList.contains('graph-scroll') ? 600 : 0 })
  const user = userEvent.setup(), onFinding = vi.fn()
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={onFinding} onSource={vi.fn()} />)
  await user.click(await screen.findByRole('button', { name: 'Inspect Code: cancel' }))
  const frame = screen.getByRole('region', { name: /Graph canvas/ })
  frame.focus(); await user.keyboard('{ArrowLeft}')
  const focusedCamera = cameraState(), layoutBefore = nodePositions()
  await user.click(screen.getByRole('button', { name: 'Overview' }))
  await showAllRecords()
  await user.click(await screen.findByRole('button', { name: 'Inspect Evidence: Requirement evidence' }))
  frame.focus(); await user.keyboard('{ArrowDown}{ArrowRight}')
  const overviewCamera = cameraState()
  await user.click(screen.getByRole('button', { name: 'Assumption' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Inspect Code: cancel' })).toHaveAttribute('aria-pressed', 'true'))
  expect(cameraState()).toEqual(focusedCamera)
  await user.click(screen.getByRole('button', { name: 'Overview' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Inspect Evidence: Requirement evidence' })).toHaveAttribute('aria-pressed', 'true'))
  expect(cameraState()).toEqual(overviewCamera)
  await user.type(screen.getByRole('searchbox', { name: 'Search overview nodes' }), 'curated_demo')
  expect(screen.getByRole('status', { name: /6 persisted nodes/ })).toHaveTextContent('1 of 6 nodes')
  expect(screen.getByText(/This selection is outside the current canvas filter/)).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Graph filters' }))
  await user.click(screen.getByRole('button', { name: 'Clear overview filters' }))
  await user.selectOptions(screen.getByLabelText('Filter overview node type'), 'Evidence')
  await user.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.queryByRole('button', { name: 'Inspect Code: cancel' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Assumption' }))
  await screen.findByRole('button', { name: 'Inspect Code: cancel' })
  await user.click(screen.getByRole('button', { name: 'Overview' }))
  await screen.findByRole('button', { name: 'Inspect Evidence: Requirement evidence' })
  expect(screen.queryByRole('button', { name: 'Inspect Code: cancel' })).not.toBeInTheDocument()
  expect(api.graph).toHaveBeenCalledTimes(1)
  expect(api.propagation).toHaveBeenCalledTimes(1)
  expect(keptPositions(layoutBefore)).toBe(true)
})

it('navigates from overview candidate inspection to focused provenance and restores overview context', async () => {
  const user = userEvent.setup(), onFinding = vi.fn()
  render(<TraceabilityView analysis={analysis} selectedFindingId="f" onFinding={onFinding} onSource={vi.fn()} />)
  await screen.findByRole('button', { name: 'Inspect Assumption: A deadline became policy' })
  await user.click(screen.getByRole('button', { name: 'Overview' }))
  await user.click(await screen.findByRole('button', { name: 'Inspect Assumption: A deadline became policy' }))
  await user.click(screen.getByRole('button', { name: 'Focused provenance: A deadline became policy' }))
  expect(onFinding).toHaveBeenCalledWith('f')
  await waitFor(() => expect(screen.getByRole('button', { name: 'Assumption' })).toHaveAttribute('aria-pressed', 'true'))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Inspect Assumption: A deadline became policy' })).toHaveAttribute('aria-pressed', 'true'))
  expect(screen.getByLabelText('Graph assumption')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Overview' }))
  await waitFor(() => expect(screen.getByRole('button', { name: 'Inspect Assumption: A deadline became policy' })).toHaveAttribute('aria-pressed', 'true'))
  await user.click(screen.getByRole('tab', { name: 'Impact' }))
  expect(screen.getByRole('tabpanel')).toHaveTextContent('not a causal finding or human authorization')
  expect(screen.queryByText('Potential assumption promotion')).not.toBeInTheDocument()
})

it('filters overview links without silently changing query policy, including on mobile', async () => {
  const user = userEvent.setup()
  vi.mocked(api.graph).mockResolvedValue({ ...graph, edges: [...graph.edges, { ...edge('citation', 'e', 'a', 'SUPPORTS'), verification: 'observed', provenance: 'observed' }] })
  render(<TraceabilityView narrow mode="overview" analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await showAllRecords()
  await screen.findByRole('button', { name: 'Inspect Evidence: Requirement evidence' })
  await user.click(screen.getByRole('button', { name: 'Graph filters' }))
  await user.selectOptions(screen.getByLabelText('Filter overview relationship certainty'), 'observed')
  await user.click(screen.getByRole('button', { name: 'Done' }))
  expect(screen.queryByRole('button', { name: /Inspect PROPAGATES_TO relationship/ })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Inspect Evidence: Requirement evidence' }))
  const inspector = screen.getByRole('dialog', { name: 'Graph inspector' })
  expect(within(inspector).getByText('Members may cancel.', { selector: 'pre' })).toBeInTheDocument()
  await user.click(within(inspector).getByRole('button', { name: 'Upstream' }))
  await waitFor(() => expect(api.traverse).toHaveBeenCalledWith('run', 'e', 'upstream', false))
  expect(api.propagation).not.toHaveBeenCalled()
})

it('never renders the previous review graph under a newly selected review while loading', async () => {
  const props = { mode: 'overview' as const, analysis, selectedFindingId: 'f', onFinding: vi.fn(), onSource: vi.fn() }
  const { rerender } = render(<TraceabilityView {...props} />)
  await showAllRecords()
  await screen.findByRole('button', { name: 'Inspect Evidence: Requirement evidence' })
  vi.mocked(api.graph).mockReturnValue(new Promise(() => {}))
  rerender(<TraceabilityView {...props} analysis={{ ...analysis, id: 'other-review' }} />)
  expect(screen.queryByRole('button', { name: /Inspect Evidence/ })).not.toBeInTheDocument()
  expect(api.graph).toHaveBeenLastCalledWith('other-review')
})

it('dismisses overview filter controls without closing the desktop inspector or losing selection', async () => {
  const user = userEvent.setup()
  render(<TraceabilityView mode="overview" analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  await showAllRecords()
  const evidence = await screen.findByRole('button', { name: 'Inspect Evidence: Requirement evidence' })
  await user.click(evidence)
  await user.click(screen.getByRole('button', { name: 'Graph filters' }))
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
  expect(screen.getByRole('complementary', { name: 'Graph inspector' })).toBeInTheDocument()
  expect(evidence).toHaveAttribute('aria-pressed', 'true')
  expect(screen.getByRole('button', { name: 'Graph filters' })).toHaveFocus()
})

it('groups the overview by file, expands a file on click and collapses it again', async () => {
  const user = userEvent.setup()
  const extra: GraphNode = { ...nodes[3], id: 'c2', label: 'refund', source: { ...ref, path: 'code.py' } }
  vi.mocked(api.graph).mockResolvedValue({ ...graph, nodes: [...nodes, extra], edges: [...graph.edges, edge('sc2', 's', 'c2')] })
  render(<TraceabilityView mode="overview" analysis={analysis} selectedFindingId="f" onFinding={vi.fn()} onSource={vi.fn()} />)
  const file = await screen.findByRole('button', { name: 'Expand Code file code.py with 2 grouped records' })
  expect(screen.queryByRole('button', { name: 'Inspect Code: cancel' })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Inspect Evidence/ })).not.toBeInTheDocument()
  expect(screen.getByRole('status', { name: /7 persisted nodes/ })).toHaveTextContent('7 of 7 nodes')
  await user.click(file)
  expect(await screen.findByRole('button', { name: 'Inspect Code: cancel' })).toBeInTheDocument()
  expect(screen.getByRole('button', { name: 'Inspect Code: refund' })).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Collapse all (1)' }))
  expect(await screen.findByRole('button', { name: 'Expand Code file code.py with 2 grouped records' })).toBeInTheDocument()
  expect(api.graph).toHaveBeenCalledTimes(1)
})
