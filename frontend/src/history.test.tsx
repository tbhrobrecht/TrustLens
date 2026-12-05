import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { api, type Analysis, type AnalysisHistory } from './api'

vi.mock('./api', () => ({ api: { list: vi.fn(), get: vi.fn(), analyze: vi.fn(), decide: vi.fn(), graph: vi.fn(), propagation: vi.fn(), traverse: vi.fn(), assumptionMap: vi.fn(), link: vi.fn(), areas: vi.fn(), setArea: vi.fn(), history: vi.fn(), carryOver: vi.fn() } }))

const fixture: Analysis = {
  id: 'run-2', created_at: '2026-11-19T10:00:00Z', mode: 'deterministic_demo', model: null,
  snapshot: { repository: 'trustlens / booking-service', branch: 'local-demo', revision: 'def5678', source: 'demo', scope: '', warnings: [], artifacts: [] },
  findings: [{ id: 'finding-1', title: 'Cancellation cutoff needs approval', category: 'policy', severity: 'high', rationale: 'A generated deadline was not authorized.', alternatives: ['Allow cancellation until start.'], affected_artifacts: ['specification.md'], impact: 'Members may be blocked.', confidence: 0.9, status: 'pending', decisions: [], evidence: [
    { path: 'requirements.md', start_line: 1, end_line: 1, quote: 'Members may cancel.', role: 'human_requirement' },
    { path: 'specification.md', start_line: 4, end_line: 4, quote: 'Cancel before 24 hours.', role: 'generated_decision' },
  ] }],
}
const prior = { analysis_id: 'run-1', analysis_created_at: '2026-11-18T10:00:00Z', revision: 'abc1234def', branch: 'local-demo', finding_id: 'old-1', decision_id: 'd-1', action: 'approved' as const, reviewer: 'Alex', note: 'Product confirmed the cutoff.', created_at: '2026-11-18T11:00:00Z' }
const history = (status: 'carried' | 'suspect'): AnalysisHistory => ({ analysis_id: 'run-2', repository: 'trustlens / booking-service', compared_analyses: 1, findings: [{ finding_id: 'finding-1', status, fingerprint: 'f', evidence_hash: 'h', prior, changes: status === 'suspect' ? [{ kind: 'moved', role: 'generated_decision', path: 'specification.md', before: 'L1', after: 'L4' }] : [] }] })

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.list).mockResolvedValue([{ id: fixture.id, created_at: fixture.created_at, repository: fixture.snapshot.repository }])
  vi.mocked(api.get).mockResolvedValue(structuredClone(fixture))
})

describe('decisions across reviews', () => {
  it('suggests a carried decision and records it only after an explicit, named acceptance', async () => {
    const user = userEvent.setup()
    vi.mocked(api.history).mockResolvedValue(history('carried'))
    const saved = structuredClone(fixture)
    saved.findings[0].status = 'approved'
    saved.findings[0].decisions = [{ id: 'd-2', action: 'approved', reviewer: 'Sam', note: 'Carried over prior decision d-1', created_at: '2026-11-19T11:00:00Z' }]
    vi.mocked(api.carryOver).mockResolvedValue(saved)
    render(<App />)
    const list = await screen.findByRole('region', { name: 'Candidate assumptions' })
    expect(await within(list).findByText('Previously approved')).toBeInTheDocument()
    const banner = screen.getByRole('region', { name: 'Prior review' })
    expect(banner).toHaveTextContent('Previously approved in an earlier review')
    expect(banner).toHaveTextContent('Alex')
    expect(banner).toHaveTextContent('Product confirmed the cutoff.')
    expect(api.decide).not.toHaveBeenCalled()
    await user.click(within(banner).getByRole('button', { name: 'Accept prior decision' }))
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('button', { name: 'Record carried decision' })).toBeDisabled()
    await user.type(within(dialog).getByLabelText('Reviewer name'), 'Sam')
    await user.click(within(dialog).getByRole('button', { name: 'Record carried decision' }))
    await waitFor(() => expect(api.carryOver).toHaveBeenCalledWith('run-2', 'finding-1', { reviewer: 'Sam', note: '' }))
    expect(await screen.findByText('Prior decision accepted and recorded as a new decision under your name.')).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Prior review' })).not.toBeInTheDocument()
    expect(within(list).queryByText('Previously approved')).not.toBeInTheDocument()
  })

  it('flags suspect decisions, lists what changed and asks for a fresh review', async () => {
    const user = userEvent.setup()
    vi.mocked(api.history).mockResolvedValue(history('suspect'))
    render(<App />)
    const list = await screen.findByRole('region', { name: 'Candidate assumptions' })
    expect(await within(list).findByText('Suspect: evidence changed')).toBeInTheDocument()
    const banner = screen.getByRole('region', { name: 'Prior review' })
    expect(banner).toHaveTextContent('Suspect: evidence changed since approved')
    expect(banner).toHaveTextContent('generated decision in specification.md moved L1 → L4')
    expect(within(banner).queryByRole('button', { name: 'Accept prior decision' })).not.toBeInTheDocument()
    await user.click(within(banner).getByRole('button', { name: 'Review again' }))
    expect(within(screen.getByRole('dialog')).getByText('Approve assumption')).toBeInTheDocument()
    expect(api.carryOver).not.toHaveBeenCalled()
  })

  it('keeps reviewing usable when history is unavailable', async () => {
    vi.mocked(api.history).mockRejectedValue(new Error('offline'))
    render(<App />)
    expect(await screen.findByRole('heading', { name: 'Cancellation cutoff needs approval', level: 2 })).toBeInTheDocument()
    expect(screen.queryByRole('region', { name: 'Prior review' })).not.toBeInTheDocument()
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
  })
})
