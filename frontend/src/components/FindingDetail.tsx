import { Check, CircleHelp, FileCode2, GitBranch, Network, TriangleAlert, X } from 'lucide-react'
import type { Artifact, AssumptionState, Decision, Finding, RequirementSmell, ReviewStatus } from '../api'
import { chainLabel } from '../lib/assumption-chain'
import { Button } from './ui/button'
import { citationLabel } from '../lib/source-citation'
import { distinctSmells, smellsInRange, SMELL_SOURCE } from '../lib/requirement-smells'
import '../styles/smells-export.css'
import { VisibleText } from '../lib/visible-text'
import { Severity, Status } from './Status'
import { Kbd } from './ShortcutSheet'
import { absoluteTime, relativeTime } from '../lib/format'

export const statusLabel: Record<ReviewStatus, string> = { pending: 'Needs review', approved: 'Approved', rejected: 'Rejected', clarify: 'Clarification needed' }
export function FindingDetail({ finding, number, artifacts = [], smells = [], chain, areaSlot, historySlot, onChain, onSource, onReview, onTrace }: { finding: Finding; number: number; artifacts?: Artifact[]; smells?: RequirementSmell[]; chain?: AssumptionState; areaSlot?: React.ReactNode; historySlot?: React.ReactNode; onChain?: () => void; onSource: (path: string, line: number, endLine?: number) => void; onReview?: (action: Decision['action']) => void; onTrace?: () => void }) {
  const latest = finding.decisions.at(-1)
  return <article className="finding-detail">
    <div className="detail-content">
      <div className="detail-eyebrow"><span className="finding-id" title={`ASM-${String(number).padStart(3, '0')}`}>Assumption {String(number).padStart(2, '0')}</span><Status status={finding.status} /></div>
      <h2 tabIndex={-1}>{finding.title}</h2>
      <div className="detail-meta"><Severity severity={finding.severity} suffix=" impact" />{areaSlot && <span className="detail-meta-area">{areaSlot}</span>}<span className="detail-meta-category"><span>Category</span> {finding.category}</span>{onTrace && <Button variant="ghost" size="sm" className="detail-trace" aria-label="Trace provenance" title="Trace provenance in the graph" onClick={onTrace}><Network size={14} />Trace</Button>}</div>
      {chain && ['blocked', 'covered', 'invalidated'].includes(chain.state) && <div className={`chain-banner chain-banner-${chain.state}`}><GitBranch size={16} /><div><strong>{chainLabel[chain.state]}</strong><p>{chain.reason}</p></div>{onChain && <Button variant="ghost" size="sm" onClick={onChain}>View map</Button>}</div>}
      {historySlot}
      {latest && <div className="latest-decision"><strong>Latest human decision: {statusLabel[latest.action]}</strong><p>{latest.note}</p><span className="small">{latest.reviewer} · <time dateTime={latest.created_at} title={absoluteTime(latest.created_at)}>{relativeTime(latest.created_at)}</time></span></div>}
      <section className="rationale"><h3>Why review this assumption</h3><p>{finding.rationale}</p></section>
      <section><div className="section-label"><h3>Source evidence</h3><span>{finding.evidence.length} {finding.evidence.length === 1 ? 'quote' : 'quotes'}</span></div><div className="evidence-chain">{finding.evidence.map((e, i) => <div className={`evidence-card evidence-${e.role}`} key={`${e.path}-${e.start_line}-${i}`}>
        <div className="evidence-role">{e.role === 'human_requirement' ? 'Human requirement' : e.role === 'generated_decision' ? 'Generated decision' : 'Supporting context'}</div>
        <button className="source-link" aria-label={`${e.path} ${citationLabel(e, artifacts)}`} onClick={() => onSource(e.path, e.start_line, e.end_line)} title={`Open ${e.path} in the stored source`}><FileCode2 size={14} /><span className="source-filename">{e.path.split('/').at(-1)}</span>{e.path.includes('/') && <span className="source-directory">{e.path.slice(0, e.path.lastIndexOf('/'))}</span>}<span className="line-ref">{citationLabel(e, artifacts)}</span></button>
        <pre data-kind={artifacts.find(a => a.path === e.path)?.kind}><VisibleText text={e.quote} /></pre>
        {e.role === 'human_requirement' && <SmellNote smells={smellsInRange(smells, e.path, e.start_line, e.end_line)} />}
      </div>)}</div>{!finding.evidence.length && <p>No source evidence was provided for this candidate.</p>}</section>
      <section className="impact-box"><h3>If this assumption is wrong</h3><p>{finding.impact}</p></section>
      <details className="detail-disclosure" open><summary>Other readings <span>{finding.alternatives.length}</span></summary><ul className="alternatives">{finding.alternatives.map(a => <li key={a}>{a}</li>)}</ul>{!finding.alternatives.length && <p>No alternatives were supplied.</p>}</details>
      <details className="detail-disclosure"><summary>Affected artifacts <span>{finding.affected_artifacts.length}</span></summary><div className="artifact-tags">{finding.affected_artifacts.map(p => <button key={p} onClick={() => onSource(p, 1)}><FileCode2 size={14} />{p}</button>)}</div></details>
      {finding.decisions.length > 0 && <details className="detail-disclosure" open><summary>Human decision history <span>{finding.decisions.length}</span></summary><div className="decision-history">{[...finding.decisions].reverse().map(d => <div key={d.id}><div className="section-label"><strong>{d.reviewer}</strong><span className={`status status-${d.action}`}>{statusLabel[d.action]}</span></div><p>{d.note}</p><time className="small muted" dateTime={d.created_at} title={absoluteTime(d.created_at)}>{relativeTime(d.created_at)}</time></div>)}</div></details>}
      <details className="detail-disclosure"><summary>Details</summary><dl className="provenance-metadata"><dt>Nature</dt><dd>A candidate found by analysis, not a verified defect.</dd><dt>ID</dt><dd className="mono">{finding.id}</dd><dt>Confidence</dt><dd>{finding.confidence} · uncalibrated; not a probability of correctness</dd><dt>Verification</dt><dd>Source quotes are validated against the snapshot. Human approval authorizes the choice; it does not establish behavioral correctness. Inspect verification results separately in provenance.</dd></dl></details>
    </div>
    {onReview && <footer className="review-footer"><span className="review-footer-label">Your decision</span><DecisionButtons onReview={onReview} /></footer>}
  </article>
}

