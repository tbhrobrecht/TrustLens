import type { Analysis } from '../api'

// Older saved reviews predate coverage metadata. Derive their coverage without
// rewriting stored source, findings or human decisions.
export function assessmentStatus(analysis: Analysis) {
  if (analysis.assessment) return analysis.assessment.status
  if (analysis.mode === 'unconfigured') return 'not_run'
  return analysis.snapshot.artifacts.some(a => a.kind === 'requirements') ? 'completed' : 'missing_requirements'
}

export function reviewNotice(analysis: Analysis): string {
  const status = assessmentStatus(analysis)
  if (status === 'missing_requirements') return ''
  if (status === 'not_run') return 'Snapshot saved. LLM configuration is needed to analyze this repository.'
  return analysis.findings.length ? 'Review ready. Every finding is a hypothesis awaiting human review.' : 'Comparison completed for the selected baseline. No supported candidates were identified; this is not a clean bill of health.'
}
