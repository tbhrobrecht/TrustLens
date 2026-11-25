import type { Analysis, Artifact, Evidence } from '../api'

export function pdfPageForLine(artifact: Artifact | undefined, line: number) {
  return artifact?.pages?.find(page => page.start_line <= line && line <= page.end_line)?.page
}

export function citationLabel(evidence: Pick<Evidence, 'path' | 'start_line' | 'end_line'>, artifacts: Artifact[] = []) {
  const lines = `L${evidence.start_line}${evidence.end_line !== evidence.start_line ? `–${evidence.end_line}` : ''}`
  const artifact = artifacts.find(a => a.path === evidence.path)
  const start = pdfPageForLine(artifact, evidence.start_line), end = pdfPageForLine(artifact, evidence.end_line)
  return start ? `${lines} · PDF p.${start}${end && end !== start ? `–${end}` : ''}` : lines
}

export function originalPDFUrl(analysis: Analysis, artifact: Artifact, page = 1): string | undefined {
  if (analysis.snapshot.source !== 'github' || artifact.media_type !== 'application/pdf') return
  const parts = analysis.snapshot.repository.split(/\s*\/\s*/)
  if (parts.length !== 2 || !parts.every(p => /^[A-Za-z0-9_.-]+$/.test(p))) return
  return `https://github.com/${parts[0]}/${parts[1]}/blob/${encodeURIComponent(analysis.snapshot.revision)}/${artifact.path.split('/').map(encodeURIComponent).join('/')}#page=${page}`
}
