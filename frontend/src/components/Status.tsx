import { Circle, CircleCheck, CircleHelp, CircleX, SignalHigh, SignalLow, SignalMedium } from 'lucide-react'
import type { Finding, ReviewStatus } from '../api'

const statusText: Record<ReviewStatus, string> = { pending: 'Needs review', approved: 'Approved', rejected: 'Rejected', clarify: 'Clarification needed' }
const severityText: Record<Finding['severity'], string> = { high: 'High', medium: 'Medium', low: 'Low' }

const statusIcon = { pending: Circle, approved: CircleCheck, rejected: CircleX, clarify: CircleHelp }
const impactIcon = { high: SignalHigh, medium: SignalMedium, low: SignalLow }

export function Status({ status }: { status: ReviewStatus }) {
  const Icon = statusIcon[status]
  return <span className={`status status-${status}`}><Icon size={13} aria-hidden="true" />{statusText[status]}</span>
}

export function Severity({ severity, suffix = '' }: { severity: Finding['severity']; suffix?: string }) {
  const Icon = impactIcon[severity]
  return <span className={`sev sev-${severity}`}><Icon size={16} aria-hidden="true" />{severityText[severity]}{suffix}</span>
}
