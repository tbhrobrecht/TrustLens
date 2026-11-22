import { useEffect, useState, type FormEvent } from 'react'
import { Github, FlaskConical, LockKeyhole, LoaderCircle } from 'lucide-react'
import { api, type AnalysisRequest, type BenchmarkSummary } from '../api'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'

export function RepositoryDialog({ open, onOpenChange, onRun, busy }: { open: boolean; onOpenChange: (value: boolean) => void; onRun: (data: AnalysisRequest) => Promise<void>; busy: boolean }) {
  const [source, setSource] = useState<AnalysisRequest['source']>('demo')
  const [method, setMethod] = useState<'default' | 'static' | 'hybrid'>('default')
  const [benchmark, setBenchmark] = useState('')
  const [benchmarks, setBenchmarks] = useState<BenchmarkSummary[]>([])
  const [error, setError] = useState('')
  const [url, setUrl] = useState('')
  const [branch, setBranch] = useState('main')
  const [scope, setScope] = useState('')
  const [maxFiles, setMaxFiles] = useState(30)
  useEffect(() => {
    if (!open || source !== 'benchmark') return
    let active = true
    setError('')
    api.benchmarks().then(data => { if (active) { setBenchmarks(data); setBenchmark(current => current || data[0]?.id || '') } }).catch(() => { if (active) setError('Could not load benchmark scenarios. Check the backend connection.') })
    return () => { active = false }
  }, [open, source])
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return; setError('')
    try { await onRun({ source, repository_url: url, branch, scope, max_files: maxFiles, ...(method !== 'default' ? { analysis_method: method } : {}), ...(source === 'benchmark' ? { benchmark_id: benchmark } : {}) }) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not start the review. Try again.') }
  }
  return <Dialog open={open} onOpenChange={v => { if (!busy) onOpenChange(v) }} title="Start a repository review" description="Create a bounded, read-only snapshot. Existing reviews and decisions are retained.">
    <form onSubmit={submit} className="form-stack">
      <fieldset disabled={busy} className="form-fields">
      <div className="source-options">
        <button type="button" className={source === 'demo' ? 'source-option selected' : 'source-option'} onClick={() => setSource('demo')} aria-pressed={source === 'demo'}><FlaskConical size={20} /><strong>Local demo</strong><span>Curated booking-service fixture</span></button>
        <button type="button" className={source === 'github' ? 'source-option selected' : 'source-option'} onClick={() => setSource('github')} aria-pressed={source === 'github'}><Github size={20} /><strong>Public GitHub</strong><span>Read a commit-pinned snapshot</span></button>
        <button type="button" className={source === 'benchmark' ? 'source-option selected' : 'source-option'} onClick={() => setSource('benchmark')} aria-pressed={source === 'benchmark'}><FlaskConical size={20} /><strong>Research benchmark</strong><span>Synthetic inputs, no labels supplied</span></button>
      </div>
      {source === 'github' ? <><label>Repository URL<input type="url" placeholder="https://github.com/owner/repository" value={url} required onChange={e => setUrl(e.target.value)} /></label><label>Branch or commit<input value={branch} required maxLength={200} onChange={e => setBranch(e.target.value)} /></label></> : source === 'benchmark' ? <label>Synthetic scenario<select aria-label="Synthetic scenario" value={benchmark} onChange={e => setBenchmark(e.target.value)} required><option value="" disabled>Select a scenario</option>{benchmarks.map(item => <option key={item.id} value={item.id}>{item.domain} / {item.id}</option>)}</select></label> : <div className="info-box">Includes human requirements, a generated specification, code, and generated tests. The original demo uses explicitly labeled curated findings.</div>}
      {error && <p role="alert" className="alert alert-error">{error}</p>}
      <label>Analysis method<select aria-label="Analysis method" value={method} onChange={e => setMethod(e.target.value as typeof method)}><option value="default">{source === 'demo' ? 'Original curated demo' : source === 'benchmark' ? 'Automatic static baseline (offline)' : 'Semantic + static if configured; otherwise ingest only'}</option><option value="static">Automatic static baseline (offline)</option><option value="hybrid">LLM semantic analysis + static discovery</option></select></label>
      <div className="form-row"><label>File or folder scope <span className="muted">optional</span><input placeholder="e.g. src/ or requirements.md" value={scope} maxLength={300} onChange={e => setScope(e.target.value)} /></label><label className="file-limit">Maximum files<input type="number" min={1} max={100} value={maxFiles} required onChange={e => setMaxFiles(Number(e.target.value))} /></label></div>
      </fieldset>
      <p className="small muted flex-line"><LockKeyhole size={14} /> Read-only access. Repository code is never executed.</p>
      <Button type="submit" disabled={busy || (source === 'benchmark' && !benchmark)} className="full-width">{busy ? <><LoaderCircle size={16} className="spin" /> Ingesting and analyzing…</> : 'Start review'}</Button>
    </form>
  </Dialog>
}

