import { useState, type FormEvent } from 'react'
import { Github, FlaskConical, ArrowRight, LockKeyhole, LoaderCircle } from 'lucide-react'
import type { AnalysisRequest } from '../api'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'

export function RepositoryDialog({ open, onOpenChange, onRun, busy }: { open: boolean; onOpenChange: (value: boolean) => void; onRun: (data: AnalysisRequest) => Promise<void>; busy: boolean }) {
  const [source, setSource] = useState<'demo' | 'github'>('demo')
  const [url, setUrl] = useState('')
  const [branch, setBranch] = useState('main')
  const [scope, setScope] = useState('')
  const [maxFiles, setMaxFiles] = useState(30)
  function submit(event: FormEvent) { event.preventDefault(); void onRun({ source, repository_url: url, branch, scope, max_files: maxFiles }) }
  return <Dialog open={open} onOpenChange={v => { if (!busy) onOpenChange(v) }} title="Start a repository review" description="Select the context. Trace the decisions. Keep humans in control.">
    <form onSubmit={submit} className="form-stack">
      <div className="source-options">
        <button type="button" className={source === 'demo' ? 'source-option selected' : 'source-option'} onClick={() => setSource('demo')} aria-pressed={source === 'demo'}><FlaskConical size={20} /><strong>Local demo</strong><span>Curated booking-service fixture</span></button>
        <button type="button" className={source === 'github' ? 'source-option selected' : 'source-option'} onClick={() => setSource('github')} aria-pressed={source === 'github'}><Github size={20} /><strong>Public GitHub</strong><span>Read a commit-pinned snapshot</span></button>
      </div>
      {source === 'github' ? <><label>Repository URL<input type="url" placeholder="https://github.com/owner/repository" value={url} required onChange={e => setUrl(e.target.value)} /></label><label>Branch or commit<input value={branch} required maxLength={200} onChange={e => setBranch(e.target.value)} /></label></> : <div className="info-box">Includes human requirements, a generated specification, code, and generated tests. Findings are deterministic examples, explicitly labeled as demo hypotheses.</div>}
      <div className="form-row"><label>File or folder scope <span className="muted">optional</span><input placeholder="e.g. src/ or requirements.md" value={scope} maxLength={300} onChange={e => setScope(e.target.value)} /></label><label className="file-limit">Maximum files<input type="number" min={1} max={100} value={maxFiles} required onChange={e => setMaxFiles(Number(e.target.value))} /></label></div>
      <p className="small muted flex-line"><LockKeyhole size={14} /> Read-only access. Repository code is never executed.</p>
      <Button type="submit" disabled={busy} className="full-width">{busy ? <><LoaderCircle size={16} className="spin" /> Ingesting and analyzing…</> : <>Start review <ArrowRight size={16} /></>}</Button>
    </form>
  </Dialog>
}

