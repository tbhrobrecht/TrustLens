import type { Finding, ReviewStatus } from '../api'

const statusText: Record<ReviewStatus, string> = { pending: 'Needs review', approved: 'Approved', rejected: 'Rejected', clarify: 'Clarification needed' }
const severityText: Record<Finding['severity'], string> = { high: 'High', medium: 'Medium', low: 'Low' }

/** Review status: a dot plus text. "Needs review" is the neutral default, not a warning. */
export function Status({ status }: { status: ReviewStatus }) {
  return <span className={`status status-${status}`}><i className="status-dot" aria-hidden="true" />{statusText[status]}</span>
}

/** Potential impact: a small coloured square plus text; colour never carries meaning alone. */
export function Severity({ severity, suffix = '' }: { severity: Finding['severity']; suffix?: string }) {
  return <span className={`sev sev-${severity}`}>{severityText[severity]}{suffix}</span>
}
