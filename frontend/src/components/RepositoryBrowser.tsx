import { useEffect, useRef, useState } from 'react'
import { FileCode2, FileText, FolderOpen, GitCommitHorizontal, Search } from 'lucide-react'
import type { Analysis } from '../api'
import { Button } from './ui/button'

export function RepositoryBrowser({ analysis, path, line, endLine = line, onSelect }: { analysis: Analysis; path: string; line: number; endLine?: number; onSelect: (path: string, line: number) => void }) {
  const [search, setSearch] = useState('')
  const selected = path ? analysis.snapshot.artifacts.find(a => a.path === path) : analysis.snapshot.artifacts[0]
  const target = useRef<HTMLTableRowElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const lines = selected?.content.split('\n') ?? []
  useEffect(() => {
    const row = target.current, container = scroller.current
    if (!row || !container) return
    // Scroll only the source pane; scrollIntoView also moves the dialog and page.
    const top = container.scrollTop + row.getBoundingClientRect().top - container.getBoundingClientRect().top - (container.clientHeight - row.offsetHeight) / 2
    container.scrollTo?.({ top: Math.max(0, top) })
  }, [path, line])
  const files = analysis.snapshot.artifacts.filter(a => a.path.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
  return <div className="repository-browser"><aside className="file-tree"><div className="tree-heading"><FolderOpen size={16} />Snapshot files <span>{analysis.snapshot.artifacts.length}</span></div><label className="search-field"><Search size={15} /><input type="search" aria-label="Search snapshot files" placeholder="Filter paths" value={search} onChange={e => setSearch(e.target.value)} /></label><div className="file-list">{files.map(a => <button key={a.path} className={a.path === selected?.path ? 'active' : ''} aria-pressed={a.path === selected?.path} onClick={() => onSelect(a.path, 1)}>{a.kind === 'code' || a.kind === 'test' ? <FileCode2 size={15} /> : <FileText size={15} />}<span>{a.path}<small>{a.kind}</small></span></button>)}{!files.length && <p className="small muted">No matching files.</p>}</div></aside><div className="source-view">{selected ? <><div className="source-toolbar"><span className="mono">{selected.path}</span><span>{selected.size_bytes.toLocaleString()} bytes</span><form className="goto-line" onSubmit={e => { e.preventDefault(); const data = new FormData(e.currentTarget); onSelect(selected.path, Number(data.get('line'))) }}><label>Line<input key={`${selected.path}-${line}`} aria-label="Go to source line" name="line" type="number" min={1} max={lines.length} defaultValue={Math.min(line, lines.length)} required /></label><Button variant="outline" size="sm" type="submit">Go</Button></form></div><div className="source-revision"><GitCommitHorizontal size={14} /><span className="mono" title={analysis.snapshot.revision}>{analysis.snapshot.revision.slice(0, 12)}</span><span>Read-only snapshot</span></div><div className="source-scroll" ref={scroller} tabIndex={0} role="region" aria-label={`Source content of ${selected.path}`}><table aria-label={`Source of ${selected.path}`} className="source-code"><tbody>{lines.map((text, i) => <tr key={i} ref={i + 1 === line ? target : undefined} className={i + 1 >= line && i + 1 <= endLine ? 'highlight-line' : ''}><td className="line-number">{i + 1}</td><td><pre>{text || ' '}</pre></td></tr>)}</tbody></table></div></> : <div className="detail-placeholder"><h2>{path ? 'Source file unavailable' : 'No source files'}</h2><p>{path ? `${path} is not present in this snapshot.` : 'This snapshot has no readable artifacts.'}</p></div>}</div></div>
}
