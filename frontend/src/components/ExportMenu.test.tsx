import { render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { expect, it } from 'vitest'
import { ExportMenu } from './ExportMenu'

it('offers the three export formats as download links and closes with Escape', async () => {
  const user = userEvent.setup()
  render(<ExportMenu analysisId="run/1" />)
  const trigger = screen.getByRole('button', { name: /Export/ })
  expect(trigger).toHaveAttribute('aria-expanded', 'false')
  await user.click(trigger)
  expect(trigger).toHaveAttribute('aria-expanded', 'true')
  const items = screen.getAllByRole('menuitem')
  expect(items.map(i => i.getAttribute('href'))).toEqual(['/api/analyses/run%2F1/export?format=md', '/api/analyses/run%2F1/export?format=sarif', '/api/analyses/run%2F1/export?format=prov'])
  expect(items.every(i => i.hasAttribute('download'))).toBe(true)
  expect(items[0]).toHaveFocus()
  await user.keyboard('{ArrowDown}')
  expect(items[1]).toHaveFocus()
  await user.keyboard('{ArrowUp}{ArrowUp}')
  expect(items[2]).toHaveFocus()
  await user.keyboard('{Escape}')
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
  expect(trigger).toHaveFocus()
})

it('closes when clicking outside', async () => {
  const user = userEvent.setup()
  render(<><p>outside</p><ExportMenu analysisId="run" /></>)
  await user.click(screen.getByRole('button', { name: /Export/ }))
  expect(screen.getByRole('menu', { name: 'Export format' })).toBeInTheDocument()
  await user.click(screen.getByText('outside'))
  expect(screen.queryByRole('menu')).not.toBeInTheDocument()
})
