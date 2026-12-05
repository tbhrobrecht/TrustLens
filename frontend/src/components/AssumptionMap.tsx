import { useMemo, useState } from 'react'
import { ArrowRight, Check, CircleHelp, GitBranch, Link2, Unlink, X } from 'lucide-react'
import type { AreaAssignment, AssumptionMap as ChainMap, ChainRelation, Decision, Finding, StateChange } from '../api'
import { chainLabel, relationHelp, relationLabel, stateById } from '../lib/assumption-chain'
import { Button } from './ui/button'
import { AssumptionGraph } from './AssumptionGraph'

type Props = {
  findings: Finding[]
  /** When set, only these assumptions are in scope; others are dimmed. */
  scope?: Set<string> | null
  areas?: Map<string, AreaAssignment>
  map: ChainMap | null
  selectedId: string
  reviewer: string
  busy: boolean
  error: string
  onSelect: (id: string) => void
  /** Called with the assumption shown in the side panel, which may differ from `selectedId` when it is out of scope. */
  onReview: (action: Decision['action'], findingId: string) => void
  onOpen: (id: string) => void
  onLink: (data: { upstream_id: string; downstream_id: string; relation?: ChainRelation; action: 'add' | 'remove'; reviewer: string }) => Promise<boolean>
}

const emptyAreas = new Map<string, AreaAssignment>()
const code = (findings: Finding[], id: string) => `ASM-${String(findings.findIndex(f => f.id === id) + 1).padStart(3, '0')}`

export function AssumptionMap({ findings, scope, areas, map, selectedId, reviewer, busy, error, onSelect, onReview, onOpen, onLink }: Props) {
  const links = useMemo(() => map?.links ?? [], [map])
  const states = useMemo(() => stateById(map), [map])
  const inScope = (id: string) => !scope || scope.has(id)
  const selected = findings.find(f => f.id === selectedId && inScope(f.id)) ?? findings.find(f => inScope(f.id)) ?? findings[0]
  if (!findings.length) return <div className="detail-placeholder"><GitBranch size={24} /><h2>No assumptions to map</h2><p>Run an analysis that produces candidate assumptions first.</p></div>
  return <div className="chain-workspace">
    <div className="chain-canvas og-host" role="region" aria-label="Assumption dependency map">
      <AssumptionGraph findings={findings} links={links} states={states} areas={areas ?? emptyAreas} scope={scope} selectedId={selected?.id ?? ''} onSelect={onSelect} />
    </div>
    {selected && <ChainPanel key={selected.id} finding={selected} findings={findings} map={map} reviewer={reviewer} busy={busy} error={error} onSelect={onSelect} onReview={onReview} onOpen={onOpen} onLink={onLink} />}
  </div>
}

function Outcome({ label, changes, findings }: { label: string; changes: StateChange[] | undefined; findings: Finding[] }) {
  return <div className="chain-outcome"><strong>{label}</strong>{changes?.length ? <ul>{changes.map(c => <li key={c.finding_id}><span className="mono">{code(findings, c.finding_id)}</span> <ArrowRight size={12} /> <span className={`chain-pill chain-pill-${c.after}`}>{chainLabel[c.after]}</span></li>)}</ul> : <span className="muted small">Nothing downstream changes.</span>}</div>
}

