import { useState } from 'react'
import { render, screen, waitFor, within } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it, vi } from 'vitest'
import { Dialog } from './dialog'
import { ReviewDialog } from '../ReviewDialog'
import type { Finding } from '../../api'

it('keeps close controls outside the scrolling body and restores focus on Escape', async () => {
  function Example() {
    const [open, setOpen] = useState(false)
    return <><button onClick={() => setOpen(true)}>Open form</button><Dialog open={open} onOpenChange={setOpen} title="Review context" description="Long form context"><label>Reviewer<input /></label><p>{'Extensive evidence '.repeat(400)}</p><button>Submit</button></Dialog></>
  }
  const user = userEvent.setup()
  render(<Example />)
  const opener = screen.getByRole('button', { name: 'Open form' })
  await user.click(opener)
  const dialog = screen.getByRole('dialog'), input = within(dialog).getByLabelText('Reviewer')
  expect(input).toHaveFocus()
  const close = within(dialog).getByRole('button', { name: 'Close dialog' })
  expect(close.closest('.dialog-header')).not.toBeNull()
  expect(close.closest('.dialog-body')).toBeNull()
  expect(input.closest('.dialog-body')).not.toBeNull()
  await user.tab({ shift: true })
  expect(close).toHaveFocus()
  await user.keyboard('{Escape}')
  await waitFor(() => expect(opener).toHaveFocus())
  expect(screen.queryByRole('dialog')).not.toBeInTheDocument()
})

it('visibly disables closing a decision dialog while the save is in progress', async () => {
  const finding: Finding = { id: 'f', title: 'Candidate', category: 'policy', severity: 'high', status: 'pending', rationale: '', alternatives: [], affected_artifacts: [], impact: '', confidence: 0.9, evidence: [], decisions: [] }
  const onClose = vi.fn(), user = userEvent.setup()
  render(<ReviewDialog action="approved" finding={finding} busy onClose={onClose} onSubmit={vi.fn()} />)
  expect(screen.getByRole('button', { name: 'Close dialog' })).toBeDisabled()
  expect(screen.getByLabelText('Reviewer name')).toBeDisabled()
  await user.keyboard('{Escape}')
  expect(onClose).not.toHaveBeenCalled()
  expect(screen.getByRole('dialog')).toBeInTheDocument()
})