/** Ambiguous requirement wording can invite the generator to assume. */
function SmellNote({ smells }: { smells: RequirementSmell[] }) {
  const terms = distinctSmells(smells)
  if (!terms.length) return null
  return <p className="smell-note" title={`${SMELL_SOURCE}. A hint, not a defect.`}><TriangleAlert size={13} aria-hidden="true" /><span><strong>Ambiguous wording:</strong> {terms.map((s, i) => <span key={s.id} title={s.explanation}>{i > 0 && ', '}<span className="smell-quote">‘{s.term}’</span> <span className="smell-kind">({s.label})</span></span>)}</span></p>
}

/** Approve, Reject and Clarify carry equal weight: no default nudges toward approval. */
export function DecisionButtons({ onReview, size }: { onReview: (action: Decision['action']) => void; size?: 'sm' }) {
  return <div className="review-actions decision-actions">
    <Button variant="outline" size={size} aria-keyshortcuts="A" onClick={() => onReview('approved')}><Check size={15} className="icon-approve" />Approve<Kbd decorative>A</Kbd></Button>
    <Button variant="outline" size={size} aria-keyshortcuts="R" onClick={() => onReview('rejected')}><X size={15} className="icon-reject" />Reject<Kbd decorative>R</Kbd></Button>
    <Button variant="outline" size={size} aria-keyshortcuts="C" onClick={() => onReview('clarify')}><CircleHelp size={15} className="icon-clarify" />Clarify<Kbd decorative>C</Kbd></Button>
  </div>
}
