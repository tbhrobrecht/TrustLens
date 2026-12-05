import { useEffect, useState } from 'react'
import { Users } from 'lucide-react'
import { api, type AgreementReport } from '../api'
import { statusLabel } from './FindingDetail'
import '../styles/coverage-agreement.css'

const code = (n: number) => `ASM-${String(n).padStart(3, '0')}`

/** Pilot inter-reviewer agreement over each reviewer's latest decision. Optional: failures hide the panel. */
export function AgreementPanel({ analysis, onFinding }: { analysis: { id: string; findings: unknown[] }; onFinding: (id: string) => void }) {
  const [report, setReport] = useState<AgreementReport | null>(null)
  useEffect(() => {
    let live = true
    Promise.resolve().then(() => api.agreement(analysis.id)).then(r => { if (live) setReport(r ?? null) }, () => { if (live) setReport(null) })
    return () => { live = false }
  }, [analysis])
  if (!report) return null

  const ready = report.reviewers.length >= 2 && report.multi_reviewer_findings > 0
  return <section className="agreement-panel" aria-labelledby="agreement-title">
    <div className="agr-head">
      <h2 id="agreement-title">Reviewer agreement</h2>
      <span className="agr-label">{report.label}</span>
    </div>
    {!ready ? <div className="agr-empty"><Users size={18} aria-hidden="true" /><div><strong>{report.reviewers.length < 2 ? 'Agreement needs two reviewers' : 'No overlapping decisions yet'}</strong><p>{report.note} {report.reviewers.length === 1 ? `Only ${report.reviewers[0]} has recorded decisions.` : ''}</p></div></div> : <>
      <div className="agr-metrics">
        <div className="agr-alpha">
          <span className="agr-value" aria-label={`Krippendorff's alpha ${report.alpha === null ? 'undefined' : report.alpha.toFixed(2)}`}>α {report.alpha === null ? '—' : report.alpha.toFixed(2)}</span>
          <span className="agr-caption">Krippendorff, nominal · n = {report.multi_reviewer_findings} assumption{report.multi_reviewer_findings === 1 ? '' : 's'}, {report.pairable_values} ratings</span>
        </div>
        <dl className="agr-stats">
          <div><dt>Pairwise agreement</dt><dd>{report.percent_agreement === null ? '—' : `${Math.round(report.percent_agreement * 100)}%`}</dd></div>
          <div><dt>Reviewers</dt><dd>{report.reviewers.length}</dd></div>
          <div><dt>To adjudicate</dt><dd>{report.disagreements.length}</dd></div>
        </dl>
      </div>
      <p className="agr-note">{report.note}</p>
      <div className="agr-queue">
        <h3>Adjudication queue</h3>
        {report.disagreements.length ? <ul>{report.disagreements.map(d => <li key={d.finding_id}>
          <button className="text-button" onClick={() => onFinding(d.finding_id)}><span className="mono">{code(d.number)}</span>{d.title}</button>
          <ul className="agr-ratings" aria-label={`Reviewer actions for ${code(d.number)}`}>{d.ratings.map(r => <li key={r.reviewer} title={r.note}><span>{r.reviewer}</span><span className={`status status-${r.action}`}>{statusLabel[r.action]}</span></li>)}</ul>
        </li>)}</ul> : <p className="agr-none">No disagreements. Reviewers' latest actions match on every shared assumption.</p>}
      </div>
    </>}
  </section>
}
