import { useState } from 'react'
import { Tag } from 'lucide-react'
import type { AreaAssignment, AreaMap } from '../api'
import { Button } from './ui/button'

/** One row of area chips that scopes the pool and the map. */
export function AreaBar({ map, value, onChange }: { map: AreaMap | null; value: string; onChange: (area: string) => void }) {
  if (!map || map.areas.length < 2) return null
  const total = map.assignments.length
  return <div className="area-bar" role="group" aria-label="Scope by area">
    <button className={`area-chip ${value === 'all' ? 'active' : ''}`} aria-pressed={value === 'all'} onClick={() => onChange('all')}>All areas <span>{total}</span></button>
    {map.areas.map(a => <button key={a.id} className={`area-chip ${value === a.id ? 'active' : ''}`} aria-pressed={value === a.id} title={`${a.open} still open`} onClick={() => onChange(value === a.id ? 'all' : a.id)}>{a.label} <span>{a.count}</span></button>)}
  </div>
}

/** Compact area label that expands into a small form for moving the assumption. */
export function AreaPicker({ assignment, map, reviewer, onSave }: { assignment?: AreaAssignment; map: AreaMap | null; reviewer: string; onSave: (label: string, reviewer: string) => Promise<boolean> }) {
  const [open, setOpen] = useState(false)
  const [choice, setChoice] = useState(assignment?.label ?? '')
  const [custom, setCustom] = useState('')
  const [name, setName] = useState(reviewer)
  const [busy, setBusy] = useState(false)
  if (!assignment) return null
  const label = choice === '__new' ? custom.trim() : choice
  if (!open) return <button className="area-label" aria-label={assignment.label + (assignment.origin === 'inferred' ? ' · inferred' : '')} title={assignment.reason} onClick={() => setOpen(true)}><Tag size={16} />{assignment.label}{assignment.origin === 'inferred' && <span className="muted">Inferred</span>}</button>
  return <form className="area-form" aria-label="Change area" onSubmit={async e => { e.preventDefault(); setBusy(true); if (await onSave(label, name.trim())) setOpen(false); setBusy(false) }}>
    <label>Area<select value={choice} onChange={e => setChoice(e.target.value)}>{map?.areas.map(a => <option key={a.id} value={a.label}>{a.label}</option>)}<option value="__new">New area…</option></select></label>
    {choice === '__new' && <label>New area name<input value={custom} maxLength={40} onChange={e => setCustom(e.target.value)} required /></label>}
    <label>Your name<input value={name} onChange={e => setName(e.target.value)} required /></label>
    <div className="chain-add-actions"><Button type="submit" size="sm" disabled={busy || !label || !name.trim() || label === assignment.label}>Move</Button><Button type="button" variant="ghost" size="sm" onClick={() => setOpen(false)}>Cancel</Button></div>
  </form>
}
