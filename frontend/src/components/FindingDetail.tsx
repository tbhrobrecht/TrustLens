import { Check, CircleHelp, FileCode2, GitBranch, Network, ShieldQuestion, TriangleAlert, X } from 'lucide-react'
import type { Artifact, AssumptionState, Decision, Finding, RequirementSmell, ReviewStatus } from '../api'
import { chainLabel } from '../lib/assumption-chain'
import { Button } from './ui/button'
import { citationLabel } from '../lib/source-citation'
import { distinctSmells, smellsInRange, SMELL_SOURCE } from '../lib/requirement-smells'
import '../styles/smells-export.css'
import { VisibleText } from '../lib/visible-text'

export const statusLabel: Record<ReviewStatus, string> = { pending: 'Needs review', approved: 'Approved', rejected: 'Rejected', clarify: 'Clarification needed' }
export function FindingDetail({ finding, number, artifacts = [], smells = [], chain, areaSlot, historySlot, onChain, onSource, onReview, onTrace }: { finding: Finding; number: number; artifacts?: Artifact[]; smells?: RequirementSmell[]; chain?: AssumptionState; areaSlot?: React.ReactNode; historySlot?: React.ReactNode; onChain?: () => void; onSource: (path: string, line: number, endLine?: number) => void; onReview?: (action: Decision['action']) => void; onTrace: () => void }) {
  const latest = finding.decisions.at(-1)
  return <article className="finding-detail">
    <div className="detail-content">
      <div className="detail-eyebrow"><span className="mono">ASM-{String(number).padStart(3, '0')}</span><span className="hypothesis-label"><ShieldQuestion size={14} />Hypothesis</span><span className={`status status-${finding.status}`}>{statusLabel[finding.status]}</span></div>
      <h2 tabIndex={-1}>{finding.title}</h2>
      <div className="detail-badges"><span className={`severity severity-${finding.severity}`}>{finding.severity} potential impact</span><span className="tag">{finding.category}</span>{areaSlot}<Button variant="outline" size="sm" onClick={onTrace}><Network size={14} />Trace provenance</Button></div>
      {chain && ['blocked', 'covered', 'invalidated'].includes(chain.state) && <div className={`chain-banner chain-banner-${chain.state}`}><GitBranch size={16} /><div><strong>{chainLabel[chain.state]}</strong><p>{chain.reason}</p></div>{onChain && <Button variant="ghost" size="sm" onClick={onChain}>View map</Button>}</div>}
      {historySlot}
      {latest && <div className="latest-decision"><strong>Latest human decision: {statusLabel[latest.action]}</strong><p>{latest.note}</p><span className="small">{latest.reviewer} · {new Date(latest.created_at).toLocaleString()}</span></div>}
      <section><h3>Why review this assumption</h3><p>{finding.rationale}</p></section>
      <section><div className="section-label"><h3>Source evidence</h3><span>{finding.evidence.length} references · exact snapshot quotes</span></div><div className="evidence-chain">{finding.evidence.map((e, i) => <div className={`evidence-card evidence-${e.role}`} key={`${e.path}-${e.start_line}-${i}`}>
        <div className="evidence-role">{e.role === 'human_requirement' ? 'Human requirement' : e.role === 'generated_decision' ? 'Generated decision' : 'Supporting context'}</div>
        <button className="source-link" onClick={() => onSource(e.path, e.start_line, e.end_line)} title="Inspect stored source without leaving this assumption"><FileCode2 size={14} /><span>{e.path}</span><span className="mono line-ref">{citationLabel(e, artifacts)}</span></button>
        <pre><VisibleText text={e.quote} /></pre>
        {e.role === 'human_requirement' && <SmellNote smells={smellsInRange(smells, e.path, e.start_line, e.end_line)} />}
      </div>)}</div>{!finding.evidence.length && <p>No source evidence was provided for this candidate.</p>}</section>
      <section className="impact-box"><h3>Potential downstream impact</h3><p>{finding.impact}</p></section>
      <details className="detail-disclosure" open><summary>Alternative interpretations <span>{finding.alternatives.length}</span></summary><ul className="alternatives">{finding.alternatives.map(a => <li key={a}>{a}</li>)}</ul>{!finding.alternatives.length && <p>No alternatives were supplied.</p>}</details>
      <details className="detail-disclosure"><summary>Affected artifacts <span>{finding.affected_artifacts.length}</span></summary><div className="artifact-tags">{finding.affected_artifacts.map(p => <button key={p} onClick={() => onSource(p, 1)}><FileCode2 size={14} />{p}</button>)}</div></details>
      {finding.decisions.length > 0 && <details className="detail-disclosure" open><summary>Human decision history <span>{finding.decisions.length}</span></summary><div className="decision-history">{[...finding.decisions].reverse().map(d => <div key={d.id}><div className="section-label"><strong>{d.reviewer}</strong><span className={`status status-${d.action}`}>{statusLabel[d.action]}</span></div><p>{d.note}</p><time className="small muted">{new Date(d.created_at).toLocaleString()}</time></div>)}</div></details>}
      <details className="detail-disclosure"><summary>Candidate metadata</summary><dl className="provenance-metadata"><dt>ID</dt><dd className="mono">{finding.id}</dd><dt>Confidence</dt><dd>{finding.confidence} · uncalibrated; not a probability of correctness</dd><dt>Verification</dt><dd>Source quotes are validated against the snapshot. Human approval authorizes the choice; it does not establish behavioral correctness. Inspect verification results separately in provenance.</dd></dl></details>
    </div>
    {onReview && <footer className="review-footer"><span className="small muted">Record a human decision for this snapshot</span><div className="review-actions"><Button onClick={() => onReview('approved')}><Check size={16} />Approve</Button><Button variant="outline" onClick={() => onReview('rejected')}><X size={16} />Reject</Button><Button variant="outline" onClick={() => onReview('clarify')}><CircleHelp size={16} />Clarify</Button></div></footer>}
  </article>
}

/** Ambiguous requirement wording can invite the generator to assume. */
function SmellNote({ smells }: { smells: RequirementSmell[] }) {
  const terms = distinctSmells(smells)
  if (!terms.length) return null
  return <p className="smell-note" title={`${SMELL_SOURCE}. A hint, not a defect.`}><TriangleAlert size={13} aria-hidden="true" /><span><strong>Ambiguous wording:</strong> {terms.map((s, i) => <span key={s.id} title={s.explanation}>{i > 0 && ', '}<span className="smell-quote">‘{s.term}’</span> <span className="smell-kind">({s.label})</span></span>)}</span></p>
}
