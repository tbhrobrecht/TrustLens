import { useState, type FormEvent } from 'react'
import { LoaderCircle } from 'lucide-react'
import type { Decision, Finding } from '../api'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'

const labels = { approved: 'Approve assumption', rejected: 'Reject assumption', clarify: 'Request clarification' }
export function ReviewDialog({ action, finding, onClose, onSubmit, busy, error = '', defaultReviewer = '' }: { action: Decision['action'] | null; finding: Finding; onClose: () => void; onSubmit: (data: Pick<Decision, 'action' | 'reviewer' | 'note'>, advance: boolean) => Promise<void>; busy: boolean; error?: string; defaultReviewer?: string }) {
  const [reviewer, setReviewer] = useState(defaultReviewer)
  const [note, setNote] = useState('')
  const [advance, setAdvance] = useState(false)
  function submit(event: FormEvent) { event.preventDefault(); if (action && !busy && reviewer.trim() && note.trim()) void onSubmit({ action, reviewer: reviewer.trim(), note: note.trim() }, advance) }
  return <Dialog open={action !== null} onOpenChange={v => { if (!v && !busy) onClose() }} busy={busy} title={action ? labels[action] : 'Review assumption'} description="Your decision is recorded separately from the analysis. A later decision adds to the history.">
    <div className="review-subject">{finding.title}</div>
    <form onSubmit={submit} className="form-stack">
      {error && <p className="alert alert-error" role="alert">{error} Your draft is retained. Retry when the connection is available.</p>}
      <label>Reviewer name<input autoComplete="name" required maxLength={100} disabled={busy} value={reviewer} onChange={e => setReviewer(e.target.value)} placeholder="Your name" /></label>
      <label>Decision note<textarea required rows={4} maxLength={2000} disabled={busy} value={note} onChange={e => setNote(e.target.value)} placeholder={action === 'clarify' ? 'What should the requirement owner clarify?' : 'Explain the human decision and any conditions…'} /></label>
      <label className="checkbox-label"><input type="checkbox" checked={advance} disabled={busy} onChange={e => setAdvance(e.target.checked)} />Open next pending assumption after saving</label>
      <p className="small muted">Approval authorizes this assumption for this snapshot. It does not verify correctness or change repository files.</p>
      <Button type="submit" disabled={busy || !reviewer.trim() || !note.trim()}>{busy && <LoaderCircle size={16} className="spin" />}Record decision</Button>
    </form>
  </Dialog>
}

