import { useMemo, useState } from 'react'
import { FileText, ChevronRight } from 'lucide-react'
import type { Finding } from '../api'
import { citationLabel } from '../lib/source-citation'
import { VisibleText } from '../lib/visible-text'
import { code } from './AssumptionGraph'

export type SourceProps = { onSource: (path: string, start: number, end: number) => void }

export function Citations({ finding, path, onSource }: SourceProps & { finding: Finding; path?: string }) {
  return <div className="map-citations">{finding.evidence.filter(e => !path || e.path === path).map((e, i) =>
    <div key={i}>
      <button className="source-link" onClick={() => onSource(e.path, e.start_line, e.end_line)}>
        <FileText size={14} />{!path && e.path} {citationLabel(e)} · {e.role === 'human_requirement' ? 'Requirement' : e.role === 'generated_decision' ? 'Generated decision' : 'Context'}
      </button>
      <pre><VisibleText text={e.quote} /></pre>
    </div>)}</div>
}

export function MapFiles({ findings, selected, scope, onSelect, onSource }: SourceProps & {
  findings: Finding[]; selected: Finding; scope?: Set<string> | null; onSelect: (id: string) => void
}) {
  const sources = useMemo(() => {
    const index = new Map<string, Finding[]>()
    for (const f of findings) {
      if (scope && !scope.has(f.id)) continue
      for (const path of new Set(f.evidence.map(e => e.path))) {
        if (!index.has(path)) index.set(path, [])
        index.get(path)!.push(f)
      }
    }
    return index
  }, [findings, scope])
  const [path, setPath] = useState(selected.evidence[0]?.path)
  const [query, setQuery] = useState('')
  const paths = [...sources.keys()].filter(p => p.toLowerCase().includes(query.trim().toLowerCase()))
  const active = paths.includes(path) ? path : paths[0]
  const matches = sources.get(active) ?? []
  if (!sources.size) return <p className="detail-placeholder">No source files are cited in this area.</p>
  return <div className="map-files">
    <section aria-label="Source files">
      <input type="search" aria-label="Filter source files" placeholder="Find a file…" value={query} onChange={e => setQuery(e.target.value)} />
      {paths.map(p => <button key={p} aria-pressed={p === active} onClick={() => {
        setPath(p)
        const connected = sources.get(p)!
        if (!connected.includes(selected)) onSelect(connected[0].id)
      }}>
        <FileText size={15} /><span>{p}</span><small>{sources.get(p)!.length}</small>
      </button>)}
    </section>
    <section key={active} aria-label="File connections">
      {active ? <><h3>{active}</h3>
        <p>{matches.length} {matches.length === 1 ? 'assumption cites' : 'assumptions cite'} this file</p>
        {matches.map(f => <article key={f.id}>
          <button aria-pressed={selected.id === f.id} onClick={() => onSelect(f.id)}>
            <span><small className="mono">{code(findings, f.id)}</small>{f.title}</span><ChevronRight size={16} />
          </button>
          <Citations finding={f} path={active} onSource={onSource} />
        </article>)}</> : <p>No files match your search.</p>}
    </section>
  </div>
}
