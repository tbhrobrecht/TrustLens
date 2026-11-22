import { fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, expect, it, vi } from 'vitest'
import { ReviewSplit } from './ReviewSplit'

afterEach(() => { localStorage.clear(); vi.restoreAllMocks(); vi.unstubAllGlobals() })
const example = <ReviewSplit detailOpen={false} list={<div>Candidate list</div>} detail={<div>Evidence inspector</div>} />

it('supports bounded keyboard resizing, reset and a persisted preference', async () => {
  const user = userEvent.setup(), { unmount } = render(example)
  const separator = screen.getByRole('separator', { name: 'Resize assumption panes' })
  expect(separator).toHaveAttribute('aria-orientation', 'vertical')
  expect(separator).toHaveAttribute('aria-valuenow', '38')
  separator.focus()
  await user.keyboard('{ArrowRight}{ArrowRight}')
  expect(separator).toHaveAttribute('aria-valuenow', '42')
  expect(localStorage.getItem('trustlens.listWidth')).toBe('42')
  unmount(); render(example)
  const restored = screen.getByRole('separator', { name: 'Resize assumption panes' })
  expect(restored).toHaveAttribute('aria-valuenow', '42')
  restored.focus(); await user.keyboard('{Home}{ArrowLeft}')
  expect(restored).toHaveAttribute('aria-valuenow', '25')
  await user.keyboard('{End}{ArrowRight}')
  expect(restored).toHaveAttribute('aria-valuenow', '65')
  await user.dblClick(restored)
  expect(restored).toHaveAttribute('aria-valuenow', '38')
})

it('resizes using pointer capture and stops updating after release', () => {
  class TestPointerEvent extends MouseEvent {
    pointerId: number
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1 }
  }
  vi.stubGlobal('PointerEvent', TestPointerEvent)
  render(example)
  const separator = screen.getByRole('separator', { name: 'Resize assumption panes' })
  separator.setPointerCapture = vi.fn()
  separator.hasPointerCapture = vi.fn(() => true)
  separator.releasePointerCapture = vi.fn()
  vi.spyOn(separator.parentElement!, 'getBoundingClientRect').mockReturnValue({ x: 0, y: 0, left: 0, top: 0, right: 1000, bottom: 600, width: 1000, height: 600, toJSON() {} })
  fireEvent.pointerDown(separator, { button: 0, pointerId: 3 })
  expect(separator.setPointerCapture).toHaveBeenCalledWith(3)
  fireEvent.pointerMove(separator, { clientX: 570, pointerId: 3 })
  expect(separator).toHaveAttribute('aria-valuenow', '57')
  fireEvent.pointerUp(separator, { pointerId: 3 })
  expect(separator.releasePointerCapture).toHaveBeenCalledWith(3)
  fireEvent.pointerMove(separator, { clientX: 300, pointerId: 3 })
  expect(Number(separator.getAttribute('aria-valuenow'))).toBeCloseTo(57)
})

it('ignores invalid saved widths', () => {
  localStorage.setItem('trustlens.listWidth', 'invalid')
  render(example)
  expect(screen.getByRole('separator')).toHaveAttribute('aria-valuenow', '38')
})
