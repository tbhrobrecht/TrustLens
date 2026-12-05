import { fireEvent, render, screen, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import type { Analysis } from '../api'
import { RepositoryBrowser } from './RepositoryBrowser'

const analysis: Analysis = {
  id: 'run', created_at: '2026-11-18T00:00:00Z', mode: 'static', model: null, findings: [],
  snapshot: { repository: 'fixture', revision: 'abc1234', branch: 'main', source: 'demo', scope: '', warnings: [], artifacts: [
    { path: 'requirements.md', kind: 'requirements', content: 'First line\nSecond line\nThird line\nFourth line', size_bytes: 40 },
    { path: 'src/policy.py', kind: 'code', content: 'pass', size_bytes: 4 },
  ] },
}

it('highlights the full cited line range and exposes a keyboard-scrollable source region', () => {
  render(<RepositoryBrowser analysis={analysis} path="requirements.md" line={2} endLine={3} onSelect={vi.fn()} />)
  const rows = within(screen.getByRole('table', { name: 'Source of requirements.md' })).getAllByRole('row')
  expect(rows[0]).not.toHaveClass('highlight-line')
  expect(rows[1]).toHaveClass('highlight-line')
  expect(rows[2]).toHaveClass('highlight-line')
  expect(rows[3]).not.toHaveClass('highlight-line')
  expect(screen.getByRole('region', { name: 'Source content of requirements.md' })).toHaveAttribute('tabindex', '0')
})

it('filters file paths and jumps to an explicit line without modifying the source', async () => {
  const user = userEvent.setup(), onSelect = vi.fn()
  render(<RepositoryBrowser analysis={analysis} path="requirements.md" line={1} onSelect={onSelect} />)
  await user.type(screen.getByRole('searchbox', { name: 'Search snapshot files' }), 'policy')
  expect(screen.queryByRole('button', { name: /requirements.md/ })).not.toBeInTheDocument()
  await user.click(screen.getByRole('button', { name: /src\/policy.py/ }))
  expect(onSelect).toHaveBeenCalledWith('src/policy.py', 1)
  fireEvent.change(screen.getByLabelText('Go to source line'), { target: { value: '3' } })
  await user.click(screen.getByRole('button', { name: 'Go' }))
  expect(onSelect).toHaveBeenLastCalledWith('requirements.md', 3)
  expect(analysis.snapshot.artifacts[0].content).toBe('First line\nSecond line\nThird line\nFourth line')
})

it('does not substitute an unrelated file when the requested source is missing', () => {
  render(<RepositoryBrowser analysis={analysis} path="missing.py" line={1} onSelect={vi.fn()} />)
  expect(screen.queryByRole('table')).not.toBeInTheDocument()
})

it('maps extracted PDF lines to original pages and a pinned original document', () => {
  const pdf = structuredClone(analysis)
  pdf.snapshot.source = 'github'; pdf.snapshot.repository = 'owner / repo'
  pdf.snapshot.artifacts = [{ path: 'workstations/game.pdf', kind: 'requirements', content: 'Title\nFirst page\n\nSecond page\nRule', size_bytes: 38, media_type: 'application/pdf', source_size_bytes: 1200, source_sha256: 'a'.repeat(64), extraction_method: 'test-extraction', page_count: 2, pages: [{ page: 1, start_line: 1, end_line: 2 }, { page: 2, start_line: 4, end_line: 5 }] }]
  render(<RepositoryBrowser analysis={pdf} path="workstations/game.pdf" line={4} endLine={5} onSelect={vi.fn()} />)
  expect(screen.getByText(/Extracted PDF text/)).toHaveTextContent('2 source pages - page 2')
  const rows = within(screen.getByRole('table', { name: 'Source of workstations/game.pdf' })).getAllByRole('row')
  expect(rows[3]).toHaveAttribute('data-pdf-page', '2')
  expect(rows[3]).toHaveClass('highlight-line')
  expect(rows[4]).toHaveClass('highlight-line')
  expect(screen.getByRole('link', { name: 'Open original PDF' })).toHaveAttribute('href', 'https://github.com/owner/repo/blob/abc1234/workstations/game.pdf#page=2')
})

it('scrolls only the source container when jumping to a cited line', () => {
  const original = Object.getOwnPropertyDescriptor(HTMLElement.prototype, 'scrollTo')
  const scroll = vi.fn()
  Object.defineProperty(HTMLElement.prototype, 'scrollTo', { configurable: true, value: scroll })
  const pageScroll = vi.spyOn(window, 'scrollTo').mockImplementation(() => {})
  const rects = vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    return { top: this.tagName === 'TR' ? 480 : 100, bottom: 500, left: 0, right: 600, width: 600, height: 200, x: 0, y: 100, toJSON() {} }
  })
  try {
    render(<RepositoryBrowser analysis={analysis} path="requirements.md" line={3} onSelect={vi.fn()} />)
    const region = screen.getByRole('region', { name: 'Source content of requirements.md' })
    expect(scroll).toHaveBeenCalledWith({ top: 380 })
    expect(scroll.mock.contexts[0]).toBe(region)
    expect(pageScroll).not.toHaveBeenCalled()
  } finally {
    pageScroll.mockRestore(); rects.mockRestore()
    if (original) Object.defineProperty(HTMLElement.prototype, 'scrollTo', original)
    else Reflect.deleteProperty(HTMLElement.prototype, 'scrollTo')
  }
})

it('underlines ambiguous requirement terms with an explanatory tooltip', () => {
  const smells = [{ id: 's', path: 'requirements.md', line: 2, column: 8, end_column: 12, term: 'line', category: 'subjective', label: 'subjective language', explanation: 'Depends on judgement.', finding_ids: [] }, { id: 'o', path: 'src/policy.py', line: 1, column: 1, end_column: 5, term: 'pass', category: 'subjective', label: 'x', explanation: 'y', finding_ids: [] }]
  render(<RepositoryBrowser analysis={analysis} path="requirements.md" line={1} smells={smells} onSelect={vi.fn()} />)
  const rows = within(screen.getByRole('table', { name: 'Source of requirements.md' })).getAllByRole('row')
  const mark = rows[1].querySelector('mark.smell-term')!
  expect(mark).toHaveTextContent('line')
  expect(mark.getAttribute('title')).toContain('subjective language. Depends on judgement.')
  expect(rows[1]).toHaveTextContent('Second line')
  expect(rows[0].querySelector('mark')).toBeNull()
})