function ChainPanel({ finding, findings, map, reviewer, busy, error, onSelect, onReview, onOpen, onLink }: Omit<Props, 'selectedId' | 'findings' | 'scope' | 'areas'> & { finding: Finding; findings: Finding[] }) {
  const state = map?.states.find(s => s.finding_id === finding.id)
  const links = map?.links ?? []
  const upstream = links.filter(l => l.downstream_id === finding.id)
  const downstream = links.filter(l => l.upstream_id === finding.id)
  const impact = map?.impact[finding.id]
  const [adding, setAdding] = useState(false)
  const [target, setTarget] = useState('')
  const [relation, setRelation] = useState<ChainRelation>('builds_on')
  const [name, setName] = useState(reviewer)
  const [needName, setNeedName] = useState(false)
  const remove = (upstream_id: string, downstream_id: string) => { if (!name.trim()) { setNeedName(true); return } void onLink({ upstream_id, downstream_id, action: 'remove', reviewer: name }) }
  // Anything that already depends on this assumption, directly or indirectly, would form a cycle.
  const descendants = useMemo(() => {
    const found = new Set<string>(), stack = [finding.id]
    while (stack.length) { const id = stack.pop()!; for (const l of links) if (l.upstream_id === id && !found.has(l.downstream_id)) { found.add(l.downstream_id); stack.push(l.downstream_id) } }
    return found
  }, [links, finding.id])
  const candidates = findings.filter(f => f.id !== finding.id && !descendants.has(f.id) && !upstream.some(l => l.upstream_id === f.id))
  const title = (id: string) => findings.find(f => f.id === id)?.title ?? id
  const decided = finding.status === 'approved' || finding.status === 'rejected'

  return <aside className="chain-panel" aria-label="Selected assumption">
    <div className="chain-panel-body">
      <div className="chain-card-top"><span className="mono">{code(findings, finding.id)}</span>{state && <span className={`chain-pill chain-pill-${state.state}`}>{chainLabel[state.state]}</span>}</div>
      <h2>{finding.title}</h2>
      {state && <p className="chain-reason">{state.reason}{state.because_of.length > 0 && <> {state.because_of.map(id => <button key={id} className="text-button mono" onClick={() => onSelect(id)}>{code(findings, id)}</button>)}</>}</p>}
      {impact && !decided && <section className="chain-impact" aria-label="Downstream impact preview"><h3>If you decide this now</h3><Outcome label="Approve" changes={impact.approved} findings={findings} /><Outcome label="Reject" changes={impact.rejected} findings={findings} /></section>}
      {(upstream.length > 0 || downstream.length > 0) && <section className="chain-links"><h3>Links</h3><ul>
        {upstream.map(l => <li key={l.id}><span className="muted">{relationLabel[l.relation]}</span> <button className="text-button" onClick={() => onSelect(l.upstream_id)}>{title(l.upstream_id)}</button><Button variant="ghost" size="icon" aria-label={`Remove link to ${title(l.upstream_id)}`} title="Remove link" disabled={busy} onClick={() => remove(l.upstream_id, finding.id)}><Unlink size={14} /></Button></li>)}
        {downstream.map(l => <li key={l.id}><span className="muted">leads to</span> <button className="text-button" onClick={() => onSelect(l.downstream_id)}>{title(l.downstream_id)}</button><Button variant="ghost" size="icon" aria-label={`Remove link to ${title(l.downstream_id)}`} title="Remove link" disabled={busy} onClick={() => remove(finding.id, l.downstream_id)}><Unlink size={14} /></Button></li>)}
      </ul></section>}
      {adding ? <form className="chain-add" onSubmit={async e => { e.preventDefault(); if (await onLink({ upstream_id: target, downstream_id: finding.id, relation, action: 'add', reviewer: name })) { setAdding(false); setTarget('') } }}>
        <label>This assumption depends on<select value={target} onChange={e => setTarget(e.target.value)} required><option value="">Choose an assumption…</option>{candidates.map(f => <option key={f.id} value={f.id}>{code(findings, f.id)} · {f.title}</option>)}</select></label>
        <label>Relationship<select value={relation} onChange={e => setRelation(e.target.value as ChainRelation)}><option value="builds_on">Builds on it</option><option value="follows_from">Follows directly from it</option></select></label>
        <p className="small muted">{relationHelp[relation]}</p>
        <label>Your name<input value={name} onChange={e => setName(e.target.value)} required /></label>
        <div className="chain-add-actions"><Button type="submit" size="sm" disabled={busy || !target || !name.trim()}>Add link</Button><Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>Cancel</Button></div>
      </form> : <Button variant="ghost" size="sm" className="chain-add-toggle" onClick={() => setAdding(true)}><Link2 size={14} />Link to an upstream assumption</Button>}
      {!adding && needName && <label className="chain-name">Your name, then remove again<input value={name} onChange={e => setName(e.target.value)} /></label>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
    <footer className="chain-panel-footer">
      <div className="review-actions"><Button size="sm" onClick={() => onReview('approved', finding.id)}><Check size={14} />Approve</Button><Button size="sm" variant="outline" onClick={() => onReview('rejected', finding.id)}><X size={14} />Reject</Button><Button size="sm" variant="outline" onClick={() => onReview('clarify', finding.id)}><CircleHelp size={14} />Clarify</Button></div>
      <Button variant="ghost" size="sm" onClick={() => onOpen(finding.id)}>Full details</Button>
    </footer>
  </aside>
}
