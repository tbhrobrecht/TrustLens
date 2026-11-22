import { useRef, useState, type CSSProperties, type ReactNode } from 'react'

const initialWidth = 38
const clamp = (value: number) => Math.min(65, Math.max(25, value))

export function ReviewSplit({ detailOpen, list, detail }: { detailOpen: boolean; list: ReactNode; detail: ReactNode }) {
  const [width, setWidth] = useState(() => {
    try { const value = Number(localStorage.getItem('trustlens.listWidth')); return Number.isFinite(value) && value >= 25 && value <= 65 ? value : initialWidth } catch { return initialWidth }
  })
  const dragging = useRef(false)
  function update(value: number) {
    const next = Math.round(clamp(value) * 10) / 10
    setWidth(next)
    try { localStorage.setItem('trustlens.listWidth', String(next)) } catch { /* An optional layout preference. */ }
  }
  return <div className={`pool-layout ${detailOpen ? 'show-detail' : ''}`} style={{ '--list-width': `${width}%` } as CSSProperties}>
    {list}
    <div className="pane-resizer" role="separator" aria-label="Resize assumption panes" aria-orientation="vertical" aria-valuemin={25} aria-valuemax={65} aria-valuenow={width} aria-valuetext={`Preferred list width ${Math.round(width)} percent`} tabIndex={0} title="Drag to resize; Left/Right adjust, Home/End set limits, double-click resets" onKeyDown={event => {
      const next = event.key === 'ArrowLeft' ? width - 2 : event.key === 'ArrowRight' ? width + 2 : event.key === 'Home' ? 25 : event.key === 'End' ? 65 : null
      if (next !== null) { event.preventDefault(); update(next) }
    }} onDoubleClick={() => update(initialWidth)} onPointerDown={event => {
      if (event.button !== 0 || !event.currentTarget.setPointerCapture) return
      dragging.current = true
      event.currentTarget.setPointerCapture(event.pointerId)
      event.preventDefault()
      event.currentTarget.focus()
    }} onPointerMove={event => {
      if (!dragging.current) return
      const bounds = event.currentTarget.parentElement!.getBoundingClientRect()
      if (bounds.width > 0) update((event.clientX - bounds.left) / bounds.width * 100)
    }} onPointerUp={event => { dragging.current = false; if (event.currentTarget.hasPointerCapture?.(event.pointerId)) event.currentTarget.releasePointerCapture(event.pointerId) }} onPointerCancel={() => { dragging.current = false }} onLostPointerCapture={() => { dragging.current = false }} />
    {detail}
  </div>
}
