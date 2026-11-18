import { useEffect, useRef } from 'react'
import { FileCode2, FileText, FolderOpen, GitCommitHorizontal } from 'lucide-react'
import type { Analysis } from '../api'

export function RepositoryBrowser({ analysis, path, line, onSelect }: { analysis: Analysis; path: string; line: number; onSelect: (path: string, line: number) => void }) {
  const selected = analysis.snapshot.artifacts.find(a => a.path === path) ?? analysis.snapshot.artifacts[0]
  const target = useRef<HTMLTableRowElement>(null)
  useEffect(() => { target.current?.scrollIntoView?.({ block: 'center', behavior: 'smooth' }) }, [path, line])
  return <div className="repository-browser"><aside className="file-tree"><div className="tree-heading"><FolderOpen size={15} /> Snapshot files <span>{analysis.snapshot.artifacts.length}</span></div>{analysis.snapshot.artifacts.map(a => <button key={a.path} className={a.path === selected?.path ? 'active' : ''} onClick={() => onSelect(a.path, 1)}>{a.kind === 'code' || a.kind === 'test' ? <FileCode2 size={15} /> : <FileText size={15} />}<span>{a.path}</span><small>{a.kind}</small></button>)}</aside><div className="source-view">{selected && <><div className="source-toolbar"><span className="mono">{selected.path}</span><span>{selected.size_bytes.toLocaleString()} bytes</span></div><div className="source-revision"><GitCommitHorizontal size={14} />{analysis.snapshot.revision.slice(0, 12)}<span>Read-only snapshot</span></div><div className="source-scroll"><table aria-label={`Source of ${selected.path}`} className="source-code"><tbody>{selected.content.split('\n').map((text, i) => <tr key={i} ref={i + 1 === line ? target : undefined} className={i + 1 === line ? 'highlight-line' : ''}><td className="line-number">{i + 1}</td><td><pre>{text || ' '}</pre></td></tr>)}</tbody></table></div></>}</div></div>
}

