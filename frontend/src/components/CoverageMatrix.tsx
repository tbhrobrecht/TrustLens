import { useEffect, useState } from 'react'
import { LoaderCircle, Table2 } from 'lucide-react'
import { api, type CoverageFinding, type CoverageLink, type CoverageReport, type CoverageRow, type CoverageVerdict } from '../api'
import { statusLabel } from './FindingDetail'
import { Button } from './ui/button'
import '../styles/coverage-agreement.css'

export const verdictLabel: Record<CoverageVerdict, string> = { covered: 'Covered', partial: 'Partial', not_covered: 'Not covered' }
const lanes = [['specification', 'Spec', 'specification'], ['code', 'Code', 'code'], ['tests', 'Tests', 'test']] as const
type Filter = 'all' | CoverageVerdict
const LIMIT = 4

const ref = (path: string | null, start: number | null, end: number | null) => !path ? '' : !start ? path : `${path}:L${start}${end && end !== start ? `–${end}` : ''}`
const code = (n: number) => `ASM-${String(n).padStart(3, '0')}`

interface Props {
  /** Re-fetched whenever the analysis object changes (for example after a decision). */
  analysis: { id: string; findings: unknown[] }
  onFinding: (id: string) => void
  onSource: (path: string, line: number, endLine?: number) => void
}

export function CoverageMatrix({ analysis, onFinding, onSource }: Props) {
  const [report, setReport] = useState<CoverageReport | null>(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Filter>('all')
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set())

  useEffect(() => {
    let live = true
    setError('')
    Promise.resolve().then(() => api.coverage(analysis.id)).then(r => { if (live) setReport(r) }, e => { if (live) setError(e instanceof Error ? e.message : 'Coverage could not be loaded.') })
    return () => { live = false }
  }, [analysis])

  if (error && !report) return <div className="cov-state" role="alert">{error}</div>
  if (!report) return <div className="cov-state" role="status"><LoaderCircle className="spin" size={18} />Tracing requirement coverage…</div>

  const { summary } = report
  const rows = report.rows.filter(r => filter === 'all' || r.verdict === filter)
  const source = (path: string | null, start: number | null, end: number | null) => { if (path) onSource(path, start ?? 1, end ?? start ?? 1) }
  const toggle = (id: string) => setExpanded(current => { const next = new Set(current); if (next.has(id)) next.delete(id); else next.add(id); return next })

  return <div className="coverage-view">
    <div className="cov-header">
      {summary.requirements > 0 && <div className="coverage-strip" aria-hidden="true">
        <span style={{ flex: summary.covered }} />
        <span style={{ flex: summary.partial }} />
        <span style={{ flex: summary.not_covered }} />
      </div>}
      <div className="cov-summary" aria-label="Coverage summary">
        <span><strong>{summary.requirements}</strong> requirement{summary.requirements === 1 ? '' : 's'}</span>
        <span className="cov-verdict-text cov-covered"><strong>{summary.covered}</strong> covered</span>
        <span className="cov-verdict-text cov-partial"><strong>{summary.partial}</strong> partial</span>
        <span className="cov-verdict-text cov-not_covered"><strong>{summary.not_covered}</strong> not covered</span>
        <span><strong>{summary.orphans}</strong> orphan decision{summary.orphans === 1 ? '' : 's'}</span>
      </div>
      <div className="segmented" role="group" aria-label="Filter by coverage">
        {(['all', 'covered', 'partial', 'not_covered'] as const).map(value => <button key={value} aria-pressed={filter === value} onClick={() => setFilter(value)}>{value === 'all' ? 'All' : verdictLabel[value]}</button>)}
      </div>
    </div>
    <p className="cov-rule">{report.rule}</p>

    {report.rows.length === 0 ? <div className="cov-empty"><Table2 size={22} /><h2>No requirements in this snapshot</h2><p>Coverage is traced from requirement clauses cited by assumptions or linked by discovery. Include a requirements baseline in a new review.</p></div> :
      <div className="cov-table-wrap">
        <table className="cov-table">
          <thead><tr><th scope="col" className="cov-req-col">Requirement</th>{lanes.map(([key, label]) => <th scope="col" key={key}>{label}</th>)}<th scope="col">Assumptions</th><th scope="col">Coverage</th></tr></thead>
          <tbody>
            {rows.map(row => <tr key={row.requirement_id}>
              <th scope="row" className="cov-req-col">
                <span className="cov-quote">{row.granularity === 'file' ? <em>Whole file (no cited clauses)</em> : row.quote}</span>
                {row.path && <button className="cov-ref mono" onClick={() => source(row.path, row.start_line, row.end_line)} aria-label={`Open requirement source ${ref(row.path, row.start_line, row.end_line)}`}>{ref(row.path, row.start_line, row.end_line)}</button>}
              </th>
              {lanes.map(([key, label, noun]) => <td key={key}><Lane row={row} items={row[key]} label={label} noun={noun} open={expanded.has(row.requirement_id)} onMore={() => toggle(row.requirement_id)} onSource={source} /></td>)}
              <td><Findings items={row.findings} onFinding={onFinding} /></td>
              <td><span className={`cov-verdict cov-${row.verdict}`}>{verdictLabel[row.verdict]}</span>{row.needs_review && <span className="cov-flag" title="A linked assumption is pending or awaiting clarification">Needs review</span>}</td>
            </tr>)}
            {!rows.length && <tr><td colSpan={6} className="cov-none">No requirements match this filter.</td></tr>}
          </tbody>
        </table>
      </div>}

    <section className="cov-orphans" aria-labelledby="cov-orphans-title">
      <h2 id="cov-orphans-title">Orphan generated decisions <span className="cov-count">{report.orphans.length}</span></h2>
      <p className="cov-rule">{report.orphan_rule}</p>
      {report.orphans.length ? <ul>{report.orphans.map(o => <li key={o.node_id}>
        <div className="cov-orphan-main"><span className="cov-quote">{o.label}</span>{o.path && <button className="cov-ref mono" onClick={() => source(o.path, o.start_line, o.end_line)} aria-label={`Open decision source ${ref(o.path, o.start_line, o.end_line)}`}>{ref(o.path, o.start_line, o.end_line)}</button>}</div>
        <div className="cov-orphan-meta"><span>{o.reason}</span><Findings items={o.findings} onFinding={onFinding} /></div>
      </li>)}</ul> : <p className="cov-none">Every generated decision traces to an approved, requirement-derived assumption.</p>}
    </section>
  </div>
}

