import { useEffect, useLayoutEffect, useRef, useState, type ReactNode, type SyntheticEvent } from 'react'
import { createPortal } from 'react-dom'

/** One preview per canvas, positioned outside its scroll and zoom transforms. */
export function useMapPreview() {
  const [anchor, setAnchor] = useState<{ element: Element; content: ReactNode } | null>(null)
  const tip = useRef<HTMLDivElement>(null)
  const hide = () => setAnchor(null)

  useLayoutEffect(() => {
    const box = tip.current
    if (!box || !anchor) return
    const rect = anchor.element.getBoundingClientRect()
    const clamp = (n: number, max: number) => Math.max(8, Math.min(n, max - 8))
    const below = rect.bottom + 10
    box.style.left = clamp(rect.left + (rect.width - box.offsetWidth) / 2, innerWidth - box.offsetWidth) + 'px'
    box.style.top = clamp(below + box.offsetHeight < innerHeight ? below : rect.top - box.offsetHeight - 10, innerHeight - box.offsetHeight) + 'px'
  }, [anchor])
  useEffect(() => {
    if (!anchor) return
    const escape = (e: KeyboardEvent) => { if (e.key === 'Escape') hide() }
    window.addEventListener('keydown', escape)
    window.addEventListener('scroll', hide, true)
    window.addEventListener('resize', hide)
    return () => {
      window.removeEventListener('keydown', escape)
      window.removeEventListener('scroll', hide, true)
      window.removeEventListener('resize', hide)
    }
  }, [anchor])

  function bind(content?: ReactNode) {
    if (!content) return {}
    const show = (event: SyntheticEvent) => setAnchor({ element: event.currentTarget, content })
    return {
      onMouseEnter: show, onMouseLeave: hide, onBlur: hide, onClickCapture: hide,
      onFocus: (e: SyntheticEvent) => { if (e.currentTarget.matches(':focus-visible')) show(e) },
    }
  }
  const popup = anchor && createPortal(<div ref={tip} role="tooltip" className="map-preview">{anchor.content}</div>, document.body)
  return { bind, popup, hide }
}
