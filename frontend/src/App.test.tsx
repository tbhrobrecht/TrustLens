import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { api, type Analysis } from './api'

vi.mock('./api', () => ({ api: { list: vi.fn(), get: vi.fn(), analyze: vi.fn(), decide: vi.fn(), graph: vi.fn(), propagation: vi.fn(), traverse: vi.fn() } }))

const fixture: Analysis = {
  id: 'run-1', created_at: '2026-11-18T10:00:00Z', mode: 'deterministic_demo', model: null,
  snapshot: { repository: 'trustlens / booking-service', branch: 'local-demo', revision: 'abc1234', source: 'demo', scope: '', warnings: [], artifacts: [
    { path: 'requirements.md', kind: 'requirements', content: 'Members may cancel.\n', size_bytes: 20 },
    { path: 'specification.md', kind: 'specification', content: 'Cancel before 24 hours.\n', size_bytes: 24 },
  ] },
  findings: [{ id: 'finding-1', title: 'Cancellation cutoff needs approval', category: 'policy', severity: 'high', rationale: 'A generated deadline was not authorized.', alternatives: ['Allow cancellation until start.'], affected_artifacts: ['specification.md'], impact: 'Members may be blocked.', confidence: 0.9, status: 'pending', decisions: [], evidence: [
    { path: 'requirements.md', start_line: 1, end_line: 1, quote: 'Members may cancel.', role: 'human_requirement' },
    { path: 'specification.md', start_line: 1, end_line: 1, quote: 'Cancel before 24 hours.', role: 'generated_decision' },
  ] }],
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.list).mockResolvedValue([{ id: fixture.id, created_at: fixture.created_at, repository: fixture.snapshot.repository }])
  vi.mocked(api.get).mockResolvedValue(structuredClone(fixture))
})

describe('review workflow', () => {
  it('opens persisted graph data from the existing finding detail', async () => {
    const user = userEvent.setup()
    vi.mocked(api.graph).mockResolvedValue({ analysis_id: fixture.id, revision: fixture.snapshot.revision, schema_version: 1, nodes: [{ id: 'a', kind: 'Assumption', label: fixture.findings[0].title, source: null, finding_id: fixture.findings[0].id, review_status: 'pending', attributes: { confidence: 0.9 } }], edges: [], warnings: [] })
    vi.mocked(api.propagation).mockResolvedValue({ finding_id: fixture.findings[0].id, assumption_node_id: 'a', authorization: 'pending', paths: [], affected_artifacts: [], max_depth: 0, truncated: false, promotions: [], impact_kind: 'graph_derived_potential', clarification_question: 'Do you authorize the deadline?' })
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Trace provenance' }))
    expect(await screen.findByText('1 persisted nodes · 0 relationships')).toBeInTheDocument()
    expect(api.graph).toHaveBeenCalledWith(fixture.id)
    expect(screen.getByRole('heading', { name: /Traceability graph/ })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `Inspect Assumption: ${fixture.findings[0].title}` })).toBeInTheDocument()
    expect(screen.getByText('0.9 · uncalibrated')).toBeInTheDocument()
  })

  it('labels demo hypotheses and opens exact source evidence', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(await screen.findByText('Deterministic demo')).toBeInTheDocument()
    expect(screen.getByText('Hypothesis')).toBeInTheDocument()
    const evidenceButton = screen.getAllByRole('button').find(b => b.textContent?.includes('requirements.md') && b.textContent.includes('L1'))!
    await user.click(evidenceButton)
    expect(screen.getByRole('table', { name: 'Source of requirements.md' })).toHaveTextContent('Members may cancel.')
  })

  it('requires an explicit human note and saves the action through the API', async () => {
    const user = userEvent.setup()
    const saved = structuredClone(fixture)
    saved.findings[0].status = 'approved'
    saved.findings[0].decisions = [{ id: 'decision-1', action: 'approved', reviewer: 'Alex', note: 'Approved for pilot.', created_at: fixture.created_at }]
    vi.mocked(api.decide).mockResolvedValue(saved)
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Record decision' })).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Reviewer name'), 'Alex')
    await user.type(within(dialog).getByLabelText('Decision note'), 'Approved for pilot.')
    await user.click(within(dialog).getByRole('button', { name: 'Record decision' }))
    await waitFor(() => expect(api.decide).toHaveBeenCalledWith('run-1', 'finding-1', { action: 'approved', reviewer: 'Alex', note: 'Approved for pilot.' }))
    expect(await screen.findByText('Human decision recorded. The original analysis is preserved.')).toBeInTheDocument()
    expect(screen.getByText('Human decision history')).toBeInTheDocument()
  })

  it('filters findings by search and status', async () => {
    render(<App />)
    await screen.findByText('Deterministic demo')
    fireEvent.change(screen.getByRole('textbox', { name: 'Search assumptions' }), { target: { value: 'nonexistent' } })
    expect(screen.getByText('No matching assumptions')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('textbox', { name: 'Search assumptions' }), { target: { value: '' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by review status' }), { target: { value: 'approved' } })
    expect(screen.getByText('No matching assumptions')).toBeInTheDocument()
  })

  it('does not fabricate a completed analysis before the demo is run', async () => {
    vi.mocked(api.list).mockResolvedValue([])
    vi.mocked(api.analyze).mockResolvedValue(fixture)
    const user = userEvent.setup()
    render(<App />)
    expect(await screen.findByText(/Nothing has been analyzed yet/)).toBeInTheDocument()
    expect(api.analyze).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /Explore the demo/ }))
    expect(await screen.findByText('Deterministic demo')).toBeInTheDocument()
    expect(api.analyze).toHaveBeenCalledWith({ source: 'demo', repository_url: '', branch: 'main', scope: '', max_files: 30 })
  })

  it('shows failures without claiming analysis succeeded', async () => {
    vi.mocked(api.list).mockRejectedValue(new Error('Backend unavailable'))
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Backend unavailable')
    expect(screen.queryByText('Deterministic demo')).not.toBeInTheDocument()
  })
})
