import { useEffect, useState } from 'react'
import { api, type LLMStatus } from '../api'
import { Button } from './ui/button'

const state = (value: boolean | null) => value === null ? 'Not checked' : value ? 'Yes' : 'No'

export function LLMReadiness() {
  const [status, setStatus] = useState<LLMStatus | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  useEffect(() => {
    let active = true
    api.llmStatus().then(value => { if (active) setStatus(value) }).catch(() => { if (active) setError('Could not check the LLM server.') })
    return () => { active = false }
  }, [])
  const previous = status?.last_verification
  const verified = status?.inference_verified ?? (previous && previous.model === status?.model ? previous.inference_verified : null)
  async function verify() {
    setBusy(true); setError('')
    try { setStatus(await api.verifyLLM()) }
    catch (e) { setError(e instanceof Error ? e.message : 'Inference check failed.') }
    finally { setBusy(false) }
  }
  return <div className="info-box" aria-live="polite">
    {status ? <>
      <p>{status.model || 'No model selected'} · {status.endpoint_scope === 'loopback' ? 'Local endpoint' : status.endpoint_scope === 'unset' ? 'No endpoint configured' : 'Explicit remote endpoint'}</p>
      {status.output_scope === 'findings' && <p>LLM assumption findings · Static graph links</p>}
      <p>Configured: {state(status.configured)} · Reachable: {state(status.reachable)} · Model available: {state(status.model_available)} · Verified inference: {state(verified)}</p>
      {status.last_verification && <p>Last successful inference: {status.last_verification.verified_at} ({status.last_verification.model}). Current availability is checked separately.</p>}
      {status.error_code && <p>LLM check: {status.error_code.replaceAll('_', ' ')}</p>}
      <Button type="button" variant="outline" size="sm" disabled={busy || !status.configured || status.reachable === false || status.model_available === false} onClick={verify}>{busy ? 'Checking inference…' : 'Verify with synthetic input'}</Button>
      <p className="small muted">Verification sends a bundled synthetic fixture to the configured endpoint. A successful check confirms a valid response and source citations, not the correctness of its findings.</p>
    </> : <p>Checking LLM readiness…</p>}
    {error && <p role="alert">{error}</p>}
  </div>
}
