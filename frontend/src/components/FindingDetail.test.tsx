import { render, screen, within } from '@testing-library/react'
import { expect, it, vi } from 'vitest'
import type { Finding, RequirementSmell } from '../api'
import { FindingDetail } from './FindingDetail'

const finding: Finding = {
  id: 'f1', title: 'Retry count chosen', category: 'reliability', severity: 'medium', rationale: 'r', alternatives: ['a'], affected_artifacts: ['spec.md'], impact: 'i', confidence: 0.5, status: 'pending', decisions: [],
  evidence: [
    { path: 'requirements.md', start_line: 2, end_line: 3, quote: 'Retry as needed.\nKeep it simple.', role: 'human_requirement' },
    { path: 'spec.md', start_line: 1, end_line: 1, quote: 'Retry as needed three times.', role: 'generated_decision' },
  ],
}
const smell = (over: Partial<RequirementSmell>): RequirementSmell => ({ id: over.term ?? 'x', path: 'requirements.md', line: 2, column: 7, end_column: 16, term: 'as needed', category: 'vague_quantifier', label: 'vague quantifier', explanation: 'Leaves the amount open.', finding_ids: ['f1'], ...over })

it('notes ambiguous wording on the human requirement card only', () => {
  const smells = [smell({}), smell({ term: 'simple', line: 3, column: 9, end_column: 15, category: 'subjective', label: 'subjective language' }), smell({ term: 'fast', line: 9 }), smell({ term: 'etc.', path: 'spec.md', line: 1 })]
  const { container } = render(<FindingDetail finding={finding} number={1} smells={smells} onSource={vi.fn()} onTrace={vi.fn()} />)
  const requirement = container.querySelector('.evidence-human_requirement') as HTMLElement
  const note = within(requirement).getByText(/Ambiguous wording/).closest('p')!
  expect(note).toHaveTextContent('Ambiguous wording: ‘as needed’ (vague quantifier), ‘simple’ (subjective language)')
  expect(note).not.toHaveTextContent('fast')
  expect(within(container.querySelector('.evidence-generated_decision') as HTMLElement).queryByText(/Ambiguous wording/)).not.toBeInTheDocument()
})

it('shows no note without smells', () => {
  render(<FindingDetail finding={finding} number={1} onSource={vi.fn()} onTrace={vi.fn()} />)
  expect(screen.queryByText(/Ambiguous wording/)).not.toBeInTheDocument()
})
