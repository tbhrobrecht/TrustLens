import { useState, type FormEvent } from 'react'
import { History, LoaderCircle, TriangleAlert } from 'lucide-react'
import type { Decision, EvidenceChange, Finding, FindingHistory } from '../api'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import '../styles/history.css'

const previously: Record<Decision['action'], string> = { approved: 'Previously approved', rejected: 'Previously rejected', clarify: 'Previously sent for clarification' }
const verb: Record<Decision['action'], string> = { approved: 'approved', rejected: 'rejected', clarify: 'sent for clarification' }
const role: Record<EvidenceChange['role'], string> = { human_requirement: 'requirement', generated_decision: 'generated decision', supporting_context: 'context' }

/** History applies only while this review has no decision of its own. */
export function activeHistory(finding: Finding, entry?: FindingHistory) {
  return entry && entry.prior && entry.status !== 'new' && finding.decisions.length === 0 ? entry : undefined
}

export function HistoryTag({ entry }: { entry?: FindingHistory }) {
  if (!entry?.prior) return null
  return entry.status === 'suspect'
    ? <span className="history-tag history-tag-suspect" title="The evidence changed since the prior decision">Suspect: evidence changed</span>
    : <span className="history-tag history-tag-carried" title={`${entry.prior.reviewer} · revision ${entry.prior.revision.slice(0, 7)}`}>{previously[entry.prior.action]}</span>
}

function describe(change: EvidenceChange) {
  const what = `${role[change.role]} in ${change.path}`
  if (change.kind === 'moved') return `${what} moved ${change.before} → ${change.after}`
  if (change.kind === 'added') return `${what} added at ${change.after}`
  if (change.kind === 'removed') return `${what} at ${change.before} no longer cited`
  return `${what}: quote changed`
}

export function HistoryBanner({ entry, onAccept, onReview }: { entry: FindingHistory; onAccept: () => void; onReview: () => void }) {
  const prior = entry.prior!
  const suspect = entry.status === 'suspect'
  const when = new Date(prior.created_at).toLocaleDateString()
  return <section className={`history-banner ${suspect ? 'history-banner-suspect' : ''}`} aria-label="Prior review">
    {suspect ? <TriangleAlert size={16} /> : <History size={16} />}
    <div>
      <strong>{suspect ? `Suspect: evidence changed since ${verb[prior.action]}` : `${previously[prior.action]} in an earlier review`}</strong>
      <p className="history-meta">{prior.reviewer} · {when} · revision <span className="mono">{prior.revision.slice(0, 7)}</span>{prior.branch ? ` · ${prior.branch}` : ''}</p>
      <p className="history-note" title={prior.note}>{prior.note}</p>
      {suspect && entry.changes.length > 0 && <ul className="history-changes">{entry.changes.map((c, i) => <li key={i}>{describe(c)}</li>)}</ul>}
      {suspect && <p className="history-meta">The prior decision may no longer apply. Review the current evidence.</p>}
      <div className="history-actions">
        {!suspect && <Button size="sm" onClick={onAccept}>Accept prior decision</Button>}
        <Button size="sm" variant="outline" onClick={onReview}>Review again</Button>
      </div>
    </div>
  </section>
}

export function CarryOverDialog({ entry, finding, open, busy, error = '', defaultReviewer = '', onClose, onSubmit }: { entry?: FindingHistory; finding: Finding; open: boolean; busy: boolean; error?: string; defaultReviewer?: string; onClose: () => void; onSubmit: (reviewer: string, note: string) => void }) {
  const [reviewer, setReviewer] = useState(defaultReviewer)
  const [note, setNote] = useState('')
  const prior = entry?.prior
  function submit(event: FormEvent) { event.preventDefault(); if (!busy && reviewer.trim()) onSubmit(reviewer.trim(), note.trim()) }
  return <Dialog open={open && !!prior} onOpenChange={v => { if (!v && !busy) onClose() }} busy={busy} title="Accept prior decision" description="This records a new decision under your name that references the earlier one. Nothing is copied silently.">
    <div className="review-subject">{finding.title}</div>
    {prior && <p className="small muted">{previously[prior.action]} by {prior.reviewer} on {new Date(prior.created_at).toLocaleDateString()}: {prior.note}</p>}
    <form onSubmit={submit} className="form-stack">
      {error && <p className="alert alert-error" role="alert">{error}</p>}
      <label>Reviewer name<input autoComplete="name" required maxLength={100} disabled={busy} value={reviewer} onChange={e => setReviewer(e.target.value)} placeholder="Your name" /></label>
      <label>Note (optional)<textarea rows={2} maxLength={500} disabled={busy} value={note} onChange={e => setNote(e.target.value)} placeholder="Anything that changed in your reasoning…" /></label>
      <Button type="submit" disabled={busy || !reviewer.trim()}>{busy && <LoaderCircle size={16} className="spin" />}Record carried decision</Button>
    </form>
  </Dialog>
}