function Lane({ row, items, label, noun, open, onMore, onSource }: { row: CoverageRow; items: CoverageLink[]; label: string; noun: string; open: boolean; onMore: () => void; onSource: (path: string | null, start: number | null, end: number | null) => void }) {
  if (!items.length) return <span className="cov-dash" aria-label={`No linked ${noun}`}>—</span>
  const shown = open ? items : items.slice(0, LIMIT)
  return <div className="cov-lane">
    <span className="cov-lane-count" aria-label={`${items.length} linked ${label.toLowerCase()}`}>{items.length}</span>
    <ul>{shown.map(item => <li key={item.node_id}><button className={`cov-ref mono ${item.provenance === 'llm_proposed' ? 'cov-proposed' : ''}`} title={`${ref(item.path, item.start_line, item.end_line)}\n${item.label}${item.provenance === 'llm_proposed' ? '\nLLM-proposed link' : ''}`} aria-label={ref(item.path, item.start_line, item.end_line) || item.label} disabled={!item.path} onClick={() => onSource(item.path, item.start_line, item.end_line)}>{ref(item.path?.split('/').pop() ?? null, item.start_line, item.end_line) || item.label}</button></li>)}</ul>
    {items.length > LIMIT && <Button variant="ghost" size="sm" className="cov-more" aria-expanded={open} aria-label={`${open ? 'Show fewer' : `Show all ${items.length}`} ${noun} links for ${row.quote.slice(0, 40)}`} onClick={onMore}>{open ? 'Show fewer' : `+${items.length - LIMIT} more`}</Button>}
  </div>
}

function Findings({ items, onFinding }: { items: CoverageFinding[]; onFinding: (id: string) => void }) {
  if (!items.length) return <span className="cov-dash" aria-label="No linked assumptions">—</span>
  return <ul className="cov-findings">{items.map(f => <li key={f.finding_id}><button className={`cov-finding status-${f.status}`} title={`${f.title} · ${statusLabel[f.status]}`} aria-label={`Open ${code(f.number)}: ${f.title} (${statusLabel[f.status]})`} onClick={() => onFinding(f.finding_id)}><span className="mono">{code(f.number)}</span><span className="cov-dot" aria-hidden="true" /></button></li>)}</ul>
}
