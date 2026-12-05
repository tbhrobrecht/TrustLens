import { render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { beforeEach, expect, it, vi } from 'vitest'
import { AgreementPanel } from './AgreementPanel'
import { api, type AgreementReport } from '../api'

vi.mock('../api', () => ({ api: { agreement: vi.fn() } }))

const base: AgreementReport = { analysis_id: 'run', metric: 'krippendorff_alpha_nominal', label: 'Pilot agreement among self-declared reviewers, not independent annotation.', categories: ['approved', 'rejected', 'clarify'],
  alpha: 0.6667, percent_agreement: 0.75, reviewers: ['Ana', 'Ben'], rated_findings: 4, multi_reviewer_findings: 4, pairable_values: 8, note: 'Nominal alpha over each reviewer\'s latest action on 4 assumptions.',
  disagreements: [{ finding_id: 'f3', number: 3, title: 'Retention is indefinite', status: 'rejected', ratings: [{ reviewer: 'Ana', action: 'approved', created_at: 't1', note: 'fine' }, { reviewer: 'Ben', action: 'rejected', created_at: 't2', note: 'no' }] }] }

beforeEach(() => vi.resetAllMocks())

it('shows alpha with n, the pilot label and an adjudication queue linking to findings', async () => {
  vi.mocked(api.agreement).mockResolvedValue(base)
  const user = userEvent.setup(), onFinding = vi.fn()
  render(<AgreementPanel analysis={{ id: 'run', findings: [] }} onFinding={onFinding} />)
  expect(await screen.findByLabelText("Krippendorff's alpha 0.67")).toHaveTextContent('α 0.67')
  expect(screen.getByText(/n = 4 assumptions, 8 ratings/)).toBeInTheDocument()
  expect(screen.getByText(base.label)).toBeInTheDocument()
  expect(screen.getByText('75%')).toBeInTheDocument()
  const actions = screen.getByRole('list', { name: 'Reviewer actions for ASM-003' })
  expect(within(actions).getAllByRole('listitem').map(li => li.textContent)).toEqual(['AnaApproved', 'BenRejected'])
  await user.click(screen.getByRole('button', { name: /ASM-003.*Retention is indefinite/ }))
  expect(onFinding).toHaveBeenCalledWith('f3')
})

it('shows an empty state with fewer than two reviewers and no queue', async () => {
  vi.mocked(api.agreement).mockResolvedValue({ ...base, alpha: null, percent_agreement: null, reviewers: ['Ana'], multi_reviewer_findings: 0, pairable_values: 0, disagreements: [], note: 'Agreement needs at least two reviewers who decided on the same assumption.' })
  render(<AgreementPanel analysis={{ id: 'run', findings: [] }} onFinding={vi.fn()} />)
  expect(await screen.findByText('Agreement needs two reviewers')).toBeInTheDocument()
  expect(screen.getByText(/Only Ana has recorded decisions/)).toBeInTheDocument()
  expect(screen.queryByText('Adjudication queue')).not.toBeInTheDocument()
})

it('reports undefined alpha and an empty queue when reviewers all agree', async () => {
  vi.mocked(api.agreement).mockResolvedValue({ ...base, alpha: null, percent_agreement: 1, disagreements: [], note: 'Alpha is undefined: every pairable rating uses the same action.' })
  render(<AgreementPanel analysis={{ id: 'run', findings: [] }} onFinding={vi.fn()} />)
  expect(await screen.findByLabelText("Krippendorff's alpha undefined")).toHaveTextContent('α —')
  expect(screen.getByText(/No disagreements/)).toBeInTheDocument()
})

it('renders nothing when agreement cannot be loaded', async () => {
  vi.mocked(api.agreement).mockRejectedValue(new Error('offline'))
  const { container } = render(<AgreementPanel analysis={{ id: 'run', findings: [] }} onFinding={vi.fn()} />)
  await Promise.resolve()
  expect(container).toBeEmptyDOMElement()
})
