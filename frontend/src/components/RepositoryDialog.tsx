import { useEffect, useState, type FormEvent } from 'react'
import { Github, FlaskConical, LockKeyhole, LoaderCircle } from 'lucide-react'
import { api, type AnalysisRequest, type BenchmarkSummary } from '../api'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { LLMReadiness } from './LLMReadiness'

export function RepositoryDialog({ open, onOpenChange, onRun, busy }: { open: boolean; onOpenChange: (value: boolean) => void; onRun: (data: AnalysisRequest) => Promise<void>; busy: boolean }) {
  const [source, setSource] = useState<AnalysisRequest['source']>('demo')
  const [method, setMethod] = useState<'default' | 'static' | 'hybrid'>('default')
  const [benchmark, setBenchmark] = useState('')
  const [benchmarks, setBenchmarks] = useState<BenchmarkSummary[]>([])
  const [benchmarkLoading, setBenchmarkLoading] = useState(false)
  const [benchmarkAttempt, setBenchmarkAttempt] = useState(0)
  const [error, setError] = useState('')
  const [url, setUrl] = useState('')
  const [branch, setBranch] = useState('main')
  const [scope, setScope] = useState('')
  const [maxFiles, setMaxFiles] = useState(30)
  const [requirements, setRequirements] = useState('')
  const [elapsed, setElapsed] = useState(0)
  useEffect(() => {
    if (!busy) { setElapsed(0); return }
    const started = Date.now()
    const timer = window.setInterval(() => setElapsed(Math.floor((Date.now() - started) / 1000)), 1000)
    return () => window.clearInterval(timer)
  }, [busy])
  useEffect(() => {
    if (!open || source !== 'benchmark') return
    let active = true
    setError(''); setBenchmarkLoading(true)
    api.benchmarks().then(data => { if (active) { setBenchmarks(data); setBenchmark(current => data.some(item => item.id === current) ? current : data[0]?.id || '') } }).catch(() => { if (active) setError('Could not load benchmark scenarios. Check the backend connection.') }).finally(() => { if (active) setBenchmarkLoading(false) })
    return () => { active = false }
  }, [open, source, benchmarkAttempt])
  function selectSource(next: AnalysisRequest['source']) { setSource(next); setError('') }
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return; setError('')
    try { await onRun({ source, repository_url: url, branch, scope, max_files: maxFiles, ...(method !== 'default' ? { analysis_method: method } : {}), ...(source === 'benchmark' ? { benchmark_id: benchmark } : {}), ...(requirements.trim() ? { requirement_paths: requirements.split(/[,\n]/).map(p => p.trim()).filter(Boolean) } : {}) }) }
    catch (e) { setError(e instanceof Error ? e.message : 'Could not start the review. Try again.') }
  }
  return <Dialog open={open} onOpenChange={v => { if (!busy) onOpenChange(v) }} busy={busy} title="Start a repository review" description="Create a bounded, read-only snapshot. Existing reviews and decisions are retained.">
    <form onSubmit={submit} className="form-stack">
      {busy && <p role="status" aria-live="off" className="scope-warning">Review running · elapsed {Math.floor(elapsed / 60)}:{String(elapsed % 60).padStart(2, '0')}. Local model inference can take several minutes. A failed request does not save a review.</p>}
      <fieldset disabled={busy} className="form-fields">
      <div className="source-options">
        <button type="button" className={source === 'demo' ? 'source-option selected' : 'source-option'} onClick={() => selectSource('demo')} aria-pressed={source === 'demo'}><FlaskConical size={20} /><strong>Local demo</strong><span>Curated booking-service fixture</span></button>
        <button type="button" className={source === 'github' ? 'source-option selected' : 'source-option'} onClick={() => selectSource('github')} aria-pressed={source === 'github'}><Github size={20} /><strong>Public GitHub</strong><span>Read a commit-pinned snapshot</span></button>
        <button type="button" className={source === 'benchmark' ? 'source-option selected' : 'source-option'} onClick={() => selectSource('benchmark')} aria-pressed={source === 'benchmark'}><FlaskConical size={20} /><strong>Research benchmark</strong><span>Synthetic inputs, no labels supplied</span></button>
        <button type="button" className={source === 'local' ? 'source-option selected' : 'source-option'} onClick={() => selectSource('local')} aria-pressed={source === 'local'}><LockKeyhole size={20} /><strong>Local repository</strong><span>Server-configured working tree</span></button>
      </div>
      {source === 'github' ? <><label>Repository URL<input type="url" placeholder="https://github.com/owner/repository" value={url} required onChange={e => setUrl(e.target.value)} /></label><label>Branch or commit<input value={branch} required maxLength={200} onChange={e => setBranch(e.target.value)} /></label></> : source === 'benchmark' ? <label>Synthetic scenario<select disabled={benchmarkLoading} aria-label="Synthetic scenario" value={benchmark} onChange={e => setBenchmark(e.target.value)} required><option value="" disabled>{benchmarkLoading ? 'Loading scenarios…' : 'Select a scenario'}</option>{benchmarks.map(item => <option key={item.id} value={item.id}>{item.domain} / {item.id}</option>)}</select></label> : source === 'local' ? <div className="info-box">Reads the repository directory configured on the backend. Scope selects files within that directory. A content hash identifies this working-tree snapshot.</div> : <div className="info-box">Includes human requirements, a generated specification, code, and generated tests. The original demo uses explicitly labeled curated findings.</div>}
      {error && <div role="alert" className="alert alert-error"><span>{error}</span>{source === 'benchmark' && !benchmarks.length && <Button type="button" variant="outline" size="sm" onClick={() => setBenchmarkAttempt(v => v + 1)}>Retry scenarios</Button>}</div>}
      <label>Analysis method<select aria-describedby="analysis-method-help" aria-label="Analysis method" value={method} onChange={e => setMethod(e.target.value as typeof method)}><option value="default">Default</option><option value="static">Static (offline)</option><option value="hybrid">Semantic + static</option></select></label>
      {(method === 'hybrid' || (method === 'default' && (source === 'local' || source === 'github'))) && <LLMReadiness />}
      <p id="analysis-method-help" className="small muted">{method === 'static' ? 'Offline static discovery. No LLM or repository code execution.' : method === 'hybrid' ? 'Requires a configured LLM provider; combines semantic analysis with static discovery.' : source === 'demo' ? 'Original curated demo. No LLM is used.' : source === 'benchmark' ? 'Offline static discovery on synthetic inputs, without ground-truth labels.' : 'Uses semantic and static discovery when an LLM is configured; otherwise saves the snapshot without analysis.'}</p>
      <div className="form-row"><label>File or folder scope <span className="muted">optional</span><input placeholder="e.g. src/ or requirements.md" value={scope} maxLength={300} onChange={e => setScope(e.target.value)} /></label><label className="file-limit">Maximum files<input type="number" min={1} max={100} value={maxFiles} required onChange={e => setMaxFiles(Number(e.target.value))} /></label></div>
      <label>Requirements baseline paths <span className="muted">optional</span><input aria-describedby="requirements-help" placeholder="e.g. workstations/game_py_student_worksheet.pdf" value={requirements} onChange={e => setRequirements(e.target.value)} /></label>
      <p id="requirements-help" className="small muted">Comma-separated repository-relative PDF, Markdown or text paths. Included even outside the file scope, so you can compare one code file with its worksheet. Selecting a baseline does not establish authorship or approve decisions.</p>
      </fieldset>
      <p className="small muted flex-line"><LockKeyhole size={14} /> Read-only access. Repository code is never executed.</p>
      <Button type="submit" disabled={busy || (source === 'benchmark' && (!benchmark || benchmarkLoading))} className="full-width">{busy ? <><LoaderCircle size={16} className="spin" /> Ingesting and analyzing…</> : 'Start review'}</Button>
    </form>
  </Dialog>
}

