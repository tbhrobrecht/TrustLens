import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'
import { ChevronDown, Download } from 'lucide-react'
import { exportUrl, type ExportFormat } from '../api'
import { Button } from './ui/button'
import '../styles/smells-export.css'

const formats: { id: ExportFormat; label: string; detail: string }[] = [
  { id: 'md', label: 'Audit report', detail: 'Markdown · decisions, notes and cited evidence' },
  { id: 'sarif', label: 'SARIF 2.1.0', detail: 'Code scanning · rejected findings suppressed' },
  { id: 'prov', label: 'Provenance', detail: 'W3C PROV-JSON · sources, analysis and reviewers' },
]

/** Downloads are plain same-origin links; the server names the file. */
export function ExportMenu({ analysisId }: { analysisId: string }) {
  const [open, setOpen] = useState(false)
  const root = useRef<HTMLDivElement>(null)
  const trigger = useRef<HTMLButtonElement>(null)
  const menuId = useId()
  const items = () => Array.from(root.current?.querySelectorAll<HTMLAnchorElement>('[role="menuitem"]') ?? [])

  useEffect(() => {
    if (!open) return
    items()[0]?.focus()
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false) }
    document.addEventListener('pointerdown', outside)
    return () => document.removeEventListener('pointerdown', outside)
  }, [open])

  function close() { setOpen(false); trigger.current?.focus() }
  function onKeyDown(event: KeyboardEvent) {
    if (!open) return
    const list = items(), index = list.indexOf(document.activeElement as HTMLAnchorElement)
    if (event.key === 'Escape') { event.preventDefault(); close() }
    else if (event.key === 'ArrowDown') { event.preventDefault(); list[(index + 1) % list.length]?.focus() }
    else if (event.key === 'ArrowUp') { event.preventDefault(); list[(index - 1 + list.length) % list.length]?.focus() }
    else if (event.key === 'Home') { event.preventDefault(); list[0]?.focus() }
    else if (event.key === 'End') { event.preventDefault(); list.at(-1)?.focus() }
    else if (event.key === 'Tab') setOpen(false)
  }

  return <div className="export-menu" ref={root} onKeyDown={onKeyDown}>
    <Button ref={trigger} variant="ghost" size="sm" aria-haspopup="menu" aria-expanded={open} aria-controls={open ? menuId : undefined} title="Export this review" onClick={() => setOpen(o => !o)}><Download size={14} /><span>Export</span><ChevronDown size={13} /></Button>
    {open && <ul className="export-menu-list" id={menuId} role="menu" aria-label="Export format">
      {formats.map(f => <li key={f.id} role="none"><a role="menuitem" href={exportUrl(analysisId, f.id)} download onClick={() => setOpen(false)}>{f.label}<span>{f.detail}</span></a></li>)}
    </ul>}
  </div>
}
