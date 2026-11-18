import { ArrowUpRight, Check, CircleHelp, FileCode2, GitBranch, Network, ShieldQuestion, X } from 'lucide-react'
import type { Decision, Finding } from '../api'
import { Button } from './ui/button'

export const statusLabel = { pending: 'Needs review', approved: 'Approved', rejected: 'Rejected', clarify: 'Clarification needed' }
export function FindingDetail({ finding, number, onSource, onReview, onTrace }: { finding: Finding; number: number; onSource: (path: string, line: number) => void; onReview: (action: Decision['action']) => void; onTrace: () => void }) {
  return <article className="finding-detail">
    <div className="detail-eyebrow"><span className="mono">ASM-{String(number).padStart(3, '0')}</span><span>·</span><span className={`status status-${finding.status}`}>{statusLabel[finding.status]}</span></div>
    <h2>{finding.title}</h2>
    <div className="detail-badges"><span className={`severity severity-${finding.severity}`}><i />{finding.severity} impact</span><span className="tag">{finding.category}</span><span className="hypothesis-label"><ShieldQuestion size={13} /> Hypothesis</span></div>
    <Button variant="outline" size="sm" className="trace-finding-button" onClick={onTrace}><Network size={14} />Trace provenance</Button>
    <section><h3>Why this needs a human decision</h3><p>{finding.rationale}</p></section>
    <section><div className="section-label"><h3>Source evidence</h3><span>{finding.evidence.length} references</span></div>
      <div className="evidence-chain">{finding.evidence.map((e, i) => <div className="evidence-card" key={`${e.path}-${e.start_line}`}>
        <div className="evidence-role"><span className={`evidence-dot ${e.role}`} />{e.role === 'human_requirement' ? 'Human requirement' : e.role === 'generated_decision' ? 'Generated decision' : 'Supporting artifact'}<span className="evidence-index">{String(i + 1).padStart(2, '0')}</span></div>
        <button className="source-link" onClick={() => onSource(e.path, e.start_line)}><FileCode2 size={13} /><span>{e.path}</span><span className="mono line-ref">L{e.start_line}{e.end_line !== e.start_line ? `–${e.end_line}` : ''}</span><ArrowUpRight size={13} /></button>
        <pre>{e.quote}</pre>
      </div>)}</div>
    </section>
    <section><h3><GitBranch size={15} /> Alternative interpretations</h3><ul className="alternatives">{finding.alternatives.map(a => <li key={a}>{a}</li>)}</ul></section>
    <section className="impact-box"><h3>Potential downstream impact</h3><p>{finding.impact}</p></section>
    <section><h3>Affected artifacts</h3><div className="artifact-tags">{finding.affected_artifacts.map(p => <button key={p} onClick={() => onSource(p, 1)}><FileCode2 size={13} />{p}</button>)}</div></section>
    {finding.decisions.length > 0 && <section><h3>Human decision history</h3><div className="decision-history">{[...finding.decisions].reverse().map(d => <div key={d.id}><div className="section-label"><strong>{d.reviewer}</strong><span className={`status status-${d.action}`}>{statusLabel[d.action]}</span></div><p>{d.note}</p><time className="small muted">{new Date(d.created_at).toLocaleString()}</time></div>)}</div></section>}
    <div className="review-footer"><p><ShieldQuestion size={14} /> AI output is a hypothesis. You own the decision.</p><div className="review-actions"><Button onClick={() => onReview('approved')}><Check size={15} />Approve</Button><Button variant="outline" onClick={() => onReview('rejected')}><X size={15} />Reject</Button><Button variant="outline" onClick={() => onReview('clarify')}><CircleHelp size={15} />Clarify</Button></div></div>
  </article>
}

