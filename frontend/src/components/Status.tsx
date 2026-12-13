import { Circle, CircleCheck, CircleHelp, CircleX } from 'lucide-react'
import type { Finding, ReviewStatus } from '../api'

const statusText: Record<ReviewStatus, string> = { pending: 'Needs review', approved: 'Approved', rejected: 'Rejected', clarify: 'Clarification needed' }
const severityText: Record<Finding['severity'], string> = { high: 'High', medium: 'Medium', low: 'Low' }

const statusIcon = { pending: Circle, approved: CircleCheck, rejected: CircleX, clarify: CircleHelp }

export function Status({ status }: { status: ReviewStatus }) {
  const Icon = statusIcon[status]
  return <span className={`status status-${status}`}><Icon size={13} aria-hidden="true" />{statusText[status]}</span>
}

/** Filled bars show the impact level alongside its label. */
export function Severity({ severity, suffix = '' }: { severity: Finding['severity']; suffix?: string }) {
  return <span className={`sev sev-${severity}`}><span className="impact-bars" aria-hidden="true"><i /><i /><i /></span>{severityText[severity]}{suffix}</span>
}
