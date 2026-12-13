import { useEffect, useRef, useState } from 'react'
import { ArrowLeft, FileCode2, FileText, FolderOpen, GitCommitHorizontal, Search, WrapText } from 'lucide-react'
import { readPreference, writePreference } from '../lib/storage'
import type { Analysis, RequirementSmell } from '../api'
import { Button } from './ui/button'
import { originalPDFUrl, pdfPageForLine } from '../lib/source-citation'
import { segmentLine, SMELL_SOURCE } from '../lib/requirement-smells'
import '../styles/smells-export.css'
import { VisibleText } from '../lib/visible-text'

export function RepositoryBrowser({ analysis, path, line, endLine = line, smells = [], highlight = true, onSelect, onBack, backLabel }: { analysis: Analysis; path: string; line: number; endLine?: number; smells?: RequirementSmell[]; /** Highlight the cited lines; off when simply browsing. */ highlight?: boolean; onSelect: (path: string, line: number) => void; onBack?: () => void; backLabel?: string }) {
  const [search, setSearch] = useState('')
  const [wrap, setWrap] = useState(() => readPreference('trustlens.wrap') === 'true')
  const selected = path ? analysis.snapshot.artifacts.find(a => a.path === path) : analysis.snapshot.artifacts[0]
  const pdfPage = pdfPageForLine(selected, line)
  const pdfUrl = selected ? originalPDFUrl(analysis, selected, pdfPage) : undefined
  const target = useRef<HTMLTableRowElement>(null)
  const scroller = useRef<HTMLDivElement>(null)
  const lines = selected?.content.split('\n') ?? []
  const smellsByLine = new Map<number, RequirementSmell[]>()
  for (const s of smells) if (s.path === selected?.path) smellsByLine.set(s.line, [...smellsByLine.get(s.line) ?? [], s])
  useEffect(() => {
    const row = target.current, container = scroller.current
    if (!row || !container) return
    // Scroll only the source pane; scrollIntoView also moves the dialog and page.
    const top = container.scrollTop + row.getBoundingClientRect().top - container.getBoundingClientRect().top - (container.clientHeight - row.offsetHeight) / 2
    container.scrollTo?.({ top: Math.max(0, top) })
  }, [path, line])
  const citations = analysis.findings.flatMap((finding, index) =>
    finding.evidence.filter(e => e.path === selected?.path).map(e => ({
      line: e.start_line, title: finding.title, number: index + 1,
    }))).sort((a, b) => a.line - b.line)
  const files = analysis.snapshot.artifacts.filter(a => a.path.toLocaleLowerCase().includes(search.toLocaleLowerCase()))
  return <div className="repository-browser"><aside className="file-tree"><div className="tree-heading"><FolderOpen size={16} />Snapshot files <span>{analysis.snapshot.artifacts.length}</span></div><label className="search-field"><Search size={15} /><input type="search" aria-label="Search snapshot files" placeholder="Filter paths" value={search} onChange={e => setSearch(e.target.value)} /></label><div className="file-list">{files.map(a => <button key={a.path} className={a.path === selected?.path ? 'active' : ''} aria-pressed={a.path === selected?.path} onClick={() => onSelect(a.path, 1)}>{a.kind === 'code' || a.kind === 'test' ? <FileCode2 size={15} /> : <FileText size={15} />}<span>{a.path}</span>{a.kind !== 'other' && <small>{a.kind}</small>}</button>)}{!files.length && <p className="small muted">No matching files.</p>}</div>
    {selected && citations.length > 0 && <div className="source-index">
      <h3>Cited lines</h3>
      {citations.map((citation, index) => <button key={index} onClick={() => onSelect(selected.path, citation.line)}
        aria-current={line === citation.line ? 'location' : undefined}>
        <span className="mono">L{citation.line} · ASM-{String(citation.number).padStart(3, '0')}</span>
        {citation.title}
      </button>)}
    </div>}
  </aside><div className="source-view">{selected ? <><div className="source-toolbar"><span className="mono source-path">{selected.path}</span><span className="source-meta">{selected.size_bytes.toLocaleString()} {selected.media_type === 'application/pdf' ? 'text bytes' : 'bytes'}</span><span className="source-meta source-revision-tag" title={`${analysis.snapshot.revision} · read-only snapshot`}><GitCommitHorizontal size={13} /><span className="mono">{analysis.snapshot.revision.slice(0, 7)}</span></span><Button variant="ghost" size="sm" className="wrap-toggle" aria-pressed={wrap} title="Wrap long lines" onClick={() => { setWrap(!wrap); writePreference('trustlens.wrap', String(!wrap)) }}><WrapText size={14} />Wrap</Button><form className="goto-line" onSubmit={e => { e.preventDefault(); const data = new FormData(e.currentTarget); onSelect(selected.path, Number(data.get('line'))) }}><label>Line<input key={`${selected.path}-${line}`} aria-label="Go to source line" name="line" type="number" min={1} max={lines.length} defaultValue={Math.min(line, lines.length)} required /></label><Button variant="outline" size="sm" type="submit" className="visually-hidden">Go</Button></form>{onBack && <Button variant="ghost" size="sm" onClick={onBack}><ArrowLeft size={14} />Back to {backLabel ?? 'assumption'}</Button>}</div>{selected.media_type === 'application/pdf' && <div className="pdf-provenance"><span>Extracted PDF text - {selected.page_count} source pages{pdfPage ? ` - page ${pdfPage}` : ''}</span><span title={selected.source_sha256 || undefined}>Source SHA-256: {selected.source_sha256?.slice(0, 12)}</span>{pdfUrl && <a href={pdfUrl} target="_blank" rel="noopener noreferrer">Open original PDF</a>}<span>Quotes match this extracted snapshot. Check the PDF for layout and diagrams.</span></div>}<div className="source-scroll" ref={scroller} tabIndex={0} role="region" aria-label={`Source content of ${selected.path}`}><table aria-label={`Source of ${selected.path}`} className={`source-code ${wrap ? 'source-wrap' : ''}`}><tbody>{lines.map((text, i) => <tr key={i} data-pdf-page={pdfPageForLine(selected, i + 1)} ref={i + 1 === line ? target : undefined} className={highlight && i + 1 >= line && i + 1 <= endLine ? 'highlight-line' : i + 1 === line ? 'current-line' : ''}><td className="line-number">{i + 1}{selected.pages?.some(p => p.start_line === i + 1) && <small className="pdf-page-marker">p.{pdfPageForLine(selected, i + 1)}</small>}</td><td><pre>{smellsByLine.has(i + 1) ? <SmellLine text={text} smells={smellsByLine.get(i + 1)!} /> : <VisibleText text={text || ' '} />}</pre></td></tr>)}</tbody></table></div></> : <div className="detail-placeholder"><h2>{path ? 'Source file unavailable' : 'No source files'}</h2><p>{path ? `${path} is not present in this snapshot.` : 'This snapshot has no readable artifacts.'}</p></div>}</div></div>
}

function SmellLine({ text, smells }: { text: string; smells: RequirementSmell[] }) {
  return <>{segmentLine(text, smells).map((part, i) => part.smell ? <mark key={i} className="smell-term" tabIndex={0} title={`Ambiguous wording · ${part.smell.label}. ${part.smell.explanation} (${SMELL_SOURCE})`} data-smell={part.smell.category}>{part.text}</mark> : part.text)}</>
}
