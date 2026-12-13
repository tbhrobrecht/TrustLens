import { fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import App from './App'
import { api, type Analysis } from './api'

vi.mock('./api', () => ({ api: { list: vi.fn(), get: vi.fn(), analyze: vi.fn(), decide: vi.fn(), graph: vi.fn(), propagation: vi.fn(), traverse: vi.fn(), assumptionMap: vi.fn(), link: vi.fn(), areas: vi.fn(), setArea: vi.fn(), llmStatus: vi.fn(), verifyLLM: vi.fn(), coverage: vi.fn(), agreement: vi.fn() } }))
import type { AssumptionMap as ChainMap } from './api'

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
  vi.mocked(api.llmStatus).mockResolvedValue({ configured: false, model: null, endpoint_scope: 'loopback', reachable: null, model_available: null, inference_verified: null, verified_at: null, error_code: null })
  vi.mocked(api.list).mockResolvedValue([{ id: fixture.id, created_at: fixture.created_at, repository: fixture.snapshot.repository }])
  vi.mocked(api.get).mockResolvedValue(structuredClone(fixture))
})
afterEach(() => { vi.unstubAllGlobals(); localStorage.clear(); window.history.replaceState(null, '', '/') })

describe('assumption map', () => {
  const chained = () => {
    const data = structuredClone(fixture)
    data.findings.push({ ...structuredClone(fixture.findings[0]), id: 'finding-2', title: 'Test locks in the cutoff', severity: 'medium' })
    return data
  }
  const map = (root: 'open' | 'approved', child: 'blocked' | 'covered'): ChainMap => ({
    links: [{ id: 'finding-1->finding-2', upstream_id: 'finding-1', downstream_id: 'finding-2', relation: 'follows_from', origin: 'curated', explanation: 'Restates it.', reviewer: null }],
    states: [{ finding_id: 'finding-1', state: root, still_assumption: root === 'open', reason: 'Needs review.', because_of: [] }, { finding_id: 'finding-2', state: child, still_assumption: child === 'blocked', reason: child === 'blocked' ? 'Depends on an assumption that is still undecided.' : 'Follows directly from an approved assumption.', because_of: ['finding-1'] }],
    impact: root === 'open' ? { 'finding-1': { approved: [{ finding_id: 'finding-2', before: 'blocked', after: 'covered' }], rejected: [{ finding_id: 'finding-2', before: 'blocked', after: 'invalidated' }] } } : {},
  })

  it('previews downstream impact and reports what a decision recalculated', async () => {
    const user = userEvent.setup()
    const data = chained()
    const saved = structuredClone(data)
    saved.findings[0].status = 'approved'
    saved.findings[0].decisions = [{ id: 'd1', action: 'approved', reviewer: 'Alex', note: 'Agreed.', created_at: fixture.created_at }]
    vi.mocked(api.get).mockResolvedValue(data)
    vi.mocked(api.assumptionMap).mockResolvedValueOnce(map('open', 'blocked')).mockResolvedValueOnce(map('approved', 'covered'))
    vi.mocked(api.decide).mockResolvedValue(saved)
    render(<App />)
    expect(await screen.findByText('Waiting on upstream')).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Map' }))
    const region = screen.getByRole('region', { name: 'Assumption dependency map' })
    expect(within(region).getByRole('button', { name: 'Regions' })).toHaveAttribute('aria-pressed', 'true')
    expect(region.querySelector('.cg-region circle')).toBeInTheDocument()
    await user.click(within(region).getByRole('button', { name: /ASM-001/ }))
    const preview = screen.getByRole('region', { name: 'Downstream impact preview' })
    expect(preview).toHaveTextContent('Covered by approval')
    expect(preview).toHaveTextContent('Invalidated')
    await user.click(within(preview).getByRole('button', { name: 'If rejected' }))
    const downstream = within(region).getByRole('button', { name: /ASM-002/ })
    expect(downstream).toHaveTextContent('Invalidated')
    expect(api.decide).not.toHaveBeenCalled()
    await user.click(within(region).getByRole('button', { name: /Exit preview/ }))
    expect(downstream).toHaveTextContent('Waiting on upstream')
    await user.click(within(screen.getByRole('complementary', { name: 'Selected assumption' })).getByRole('button', { name: 'Approve' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Reviewer name'), 'Alex')
    await user.type(within(dialog).getByLabelText('Decision note'), 'Agreed.')
    await user.click(within(dialog).getByRole('button', { name: 'Record decision' }))
    const toast = await screen.findByRole('status', { name: /Approved ASM-001/ })
    expect(toast).toHaveTextContent('1 downstream updated: ASM-002 is now covered by approval.')
    await user.click(within(toast).getByRole('button', { name: 'View on map' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Map' })).toBeInTheDocument()
    expect(screen.queryByRole('status', { name: /Approved ASM-001/ })).not.toBeInTheDocument()
  })

  it('previews areas, assumptions and links and opens review details without recording a decision', async () => {
    const user = userEvent.setup()
    vi.mocked(api.get).mockResolvedValue(chained())
    vi.mocked(api.assumptionMap).mockResolvedValue(map('open', 'blocked'))
    render(<App />)
    await screen.findByText('Demo data')
    await user.click(screen.getByRole('button', { name: 'Map' }))
    const canvas = within(screen.getByRole('region', { name: 'Assumption dependency map' }))
    await user.hover(canvas.getByRole('button', { name: 'Zoom to Unscoped' }))
    expect(screen.getByRole('tooltip')).toHaveTextContent('0 of 2 reviewed')
    await user.hover(canvas.getByRole('button', { name: /ASM-001/ }))
    expect(screen.getByRole('tooltip')).toHaveTextContent(fixture.findings[0].rationale)
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('tooltip')).toBeNull()
    const edge = canvas.getByRole('button', { name: /Inspect dependency/ })
    await user.hover(edge)
    expect(screen.getByRole('tooltip')).toHaveTextContent('Restates it.')
    await user.click(edge)
    await user.click(screen.getByRole('button', { name: 'Review details' }))
    const dialog = screen.getByRole('dialog', { name: 'Test locks in the cutoff' })
    expect(dialog).toHaveTextContent('Members may be blocked.')
    expect(dialog).toHaveTextContent('Members may cancel.')
    expect(api.decide).not.toHaveBeenCalled()
  })

  it('isolates file connections and opens the cited lines', async () => {
    const user = userEvent.setup()
    const data = chained()
    data.findings[1].evidence.pop()
    vi.mocked(api.get).mockResolvedValue(data)
    vi.mocked(api.assumptionMap).mockResolvedValue(map('open', 'blocked'))
    render(<App />)
    await screen.findByText('Demo data')
    await user.click(screen.getByRole('button', { name: 'Map' }))
    await user.click(screen.getByRole('button', { name: 'Files' }))
    const matches = screen.getByRole('region', { name: 'File connections' })
    expect(matches).toHaveTextContent('2 assumptions cite this file')
    await user.click(within(matches).getByRole('button', { name: /ASM-002/ }))
    expect(screen.getByRole('complementary', { name: 'Selected assumption' })).toHaveTextContent('Test locks in the cutoff')
    await user.type(screen.getByRole('searchbox'), 'spec')
    const filtered = screen.getByRole('region', { name: 'File connections' })
    expect(filtered).toHaveTextContent('1 assumption cites this file')
    expect(filtered).not.toHaveTextContent('ASM-002')
    await user.click(within(filtered).getByRole('button', { name: /L1/ }))
    expect(screen.getByRole('dialog')).toHaveTextContent('specification.md')
  })

  it('adds a reviewer link from the map', async () => {
    const user = userEvent.setup()
    vi.mocked(api.get).mockResolvedValue(chained())
    vi.mocked(api.assumptionMap).mockResolvedValue({ links: [], states: [], impact: {} })
    vi.mocked(api.link).mockResolvedValue(map('open', 'blocked'))
    render(<App />)
    await screen.findByText('Demo data')
    await user.click(screen.getByRole('button', { name: 'Map' }))
    await user.click(screen.getByRole('button', { name: /ASM-002/ }))
    await user.click(screen.getByRole('button', { name: 'Link to an upstream assumption' }))
    await user.selectOptions(screen.getByLabelText('This assumption depends on'), 'finding-1')
    await user.selectOptions(screen.getByLabelText('Relationship'), 'follows_from')
    await user.type(screen.getByLabelText('Your name'), 'Alex')
    await user.click(screen.getByRole('button', { name: 'Add link' }))
    await waitFor(() => expect(api.link).toHaveBeenCalledWith('run-1', { upstream_id: 'finding-1', downstream_id: 'finding-2', relation: 'follows_from', action: 'add', reviewer: 'Alex' }))
    expect(await screen.findByRole('button', { name: 'Remove link to Cancellation cutoff needs approval' })).toBeInTheDocument()
  })
})

describe('deep links', () => {
  it('opens the view named in the URL', async () => {
    window.history.replaceState(null, '', '/?view=graph&mode=overview')
    vi.mocked(api.graph).mockResolvedValue({ analysis_id: fixture.id, revision: fixture.snapshot.revision, schema_version: 1, nodes: [], edges: [], warnings: [] })
    try {
      render(<App />)
      expect(await screen.findByRole('searchbox', { name: 'Search overview nodes' })).toBeInTheDocument()
      expect(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: 'Graph' })).toHaveAttribute('aria-current', 'page')
    } finally { window.history.replaceState(null, '', '/') }
  })
})

describe('coverage and agreement', () => {
  const report = { analysis_id: 'run-1', revision: 'abc1234', rule: 'Covered: traced to spec, code and tests.', orphan_rule: 'Orphaned when unapproved.', orphans: [],
    summary: { requirements: 1, covered: 0, partial: 1, not_covered: 0, needs_review: 1, orphans: 0 },
    rows: [{ requirement_id: 'r', granularity: 'clause' as const, quote: 'Members may cancel.', path: 'requirements.md', start_line: 1, end_line: 1, authorship: null, code: [], tests: [], verdict: 'partial' as const, needs_review: true, missing: ['code' as const, 'tests' as const],
      specification: [{ node_id: 's', kind: 'SpecificationElement' as const, label: 'Cancel before 24 hours.', path: 'specification.md', start_line: 1, end_line: 1, provenance: 'deterministic' as const }],
      findings: [{ finding_id: 'finding-1', number: 1, title: 'Cancellation cutoff needs approval', status: 'pending' as const }] }] }

  it('opens the coverage matrix from ?view=coverage and jumps to a finding', async () => {
    window.history.replaceState(null, '', '/?view=coverage')
    vi.mocked(api.coverage).mockResolvedValue(report)
    const user = userEvent.setup()
    try {
      render(<App />)
      expect(await screen.findByRole('table')).toBeInTheDocument()
      expect(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: 'Coverage' })).toHaveAttribute('aria-current', 'page')
      await user.click(screen.getByRole('button', { name: /Open ASM-001/ }))
      expect(within(screen.getByRole('navigation', { name: 'Main navigation' })).getByRole('button', { name: 'Assumptions' })).toHaveAttribute('aria-current', 'page')
      expect(screen.getByRole('region', { name: 'Assumption inspector' })).toHaveTextContent('Cancellation cutoff needs approval')
    } finally { window.history.replaceState(null, '', '/') }
  })

  it('shows the agreement panel above the activity log', async () => {
    const data = structuredClone(fixture)
    data.findings[0].decisions = [{ id: 'd1', action: 'approved', reviewer: 'Ana', note: 'ok', created_at: '2026-11-18T11:00:00Z' }]
    vi.mocked(api.get).mockResolvedValue(data)
    vi.mocked(api.agreement).mockResolvedValue({ analysis_id: 'run-1', metric: 'krippendorff_alpha_nominal', label: 'Pilot agreement among self-declared reviewers, not independent annotation.', categories: ['approved', 'rejected', 'clarify'], alpha: null, percent_agreement: null, reviewers: ['Ana'], rated_findings: 1, multi_reviewer_findings: 0, pairable_values: 0, disagreements: [], note: 'Agreement needs at least two reviewers who decided on the same assumption.' })
    window.history.replaceState(null, '', '/?view=activity')
    try {
      render(<App />)
      expect(await screen.findByRole('heading', { name: 'Reviewer agreement' })).toBeInTheDocument()
      expect(screen.getByText('Agreement needs two reviewers')).toBeInTheDocument()
    } finally { window.history.replaceState(null, '', '/') }
  })
})

describe('scoping by area', () => {
  const twoAreas = () => {
    const data = structuredClone(fixture)
    data.findings.push({ ...structuredClone(fixture.findings[0]), id: 'finding-2', title: 'Signing keys never rotate', category: 'security' })
    return data
  }
  const areas = (second = { area: 'security', label: 'Security & access' }) => ({
    areas: [{ id: 'rules', label: 'Business rules', count: 1, open: 1 }, { id: second.area, label: second.label, count: 1, open: 1 }],
    assignments: [{ finding_id: 'finding-1', area: 'rules', label: 'Business rules', origin: 'inferred' as const, reason: 'Inferred from wording: cancel.' }, { finding_id: 'finding-2', area: second.area, label: second.label, origin: 'inferred' as const, reason: 'Inferred from wording: key.' }],
  })

  it('scopes the pool to one area with a chip', async () => {
    const user = userEvent.setup()
    vi.mocked(api.get).mockResolvedValue(twoAreas())
    vi.mocked(api.areas).mockResolvedValue(areas())
    render(<App />)
    const bar = await screen.findByRole('group', { name: 'Scope by area' })
    const list = screen.getByRole('region', { name: 'Candidate assumptions' })
    expect(within(list).getAllByRole('button', { pressed: undefined }).filter(b => b.hasAttribute('data-finding'))).toHaveLength(2)
    await user.click(within(bar).getByRole('button', { name: /Security & access/ }))
    expect(within(list).queryByText('Cancellation cutoff needs approval')).not.toBeInTheDocument()
    expect(within(list).getByText('Signing keys never rotate')).toBeInTheDocument()
    await user.click(within(bar).getByRole('button', { name: /All areas/ }))
    expect(within(list).getByText('Cancellation cutoff needs approval')).toBeInTheDocument()
  })

  it('lets a reviewer move an assumption to a new area', async () => {
    const user = userEvent.setup()
    vi.mocked(api.get).mockResolvedValue(twoAreas())
    vi.mocked(api.areas).mockResolvedValue(areas())
    vi.mocked(api.setArea).mockResolvedValue(areas({ area: 'payments', label: 'Payments' }))
    render(<App />)
    await screen.findByRole('group', { name: 'Scope by area' })
    await user.click(within(screen.getByRole('region', { name: 'Candidate assumptions' })).getByText('Signing keys never rotate'))
    await user.click(screen.getByRole('button', { name: /Security & access · inferred/ }))
    await user.selectOptions(screen.getByLabelText('Area'), '__new')
    await user.type(screen.getByLabelText('New area name'), 'Payments')
    await user.type(screen.getByLabelText('Your name'), 'Alex')
    await user.click(screen.getByRole('button', { name: 'Move' }))
    await waitFor(() => expect(api.setArea).toHaveBeenCalledWith('run-1', 'finding-2', { label: 'Payments', reviewer: 'Alex' }))
    expect(await within(screen.getByRole('group', { name: 'Scope by area' })).findByRole('button', { name: /Payments/ })).toBeInTheDocument()
  })
})

it('shows the blocked assessment prominently when reopening an old zero-result review', async () => {
  const saved = structuredClone(fixture)
  saved.mode = 'hybrid'; saved.model = 'qwen3:8b'; saved.findings = []
  saved.snapshot.artifacts = saved.snapshot.artifacts.filter(a => a.kind !== 'requirements')
  vi.mocked(api.get).mockResolvedValue(saved)
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Requirements baseline missing' })).toBeInTheDocument()
  expect(screen.getByText('Assumption assessment not run.')).toBeInTheDocument()
  expect(screen.getByText('Needs requirements baseline')).toBeInTheDocument()
  expect(screen.queryByText(/Review ready/)).not.toBeInTheDocument()
})

it('does not display green review-ready success after a request with missing requirements', async () => {
  const saved = structuredClone(fixture)
  saved.id = 'new-blocked-review'
  saved.mode = 'hybrid'; saved.findings = []; saved.snapshot.artifacts = []
  saved.assessment = { status: 'missing_requirements', message: 'No baseline', requirement_paths: [], llm_inference_performed: false }
  vi.mocked(api.analyze).mockResolvedValue(saved)
  const user = userEvent.setup()
  render(<App />)
  await screen.findByText('Demo data')
  await user.click(screen.getByRole('button', { name: 'New review' }))
  await user.click(screen.getByRole('button', { name: 'Start review' }))
  expect(await screen.findByText('Assumption assessment not run.')).toBeInTheDocument()
  expect(screen.queryByText(/Review ready/)).not.toBeInTheDocument()
})

describe('review workflow', () => {
  it('opens overview from the rail and keeps the mode switch and active navigation synchronized', async () => {
    const user = userEvent.setup()
    vi.mocked(api.graph).mockResolvedValue({ analysis_id: fixture.id, revision: fixture.snapshot.revision, schema_version: 1, nodes: [{ id: 'a', kind: 'Assumption', label: fixture.findings[0].title, source: null, finding_id: fixture.findings[0].id, review_status: 'pending', attributes: {} }], edges: [], warnings: [] })
    vi.mocked(api.propagation).mockResolvedValue({ finding_id: fixture.findings[0].id, assumption_node_id: 'a', authorization: 'pending', paths: [], affected_artifacts: [], max_depth: 0, truncated: false, promotions: [], impact_kind: 'graph_derived_potential', clarification_question: 'Authorize?' })
    render(<App />)
    await screen.findByText('Demo data')
    const nav = screen.getByRole('navigation', { name: 'Main navigation' })
    await user.click(within(nav).getByRole('button', { name: 'Graph' }))
    await user.click(await screen.findByRole('button', { name: 'Overview' }))
    await screen.findByRole('searchbox', { name: 'Search overview nodes' })
    expect(within(nav).getByRole('button', { name: 'Graph' })).toHaveAttribute('aria-current', 'page')
    await user.click(screen.getByRole('button', { name: 'Assumption' }))
    await screen.findByLabelText('Graph assumption')
    expect(within(nav).getByRole('button', { name: 'Graph' })).toHaveAttribute('aria-current', 'page')
    await waitFor(() => expect(api.propagation).toHaveBeenCalledWith(fixture.id, fixture.findings[0].id, false))
    expect(api.graph).toHaveBeenCalledTimes(1)
  })

  it('opens persisted graph data from the existing finding detail', async () => {
    const user = userEvent.setup()
    vi.mocked(api.graph).mockResolvedValue({ analysis_id: fixture.id, revision: fixture.snapshot.revision, schema_version: 1, nodes: [{ id: 'a', kind: 'Assumption', label: fixture.findings[0].title, source: null, finding_id: fixture.findings[0].id, review_status: 'pending', attributes: { confidence: 0.9 } }], edges: [], warnings: [] })
    vi.mocked(api.propagation).mockResolvedValue({ finding_id: fixture.findings[0].id, assumption_node_id: 'a', authorization: 'pending', paths: [], affected_artifacts: [], max_depth: 0, truncated: false, promotions: [], impact_kind: 'graph_derived_potential', clarification_question: 'Do you authorize the deadline?' })
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Trace provenance' }))
    expect(await screen.findByRole('status', { name: '1 persisted nodes · 0 relationships' })).toBeInTheDocument()
    expect(api.graph).toHaveBeenCalledWith(fixture.id)
    expect(screen.getByRole('heading', { level: 1, name: 'Graph' })).toBeInTheDocument()
    expect(screen.getByRole('button', { name: `Inspect Assumption: ${fixture.findings[0].title}` })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Toggle graph inspector' }))
    expect(screen.getByText('0.9 · uncalibrated')).toBeInTheDocument()
  })

  it('labels demo hypotheses and opens exact source evidence', async () => {
    const user = userEvent.setup()
    render(<App />)
    expect(await screen.findByText('Demo data')).toBeInTheDocument()
    expect(screen.queryByText('Hypothesis')).not.toBeInTheDocument()
    expect(within(screen.getByRole('region', { name: 'Assumption inspector' })).getByText('Needs review')).toBeInTheDocument()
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
    expect(await screen.findByRole('status', { name: /Approved ASM-001/ })).toHaveTextContent('Saved to the activity log.')
    expect(screen.queryByRole('alert')).not.toBeInTheDocument()
    expect(screen.getByText('Human decision history')).toBeInTheDocument()
  })

  it('filters findings by search and status', async () => {
    render(<App />)
    await screen.findByText('Demo data')
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search assumptions' }), { target: { value: 'nonexistent' } })
    expect(screen.getByText('No assumptions match')).toBeInTheDocument()
    fireEvent.change(screen.getByRole('searchbox', { name: 'Search assumptions' }), { target: { value: '' } })
    fireEvent.change(screen.getByRole('combobox', { name: 'Filter by review status' }), { target: { value: 'approved' } })
    expect(screen.getByText('No assumptions match')).toBeInTheDocument()
  })

  it('does not fabricate a completed analysis before the demo is run', async () => {
    vi.mocked(api.list).mockResolvedValue([])
    vi.mocked(api.analyze).mockResolvedValue(fixture)
    const user = userEvent.setup()
    render(<App />)
    expect(await screen.findByText(/Nothing has been analyzed yet/)).toBeInTheDocument()
    expect(api.analyze).not.toHaveBeenCalled()
    await user.click(screen.getByRole('button', { name: /Explore the demo/ }))
    expect(await screen.findByText('Demo data')).toBeInTheDocument()
    expect(api.analyze).toHaveBeenCalledWith({ source: 'demo', repository_url: '', branch: 'main', scope: '', max_files: 30 })
  })

  it('shows failures without claiming analysis succeeded', async () => {
    vi.mocked(api.list).mockRejectedValue(new Error('Backend unavailable'))
    render(<App />)
    expect(await screen.findByRole('alert')).toHaveTextContent('Backend unavailable')
    expect(screen.queryByText('Demo data')).not.toBeInTheDocument()
  })
})

function queueFixture() {
  const data = structuredClone(fixture)
  data.findings.push(
    { ...structuredClone(data.findings[0]), id: 'finding-2', title: 'Retention duration', category: 'data', severity: 'medium', rationale: 'Retention is unspecified.', evidence: [{ path: 'storage.py', start_line: 2, end_line: 3, quote: 'keep_days = 90', role: 'generated_decision' }], affected_artifacts: ['storage.py'] },
    { ...structuredClone(data.findings[0]), id: 'finding-3', title: 'Access policy', category: 'security', status: 'approved', severity: 'high', decisions: [{ id: 'd-3', action: 'approved', reviewer: 'Morgan', note: 'Restricted to pilot.', created_at: fixture.created_at }] },
  )
  return data
}

describe('efficient review queue', () => {
  it('prioritizes pending candidates and combines impact, category and evidence search', async () => {
    const data = queueFixture()
    vi.mocked(api.get).mockResolvedValue(data)
    const user = userEvent.setup()
    render(<App />)
    const list = await screen.findByRole('region', { name: 'Candidate assumptions' })
    expect(within(list).getAllByRole('button').map(b => b.getAttribute('data-finding'))).toEqual(['finding-1', 'finding-2', 'finding-3'])
    await user.selectOptions(screen.getByLabelText('Filter by category'), 'data')
    await user.selectOptions(screen.getByLabelText('Filter by impact'), 'medium')
    await user.type(screen.getByRole('searchbox', { name: 'Search assumptions' }), 'keep_days 90')
    expect(within(list).getAllByRole('button')).toHaveLength(1)
    expect(within(screen.getByRole('region', { name: 'Assumption inspector' })).getByRole('heading', { level: 2 })).toHaveTextContent('Retention duration')
    await user.selectOptions(screen.getByLabelText('Filter by impact'), 'high')
    expect(screen.getByText('No assumptions match')).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Clear filters' })[0])
    expect(within(list).getAllByRole('button')).toHaveLength(3)
  })

  it('searches reviewer notes and sorts without mutating the persisted findings', async () => {
    const data = queueFixture(), original = structuredClone(data)
    vi.mocked(api.get).mockResolvedValue(data)
    const user = userEvent.setup()
    render(<App />)
    const list = await screen.findByRole('region', { name: 'Candidate assumptions' })
    await user.selectOptions(screen.getByLabelText('Sort assumptions'), 'title')
    expect(within(list).getAllByRole('button')[0]).toHaveAttribute('data-finding', 'finding-3')
    await user.type(screen.getByRole('searchbox', { name: 'Search assumptions' }), 'Morgan pilot')
    expect(within(list).getAllByRole('button')).toHaveLength(1)
    expect(within(list).getAllByRole('button')[0]).toHaveAttribute('data-finding', 'finding-3')
    expect(data).toEqual(original)
  })

  it('navigates assumptions using arrows, Home, End and inspector controls', async () => {
    vi.mocked(api.get).mockResolvedValue(queueFixture())
    const user = userEvent.setup()
    render(<App />)
    const list = await screen.findByRole('region', { name: 'Candidate assumptions' })
    const buttons = within(list).getAllByRole('button')
    buttons[0].focus()
    await user.keyboard('{ArrowDown}')
    expect(buttons[1]).toHaveFocus()
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'true')
    await user.keyboard('{End}')
    expect(buttons[2]).toHaveFocus()
    await user.keyboard('{Home}')
    expect(buttons[0]).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Next assumption' }))
    expect(buttons[1]).toHaveAttribute('aria-pressed', 'true')
  })

  it('compares exactly two candidates, including a candidate hidden by a later filter', async () => {
    vi.mocked(api.get).mockResolvedValue(queueFixture())
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('region', { name: 'Candidate assumptions' })
    await user.click(screen.getByLabelText('Compare Cancellation cutoff needs approval'))
    await user.click(screen.getByLabelText('Compare Retention duration'))
    expect(screen.getByLabelText('Compare Access policy')).toBeDisabled()
    await user.selectOptions(screen.getByLabelText('Filter by category'), 'policy')
    await user.click(screen.getByRole('button', { name: 'Compare 2' }))
    expect(screen.getByRole('heading', { name: 'Compare candidate assumptions' })).toBeInTheDocument()
    expect(screen.getByRole('heading', { name: 'Retention duration' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
    await user.click(screen.getAllByRole('button', { name: 'Review this assumption' })[1])
    expect(within(screen.getByRole('region', { name: 'Assumption inspector' })).getByRole('heading', { level: 2 })).toHaveTextContent('Retention duration')
  })

  it('retains the selected assumption and filters after closing an exact-source preview', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('region', { name: 'Candidate assumptions' })
    await user.selectOptions(screen.getByLabelText('Filter by review status'), 'pending')
    const sourceButton = screen.getByRole('button', { name: 'requirements.md L1' })
    await user.click(sourceButton)
    expect(screen.getByRole('table', { name: 'Source of requirements.md' })).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Filter by review status')).toHaveValue('pending')
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    await waitFor(() => expect(sourceButton).toHaveFocus())
  })

  it('retains decision drafts after failures and can retry successfully', async () => {
    const user = userEvent.setup()
    const saved = structuredClone(fixture)
    saved.findings[0].status = 'rejected'
    saved.findings[0].decisions.push({ id: 'd', reviewer: 'Alex', note: 'Deadline is unauthorized.', action: 'rejected', created_at: fixture.created_at })
    vi.mocked(api.decide).mockRejectedValueOnce(new Error('Connection lost')).mockResolvedValueOnce(saved)
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Reject' }))
    const dialog = screen.getByRole('dialog')
    await user.type(within(dialog).getByLabelText('Reviewer name'), 'Alex')
    await user.type(within(dialog).getByLabelText('Decision note'), 'Deadline is unauthorized.')
    await user.click(within(dialog).getByRole('button', { name: 'Record decision' }))
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Connection lost')
    expect(within(dialog).getByLabelText('Decision note')).toHaveValue('Deadline is unauthorized.')
    await user.click(within(dialog).getByRole('button', { name: 'Record decision' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    await user.click(screen.getByRole('button', { name: 'Clarify' }))
    expect(screen.getByLabelText('Reviewer name')).toHaveValue('Alex')
    expect(screen.getByLabelText('Decision note')).toHaveValue('')
  })

  it('advances to the next pending candidate by default and remembers turning it off', async () => {
    const data = queueFixture(), saved = structuredClone(data)
    saved.findings[0].status = 'approved'
    vi.mocked(api.get).mockResolvedValue(data)
    vi.mocked(api.decide).mockResolvedValue(saved)
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    await user.type(screen.getByLabelText('Reviewer name'), 'Alex')
    await user.type(screen.getByLabelText('Decision note'), 'Authorized for this snapshot.')
    expect(screen.getByLabelText('Open next pending assumption after saving')).toBeChecked()
    await user.click(screen.getByRole('button', { name: 'Record decision' }))
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument())
    expect(screen.getByLabelText('Filter by review status')).toHaveValue('pending')
    expect(within(screen.getByRole('region', { name: 'Assumption inspector' })).getByRole('heading', { level: 2 })).toHaveTextContent('Retention duration')
    expect(api.decide).toHaveBeenCalledTimes(1)
    await user.click(screen.getByRole('button', { name: 'Reject' }))
    await user.click(screen.getByLabelText('Open next pending assumption after saving'))
    expect(localStorage.getItem('trustlens.advance')).toBe('false')
  })

  it('keeps every view accessible in the collapsed rail and remembers its expansion', async () => {
    localStorage.clear()
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Demo data')
    const nav = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(within(nav).getAllByRole('button')).toHaveLength(6)
    await user.click(screen.getByRole('button', { name: 'Expand navigation' }))
    expect(screen.getByRole('button', { name: 'Collapse navigation' })).toHaveAttribute('aria-expanded', 'true')
    expect(localStorage.getItem('trustlens.navExpanded')).toBe('true')
    await user.click(within(nav).getByRole('button', { name: 'Source' }))
    expect(within(nav).getByRole('button', { name: 'Source' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('combobox', { name: 'Review history' })).toBeInTheDocument()
    localStorage.clear()
  })

  it('switches immutable review snapshots and clears comparison selections', async () => {
    const previous = { ...structuredClone(fixture), id: 'run-0' }
    previous.findings[0].title = 'Earlier snapshot candidate'
    vi.mocked(api.list).mockResolvedValue([
      { id: fixture.id, created_at: fixture.created_at, repository: fixture.snapshot.repository },
      { id: previous.id, created_at: previous.created_at, repository: previous.snapshot.repository },
    ])
    vi.mocked(api.get).mockImplementation(async id => id === previous.id ? previous : structuredClone(fixture))
    const user = userEvent.setup()
    render(<App />)
    await screen.findByRole('region', { name: 'Candidate assumptions' })
    await user.click(screen.getByLabelText('Compare Cancellation cutoff needs approval'))
    await user.selectOptions(screen.getByLabelText('Review history'), 'run-0')
    expect(await screen.findByRole('heading', { level: 2, name: 'Earlier snapshot candidate' })).toBeInTheDocument()
    expect(screen.queryByRole('button', { name: /^Compare/ })).not.toBeInTheDocument()
    expect(screen.getByLabelText('Compare Earlier snapshot candidate')).not.toBeChecked()
    expect(api.get).toHaveBeenLastCalledWith('run-0')
  })
})

// These are responsive behavior tests using matchMedia, not rendered layout tests.
describe('mobile review context', () => {
  function mobileViewport() {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, media: '(max-width: 800px)', addEventListener: vi.fn(), removeEventListener: vi.fn() })))
    localStorage.clear()
  }

  it('replaces the rail with a bottom tab bar and keeps review details one tap away', async () => {
    mobileViewport()
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Demo data')
    expect(screen.queryByRole('button', { name: 'Expand navigation' })).not.toBeInTheDocument()
    const tabs = screen.getByRole('navigation', { name: 'Main navigation' })
    expect(tabs).toHaveClass('tabbar')
    expect(within(tabs).getAllByRole('button')).toHaveLength(6)
    await user.click(within(tabs).getByRole('button', { name: 'Source' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Source' })).toBeInTheDocument()
    expect(within(tabs).getByRole('button', { name: 'Source' })).toHaveAttribute('aria-current', 'page')
    expect(screen.getByRole('main').parentElement).not.toHaveAttribute('inert')
    await user.click(screen.getByRole('button', { name: 'Review options' }))
    expect(within(screen.getByRole('dialog')).getByLabelText('Switch review')).toHaveValue('run-1')
  })

  it('focuses the inspector when opened and returns keyboard focus to the selected row', async () => {
    mobileViewport()
    vi.mocked(api.get).mockResolvedValue(queueFixture())
    const user = userEvent.setup()
    render(<App />)
    const list = await screen.findByRole('region', { name: 'Candidate assumptions' })
    const row = within(list).getByRole('button', { name: /Retention duration/ })
    await user.click(row)
    const heading = within(screen.getByRole('region', { name: 'Assumption inspector' })).getByRole('heading', { level: 2 })
    expect(heading).toHaveFocus()
    await user.click(screen.getByRole('button', { name: 'Source' }))
    await user.click(screen.getByRole('button', { name: 'Assumptions' }))
    expect(within(screen.getByRole('region', { name: 'Assumption inspector' })).getByRole('heading', { level: 2 })).toHaveTextContent('Retention duration')
    expect(screen.getByRole('region', { name: 'Assumption inspector' }).parentElement).toHaveClass('show-detail')
    await user.click(screen.getByRole('button', { name: 'List' }))
    expect(within(screen.getByRole('region', { name: 'Candidate assumptions' })).getByRole('button', { name: /Retention duration/ })).toHaveFocus()
  })
})

describe('QA stress and context regressions', () => {
  it('exposes long titles, extensive evidence and expanded metadata without changing the source', async () => {
    const data = structuredClone(fixture)
    const title = 'unbroken_assumption_'.repeat(30)
    data.findings[0].title = title
    data.findings[0].evidence = Array.from({ length: 30 }, (_, i) => ({ path: `source/${'long_path_'.repeat(20)}${i}.py`, start_line: 1, end_line: 2, quote: `Evidence ${i}: ${'long_token_'.repeat(80)}`, role: 'supporting_context' }))
    vi.mocked(api.get).mockResolvedValue(data)
    const original = structuredClone(data)
    const user = userEvent.setup()
    render(<App />)
    expect(await screen.findByRole('heading', { level: 2, name: title })).toBeInTheDocument()
    const inspector = screen.getByRole('region', { name: 'Assumption inspector' })
    expect(within(inspector).getAllByRole('button', { name: /long_path/ })).toHaveLength(30)
    await user.click(within(inspector).getByText('Details'))
    expect(within(inspector).getByText(/not a probability of correctness/)).toBeVisible()
    expect(within(inspector).getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    expect(data).toEqual(original)
  })

  it('clears an excluding filter when a different assumption is selected in provenance', async () => {
    const data = queueFixture()
    vi.mocked(api.get).mockResolvedValue(data)
    vi.mocked(api.graph).mockResolvedValue({ analysis_id: data.id, revision: data.snapshot.revision, schema_version: 1, nodes: [], edges: [], warnings: [] })
    vi.mocked(api.propagation).mockResolvedValue({ finding_id: 'finding-1', assumption_node_id: 'a', authorization: 'pending', paths: [], affected_artifacts: [], max_depth: 0, truncated: false, promotions: [], impact_kind: 'graph_derived_potential', clarification_question: 'Clarify the policy.' })
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Demo data')
    await user.selectOptions(screen.getByLabelText('Filter by category'), 'data')
    await user.click(screen.getByRole('button', { name: 'Trace provenance' }))
    await screen.findByRole('status', { name: '0 persisted nodes · 0 relationships' })
    await user.selectOptions(screen.getByLabelText('Graph assumption'), 'finding-3')
    await user.click(screen.getByRole('button', { name: 'Assumptions' }))
    expect(screen.getByLabelText('Filter by category')).toHaveValue('all')
    expect(within(screen.getByRole('region', { name: 'Assumption inspector' })).getByRole('heading', { level: 2 })).toHaveTextContent('Access policy')
  })
})

it('returns from decision activity to the intended candidate even when the queue filter excludes it', async () => {
  vi.mocked(api.get).mockResolvedValue(queueFixture())
  const user = userEvent.setup()
  render(<App />)
  await screen.findByText('Demo data')
  await user.selectOptions(screen.getByLabelText('Filter by category'), 'data')
  await user.click(screen.getByRole('button', { name: 'Activity' }))
  expect(screen.getByText('Morgan')).toBeInTheDocument()
  expect(screen.getByText('Restricted to pilot.')).toBeInTheDocument()
  expect(screen.getByLabelText('Review history')).toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Access policy' }))
  expect(screen.getByLabelText('Filter by category')).toHaveValue('all')
  expect(within(screen.getByRole('region', { name: 'Assumption inspector' })).getByRole('heading', { level: 2 })).toHaveTextContent('Access policy')
})

it('handles an unconfigured, empty snapshot in both the review queue and repository explorer', async () => {
  vi.mocked(api.get).mockResolvedValue({ ...structuredClone(fixture), mode: 'unconfigured', findings: [], snapshot: { ...fixture.snapshot, artifacts: [] } })
  const user = userEvent.setup()
  render(<App />)
  expect(await screen.findByRole('heading', { name: 'Analysis is not configured' })).toBeInTheDocument()
  expect(screen.queryByRole('button', { name: 'Approve' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: 'Source' }))
  expect(screen.getByRole('heading', { name: 'No source files' })).toBeInTheDocument()
  expect(screen.getByLabelText('Review history')).toBeInTheDocument()
})

describe('compact viewport workspace', () => {
  it('consolidates context and actions in one header and opens secondary details outside the review flow', async () => {
    const data = queueFixture()
    data.snapshot.warnings = ['Selection is partial: the maximum file count was reached.', 'Curated demo hypotheses.']
    vi.mocked(api.get).mockResolvedValue(data)
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Demo data')
    const header = screen.getByRole('banner'), inspector = screen.getByRole('region', { name: 'Assumption inspector' })
    expect(within(header).getByRole('heading', { name: 'Assumptions' })).toBeInTheDocument()
    const repository = within(header).getByRole('button', { name: `Review details for ${data.snapshot.repository}` })
    expect(repository).toHaveTextContent('booking-service')
    expect(within(header).getByLabelText('Review history')).toBeInTheDocument()
    expect(within(header).getByRole('button', { name: 'New review' })).toBeInTheDocument()
    expect(within(header).getByRole('button', { name: 'Review 1 scope warnings' })).toBeInTheDocument()
    expect(screen.queryByText('Curated findings from the bundled fixture. No LLM was used.')).not.toBeInTheDocument()
    await user.selectOptions(screen.getByLabelText('Filter by category'), 'data')
    const main = screen.getByRole('main'), list = screen.getByRole('region', { name: 'Candidate assumptions' })
    await user.click(repository)
    const dialog = screen.getByRole('dialog')
    expect(within(dialog).getByRole('heading', { name: data.snapshot.repository })).toBeInTheDocument()
    expect(main.contains(dialog)).toBe(false)
    expect(list.isConnected).toBe(true)
    expect(inspector.isConnected).toBe(true)
    expect(within(dialog).getByText('Selection is partial: the maximum file count was reached.')).toBeInTheDocument()
    expect(within(dialog).getByText(data.snapshot.branch)).toBeInTheDocument()
    expect(within(dialog).getByText('Curated findings from the bundled fixture. No LLM was used.')).toBeInTheDocument()
    await user.keyboard('{Escape}')
    expect(screen.getByLabelText('Filter by category')).toHaveValue('data')
    expect(within(inspector).getByRole('heading', { level: 2 })).toHaveTextContent('Retention duration')
  })

  it('keeps secondary metrics usable as queue shortcuts', async () => {
    vi.mocked(api.get).mockResolvedValue(queueFixture())
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Review context and provenance' }))
    await user.click(within(screen.getByRole('dialog')).getByRole('button', { name: '2 Needs review' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByLabelText('Filter by review status')).toHaveValue('pending')
    expect(screen.getByRole('status', { name: '2 of 3 candidates' })).toBeInTheDocument()
  })

  it('keeps mobile search and comparison visible while filters and sorting use a context-preserving dialog', async () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true, media: '(max-width: 800px)', addEventListener: vi.fn(), removeEventListener: vi.fn() })))
    vi.mocked(api.get).mockResolvedValue(queueFixture())
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Demo data')
    expect(screen.getByRole('searchbox', { name: 'Search assumptions' })).toBeInTheDocument()
    expect(screen.getByLabelText('Compare Retention duration')).toBeInTheDocument()
    expect(screen.queryByLabelText('Filter by category')).not.toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Filters and sorting' }))
    await user.selectOptions(screen.getByLabelText('Filter by category'), 'data')
    await user.selectOptions(screen.getByLabelText('Sort assumptions'), 'impact')
    await user.click(screen.getByRole('button', { name: 'Done' }))
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
    expect(screen.getByRole('button', { name: 'Filters and sorting' })).toHaveTextContent('Filters (1)')
    expect(screen.getByRole('status', { name: '1 of 3 candidates' })).toBeInTheDocument()
    await user.click(within(screen.getByRole('region', { name: 'Candidate assumptions' })).getByRole('button', { name: /Retention duration/ }))
    expect(screen.getByRole('button', { name: 'Approve' })).toBeInTheDocument()
    await user.click(screen.getByRole('button', { name: 'Review context and provenance' }))
    await user.keyboard('{Escape}')
    expect(within(screen.getByRole('region', { name: 'Assumption inspector' })).getByRole('heading', { level: 2 })).toHaveTextContent('Retention duration')
  })
})

describe('keyboard-first triage', () => {
  it('moves with J/K, opens decisions with A/R/C and shows the shortcut sheet with ?', async () => {
    vi.mocked(api.get).mockResolvedValue(queueFixture())
    const user = userEvent.setup()
    render(<App />)
    const inspector = await screen.findByRole('region', { name: 'Assumption inspector' })
    expect(within(inspector).getByRole('heading', { level: 2 })).toHaveTextContent('Cancellation cutoff needs approval')
    await user.keyboard('j')
    expect(within(inspector).getByRole('heading', { level: 2 })).toHaveTextContent('Retention duration')
    await user.keyboard('k')
    expect(within(inspector).getByRole('heading', { level: 2 })).toHaveTextContent('Cancellation cutoff needs approval')
    await user.keyboard('r')
    expect(screen.getByRole('dialog', { name: 'Reject assumption' })).toBeInTheDocument()
    // Shortcuts pause while a dialog is open and while typing.
    await user.type(screen.getByLabelText('Decision note'), 'jk')
    expect(screen.getByLabelText('Decision note')).toHaveValue('jk')
    await user.keyboard('{Escape}')
    await user.keyboard('?')
    expect(screen.getByRole('dialog', { name: 'Keyboard shortcuts' })).toHaveTextContent('Go to Map')
    await user.keyboard('{Escape}')
    await user.keyboard('/')
    await waitFor(() => expect(screen.getByRole('searchbox', { name: 'Search assumptions' })).toHaveFocus())
  })

  it('navigates between views with g-chords', async () => {
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Demo data')
    await user.keyboard('gl')
    expect(screen.getByRole('heading', { level: 1, name: 'Activity' })).toBeInTheDocument()
    await user.keyboard('gs')
    expect(screen.getByRole('heading', { level: 1, name: 'Source' })).toBeInTheDocument()
    await user.keyboard('ga')
    expect(screen.getByRole('heading', { level: 1, name: 'Assumptions' })).toBeInTheDocument()
  })

  it('records a decision with Cmd/Ctrl+Enter', async () => {
    const saved = structuredClone(fixture)
    saved.findings[0].status = 'clarify'
    vi.mocked(api.decide).mockResolvedValue(saved)
    const user = userEvent.setup()
    render(<App />)
    await screen.findByText('Demo data')
    await user.keyboard('c')
    await user.type(screen.getByLabelText('Reviewer name'), 'Alex')
    await user.type(screen.getByLabelText('Decision note'), 'Who decides the cutoff?')
    await user.keyboard('{Control>}{Enter}{/Control}')
    await waitFor(() => expect(api.decide).toHaveBeenCalledWith('run-1', 'finding-1', { action: 'clarify', reviewer: 'Alex', note: 'Who decides the cutoff?' }))
  })
})

describe('remembers who and where', () => {
  afterEach(() => window.history.replaceState(null, '', '/'))

  it('remembers the reviewer name and collapses it into one line', async () => {
    localStorage.setItem('trustlens.reviewer', 'Morgan')
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    const dialog = screen.getByRole('dialog')
    expect(dialog).toHaveTextContent('Recording as Morgan · Change')
    expect(within(dialog).getByLabelText('Decision note')).toHaveFocus()
    await user.click(within(dialog).getByRole('button', { name: 'Change' }))
    expect(within(dialog).getByLabelText('Reviewer name')).toHaveValue('Morgan')
    expect(within(dialog).getByLabelText('Reviewer name')).toHaveFocus()
  })

  it('persists the reviewer after a decision', async () => {
    const saved = structuredClone(fixture)
    saved.findings[0].status = 'approved'
    vi.mocked(api.decide).mockResolvedValue(saved)
    const user = userEvent.setup()
    render(<App />)
    await user.click(await screen.findByRole('button', { name: 'Approve' }))
    await user.type(screen.getByLabelText('Reviewer name'), 'Alex')
    await user.type(screen.getByLabelText('Decision note'), 'Fine.')
    await user.click(screen.getByRole('button', { name: 'Record decision' }))
    await waitFor(() => expect(localStorage.getItem('trustlens.reviewer')).toBe('Alex'))
  })

  it('reopens the last review instead of the newest and writes it to the URL', async () => {
    const older = { ...structuredClone(fixture), id: 'run-0' }
    older.findings[0].title = 'Earlier snapshot candidate'
    vi.mocked(api.list).mockResolvedValue([
      { id: fixture.id, created_at: fixture.created_at, repository: fixture.snapshot.repository },
      { id: older.id, created_at: older.created_at, repository: older.snapshot.repository },
    ])
    vi.mocked(api.get).mockImplementation(async id => id === older.id ? older : structuredClone(fixture))
    localStorage.setItem('trustlens.review', 'run-0')
    render(<App />)
    expect(await screen.findByRole('heading', { level: 2, name: 'Earlier snapshot candidate' })).toBeInTheDocument()
    expect(new URLSearchParams(window.location.search).get('review')).toBe('run-0')
  })

  it('prefers a ?review= deep link and falls back to the newest when it is unknown', async () => {
    window.history.replaceState(null, '', '/?view=pool&review=missing')
    // An unknown review id is a 404 from the API; the app falls back to the newest review.
    vi.mocked(api.get).mockImplementation(async id => { if (id === 'missing') throw new Error('Analysis not found'); return structuredClone(fixture) })
    render(<App />)
    expect(await screen.findByRole('heading', { level: 2, name: 'Cancellation cutoff needs approval' })).toBeInTheDocument()
    expect(api.get).toHaveBeenCalledWith('run-1')
    // The default view is left out of the address bar; the review id is kept.
    expect(new URLSearchParams(window.location.search).get('review')).toBe('run-1')
  })
})
