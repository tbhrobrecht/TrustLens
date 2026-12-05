import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { CoverageMatrix } from './CoverageMatrix'
import { api, type CoverageLink, type CoverageReport } from '../api'

vi.mock('../api', () => ({ api: { coverage: vi.fn() } }))

const link = (id: string, kind: CoverageLink['kind'], path: string, line: number, provenance: CoverageLink['provenance'] = 'deterministic'): CoverageLink => ({ node_id: id, kind, label: id, path, start_line: line, end_line: line, provenance })
const report: CoverageReport = {
  analysis_id: 'run', revision: 'rev', rule: 'Covered: spec, code and tests. Links are graph hypotheses.', orphan_rule: 'Orphaned when no approved assumption authorizes it.',
  summary: { requirements: 2, covered: 1, partial: 0, not_covered: 1, needs_review: 1, orphans: 1 },
  rows: [
    { requirement_id: 'r1', granularity: 'clause', quote: 'Members can cancel.', path: 'requirements.md', start_line: 4, end_line: 4, authorship: 'curated_demo', verdict: 'covered', needs_review: true, missing: [],
      specification: [1, 2, 3, 4, 5].map(n => link(`s${n}`, 'SpecificationElement', 'spec.md', n)), code: [link('c', 'CodeArtifact', 'src/app.py', 6, 'llm_proposed')], tests: [link('t', 'TestArtifact', 'tests/test_app.py', 9)],
      findings: [{ finding_id: 'f1', number: 1, title: 'Cutoff became policy', status: 'pending' }, { finding_id: 'f2', number: 2, title: 'No override', status: 'approved' }] },
    { requirement_id: 'r2', granularity: 'clause', quote: 'Notify members.', path: 'requirements.md', start_line: 6, end_line: 6, authorship: null, verdict: 'not_covered', needs_review: false, missing: ['specification', 'code', 'tests'], specification: [], code: [], tests: [], findings: [] },
  ],
  orphans: [{ node_id: 'o', label: 'Retain forever.', path: 'spec.md', start_line: 7, end_line: 7, reason: 'No linked assumption has been approved yet.', findings: [{ finding_id: 'f3', number: 3, title: 'Retention', status: 'clarify' }] }],
}

beforeEach(() => { vi.resetAllMocks(); vi.mocked(api.coverage).mockResolvedValue(structuredClone(report)) })

it('renders one row per requirement with lanes, verdicts and the stated rule', async () => {
  render(<CoverageMatrix analysis={{ id: 'run', findings: [] }} onFinding={vi.fn()} onSource={vi.fn()} />)
  const table = await screen.findByRole('table')
  expect(within(table).getAllByRole('columnheader').map(h => h.textContent)).toEqual(['Requirement', 'Spec', 'Code', 'Tests', 'Assumptions', 'Coverage'])
  const [, first, second] = within(table).getAllByRole('row')
  expect(first).toHaveTextContent('Members can cancel.')
  expect(within(first).getByText('Covered')).toBeInTheDocument()
  expect(within(first).getByText('Needs review')).toBeInTheDocument()
  expect(within(first).getByLabelText('5 linked spec')).toHaveTextContent('5')
  expect(within(second).getByText('Not covered')).toBeInTheDocument()
  expect(within(second).getByLabelText('No linked code')).toBeInTheDocument()
  expect(screen.getByText(report.rule)).toBeInTheDocument()
  expect(screen.getByLabelText('Coverage summary')).toHaveTextContent('2 requirements1 covered0 partial1 not covered1 orphan decision')
  expect(within(first).getByRole('button', { name: 'src/app.py:L6' })).toHaveClass('cov-proposed')
})

it('opens sources and findings, expands long lanes, filters by verdict and lists orphans', async () => {
  const user = userEvent.setup(), onFinding = vi.fn(), onSource = vi.fn()
  render(<CoverageMatrix analysis={{ id: 'run', findings: [] }} onFinding={onFinding} onSource={onSource} />)
  await screen.findByRole('table')
  await user.click(screen.getByRole('button', { name: 'Open requirement source requirements.md:L4' }))
  expect(onSource).toHaveBeenLastCalledWith('requirements.md', 4, 4)
  await user.click(screen.getByRole('button', { name: 'tests/test_app.py:L9' }))
  expect(onSource).toHaveBeenLastCalledWith('tests/test_app.py', 9, 9)
  await user.click(screen.getByRole('button', { name: 'Open ASM-002: No override (Approved)' }))
  expect(onFinding).toHaveBeenCalledWith('f2')

  expect(screen.queryByRole('button', { name: 'spec.md:L5' })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /Show all 5 specification links/ }))
  expect(screen.getByRole('button', { name: 'spec.md:L5' })).toBeInTheDocument()

  await user.click(screen.getByRole('button', { name: 'Not covered' }))
  expect(within(screen.getByRole('table')).getAllByRole('row')).toHaveLength(2)
  expect(screen.getByRole('table')).not.toHaveTextContent('Members can cancel.')

  const orphans = screen.getByRole('region', { name: /Orphan generated decisions/ })
  expect(orphans).toHaveTextContent('Retain forever.')
  expect(orphans).toHaveTextContent('No linked assumption has been approved yet.')
  await user.click(within(orphans).getByRole('button', { name: 'Open decision source spec.md:L7' }))
  expect(onSource).toHaveBeenLastCalledWith('spec.md', 7, 7)
  await user.click(within(orphans).getByRole('button', { name: /Open ASM-003/ }))
  expect(onFinding).toHaveBeenLastCalledWith('f3')
})

it('shows an empty state without requirements and an error when loading fails', async () => {
  vi.mocked(api.coverage).mockResolvedValueOnce({ ...structuredClone(report), rows: [], orphans: [], summary: { requirements: 0, covered: 0, partial: 0, not_covered: 0, needs_review: 0, orphans: 0 } })
  const { unmount } = render(<CoverageMatrix analysis={{ id: 'run', findings: [] }} onFinding={vi.fn()} onSource={vi.fn()} />)
  expect(await screen.findByText('No requirements in this snapshot')).toBeInTheDocument()
  expect(screen.getByText(/Every generated decision traces/)).toBeInTheDocument()
  unmount()
  vi.mocked(api.coverage).mockRejectedValueOnce(new Error('Analysis not found'))
  render(<CoverageMatrix analysis={{ id: 'gone', findings: [] }} onFinding={vi.fn()} onSource={vi.fn()} />)
  expect(await screen.findByRole('alert')).toHaveTextContent('Analysis not found')
})
