import type { Finding, ReviewStatus } from '../api'

export type ReviewFilters = { status: ReviewStatus | 'all'; impact: Finding['severity'] | 'all'; category: Finding['category'] | 'all'; search: string }
export type ReviewSort = 'priority' | 'impact' | 'title' | 'source'
const impactOrder = { high: 0, medium: 1, low: 2 }

export function reviewQueue(findings: Finding[], filters: ReviewFilters, sort: ReviewSort) {
  const terms = filters.search.toLocaleLowerCase().trim().split(/\s+/).filter(Boolean)
  return findings.filter(f => {
    const text = [f.id, f.title, f.category, f.rationale, f.impact, ...f.affected_artifacts, ...f.evidence.map(e => `${e.path} ${e.quote}`), ...f.decisions.map(d => `${d.reviewer} ${d.note}`)].join(' ').toLocaleLowerCase()
    return (filters.status === 'all' || f.status === filters.status)
      && (filters.impact === 'all' || f.severity === filters.impact)
      && (filters.category === 'all' || f.category === filters.category)
      && terms.every(term => text.includes(term))
  }).sort((a, b) => {
    if (sort === 'title') return a.title.localeCompare(b.title)
    if (sort === 'source') return (a.affected_artifacts[0] ?? '').localeCompare(b.affected_artifacts[0] ?? '') || a.title.localeCompare(b.title)
    if (sort === 'priority') {
      const rank = (f: Finding) => f.status === 'pending' ? 0 : f.status === 'clarify' ? 1 : 2
      if (rank(a) !== rank(b)) return rank(a) - rank(b)
    }
    return impactOrder[a.severity] - impactOrder[b.severity] || a.title.localeCompare(b.title)
  })
}
