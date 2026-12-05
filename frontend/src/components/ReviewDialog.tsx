import { useRef, useState, type FormEvent, type KeyboardEvent } from 'react'
import { flushSync } from 'react-dom'
import { LoaderCircle } from 'lucide-react'
import type { Decision, Finding } from '../api'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { Kbd } from './ShortcutSheet'
import { modKey } from '../lib/shortcuts'
import { advanceKey, readPreference, writePreference } from '../lib/storage'

const labels = { approved: 'Approve assumption', rejected: 'Reject assumption', clarify: 'Request clarification' }
const placeholders = { approved: 'Why is this acceptable? Any conditions?', rejected: 'What should happen instead?', clarify: 'What should the requirement owner answer?' }

export function ReviewDialog({ action, finding, onClose, onSubmit, busy, error = '', defaultReviewer = '' }: { action: Decision['action'] | null; finding: Finding; onClose: () => void; onSubmit: (data: Pick<Decision, 'action' | 'reviewer' | 'note'>, advance: boolean) => Promise<void>; busy: boolean; error?: string; defaultReviewer?: string }) {
  const [reviewer, setReviewer] = useState(defaultReviewer)
  const [editingName, setEditingName] = useState(!defaultReviewer.trim())
  const [note, setNote] = useState('')
  // Triage is a loop: moving on to the next pending assumption is the default, and the choice is remembered.
  const [advance, setAdvance] = useState(() => readPreference(advanceKey) !== 'false')
  const ready = !!action && !busy && !!reviewer.trim() && !!note.trim()
  function submit(event?: FormEvent) { event?.preventDefault(); if (ready) void onSubmit({ action: action!, reviewer: reviewer.trim(), note: note.trim() }, advance) }
  function keys(event: KeyboardEvent<HTMLFormElement>) { if ((event.metaKey || event.ctrlKey) && event.key === 'Enter') { event.preventDefault(); submit() } }
  // A remembered name collapses into one line, placed after the note so the note gets first focus.
  const known = !!defaultReviewer.trim()
  const nameInput = useRef<HTMLInputElement>(null)
  const nameField = <>
    {!editingName && <p className="recording-as">Recording as <strong>{reviewer}</strong> · <button type="button" className="text-button" disabled={busy} onClick={() => { flushSync(() => setEditingName(true)); nameInput.current?.focus() }}>Change</button></p>}
    <label hidden={!editingName}>Reviewer name<input ref={nameInput} tabIndex={editingName ? undefined : -1} autoComplete="name" required maxLength={100} disabled={busy} value={reviewer} onChange={e => setReviewer(e.target.value)} placeholder="Your name" /></label>
  </>
  return <Dialog open={action !== null} onOpenChange={v => { if (!v && !busy) onClose() }} busy={busy} title={action ? labels[action] : 'Review assumption'} description="Saved to the activity log. You can change it later; history is kept.">
    <div className="review-subject">{finding.title}</div>
    <form onSubmit={submit} onKeyDown={keys} className="form-stack">
      {error && <p className="alert alert-error" role="alert">{error} Your draft is retained. Retry when the connection is available.</p>}
      {!known && nameField}
      <label>Decision note<textarea required rows={4} maxLength={2000} disabled={busy} value={note} onChange={e => setNote(e.target.value)} placeholder={action ? placeholders[action] : ''} /></label>
      {known && nameField}
      <label className="checkbox-label"><input type="checkbox" checked={advance} disabled={busy} onChange={e => { setAdvance(e.target.checked); writePreference(advanceKey, String(e.target.checked)) }} />Open next pending assumption after saving</label>
      <p className="small muted">{action === 'approved' ? 'Approving accepts this choice for this snapshot. It doesn’t verify the code is correct.' : 'Decisions never change repository files.'}</p>
      <Button type="submit" disabled={!ready} aria-keyshortcuts="Meta+Enter Control+Enter">{busy && <LoaderCircle size={16} className="spin" />}Record decision<span className="kbd-group button-kbd" aria-hidden="true"><Kbd>{modKey}</Kbd><Kbd>↵</Kbd></span></Button>
    </form>
  </Dialog>
}
