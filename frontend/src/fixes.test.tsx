import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { api, type Analysis, type AreaMap } from './api'

vi.mock('./api', () => ({ api: { list: vi.fn(), get: vi.fn(), analyze: vi.fn(), decide: vi.fn(), graph: vi.fn(), propagation: vi.fn(), traverse: vi.fn(), assumptionMap: vi.fn(), link: vi.fn(), areas: vi.fn(), setArea: vi.fn(), llmStatus: vi.fn(), verifyLLM: vi.fn() } }))

const finding = (id: string, title: string, category: Analysis['findings'][number]['category']): Analysis['findings'][number] => ({ id, title, category, severity: 'high', rationale: 'r', alternatives: [], affected_artifacts: ['spec.md'], impact: 'i', confidence: 0.9, status: 'pending', decisions: [], evidence: [{ path: 'spec.md', start_line: 1, end_line: 1, quote: 'Cancel before 24 hours.', role: 'generated_decision' }] })
const fixture = (): Analysis => ({
  id: 'run-1', created_at: '2026-11-18T10:00:00Z', mode: 'deterministic_demo', model: null,
  snapshot: { repository: 'demo', branch: 'main', revision: 'abc1234', source: 'demo', scope: '', warnings: [], artifacts: [{ path: 'spec.md', kind: 'specification', content: 'Cancel before 24 hours.\n', size_bytes: 24 }] },
  findings: [finding('finding-1', 'Cancellation cutoff needs approval', 'policy'), finding('finding-2', 'Signing keys never rotate', 'security')],
})
const areas: AreaMap = {
  areas: [{ id: 'rules', label: 'Business rules', count: 1, open: 1 }, { id: 'security', label: 'Security & access', count: 1, open: 1 }],
  assignments: [{ finding_id: 'finding-1', area: 'rules', label: 'Business rules', origin: 'inferred', reason: 'x' }, { finding_id: 'finding-2', area: 'security', label: 'Security & access', origin: 'inferred', reason: 'x' }],
}

beforeEach(() => {
  vi.resetAllMocks()
  vi.mocked(api.llmStatus).mockResolvedValue({ configured: false, model: null, endpoint_scope: 'loopback', reachable: null, model_available: null, inference_verified: null, verified_at: null, error_code: null })
  vi.mocked(api.list).mockResolvedValue([{ id: 'run-1', created_at: '2026-11-18T10:00:00Z', repository: 'demo' }])
  vi.mocked(api.get).mockImplementation(async () => fixture())
  vi.mocked(api.areas).mockResolvedValue(areas)
  vi.mocked(api.assumptionMap).mockResolvedValue({ links: [], states: [], impact: {} })
})
afterEach(() => localStorage.clear())

describe('map scope and review target', () => {
  it('records a decision on the assumption shown in the map panel', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('group', { name: 'Scope by area' })
    await user.click(screen.getByRole('button', { name: 'Map' }))
    await user.click(within(screen.getByRole('group', { name: 'Scope by area' })).getByRole('button', { name: /Security & access/ }))
    const panel = screen.getByRole('complementary', { name: 'Selected assumption' })
    expect(panel).toHaveTextContent('Signing keys never rotate')
    await user.click(within(panel).getByRole('button', { name: 'Approve' }))
    expect(within(screen.getByRole('dialog')).getByText('Signing keys never rotate')).toBeInTheDocument()
  })

  it('opens the intended assumption from Activity while an area chip excludes it', async () => {
    const user = userEvent.setup()
    const data = fixture()
    data.findings[0].decisions = [{ id: 'd1', action: 'clarify', reviewer: 'Alex', note: 'Why?', created_at: '2026-11-18T11:00:00Z' }]
    vi.mocked(api.get).mockResolvedValue(data)
    render(<App />)
    await user.click(within(await screen.findByRole('group', { name: 'Scope by area' })).getByRole('button', { name: /Security & access/ }))
    await user.click(screen.getByRole('button', { name: 'Activity' }))
    await user.click(screen.getByRole('button', { name: 'Cancellation cutoff needs approval' }))
    const inspector = await screen.findByRole('region', { name: 'Assumption inspector' })
    await waitFor(() => expect(inspector).toHaveTextContent('Cancellation cutoff needs approval'))
  })

  it('does not offer downstream assumptions as upstream link targets', async () => {
    const user = userEvent.setup()
    vi.mocked(api.assumptionMap).mockResolvedValue({ links: [{ id: 'finding-1->finding-2', upstream_id: 'finding-1', downstream_id: 'finding-2', relation: 'builds_on', origin: 'curated', explanation: 'x', reviewer: null }], states: [], impact: {} })
    render(<App />)
    await screen.findByRole('group', { name: 'Scope by area' })
    await user.click(screen.getByRole('button', { name: 'Map' }))
    await user.click(within(screen.getByRole('region', { name: 'Assumption dependency map' })).getByRole('button', { name: /ASM-001/ }))
    await user.click(screen.getByRole('button', { name: 'Link to an upstream assumption' }))
    expect(within(screen.getByLabelText('This assumption depends on')).queryByRole('option', { name: /Signing keys/ })).not.toBeInTheDocument()
  })
})

describe('deep links and loading', () => {
  it('writes the view and review into the URL and reopens a linked review', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('group', { name: 'Scope by area' })
    await user.click(screen.getByRole('button', { name: 'Map' }))
    await waitFor(() => expect(window.location.search).toBe('?review=run-1&view=map'))
  })

  it('loads the review named in the URL', async () => {
    window.history.replaceState(null, '', '/?review=run-0')
    render(<App />)
    await screen.findByRole('group', { name: 'Scope by area' })
    expect(api.get).toHaveBeenCalledWith('run-0')
  })

  it('shows a retryable error when dependency states fail to load', async () => {
    const user = userEvent.setup()
    vi.mocked(api.assumptionMap).mockRejectedValueOnce(new Error('down'))
    render(<App />)
    await screen.findByRole('group', { name: 'Scope by area' })
    await user.click(screen.getByRole('button', { name: 'Map' }))
    await user.click(await screen.findByRole('button', { name: 'Retry' }))
    await waitFor(() => expect(screen.queryByText(/Dependency states could not be loaded/)).not.toBeInTheDocument())
    expect(api.assumptionMap).toHaveBeenCalledTimes(2)
  })
})
