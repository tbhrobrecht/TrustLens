import type { RequirementSmell } from '../api'

export const SMELL_SOURCE = 'Heuristic lexicon after ISO/IEC/IEEE 29148 and Femmer et al. 2017'

export function smellsInRange(smells: RequirementSmell[], path: string, start: number, end = start) {
  return smells.filter(s => s.path === path && s.line >= start && s.line <= end)
}

/** One entry per distinct term and smell, in reading order. */
export function distinctSmells(smells: RequirementSmell[]) {
  const seen = new Set<string>()
  return [...smells].sort((a, b) => a.line - b.line || a.column - b.column).filter(s => {
    const key = `${s.term.toLowerCase()}|${s.category}`
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

export interface LineSegment { text: string; smell?: RequirementSmell }

/** Splits a source line at smell boundaries. Backend columns count code points, so index by code point, not UTF-16 unit. */
export function segmentLine(text: string, smells: RequirementSmell[]): LineSegment[] {
  if (!smells.length) return [{ text }]
  const chars = Array.from(text)
  const segments: LineSegment[] = []
  let cursor = 0
  for (const smell of [...smells].sort((a, b) => a.column - b.column)) {
    const start = smell.column - 1, end = Math.min(smell.end_column - 1, chars.length)
    if (start < cursor || start >= end) continue
    if (start > cursor) segments.push({ text: chars.slice(cursor, start).join('') })
    segments.push({ text: chars.slice(start, end).join(''), smell })
    cursor = end
  }
  if (cursor < chars.length) segments.push({ text: chars.slice(cursor).join('') })
  return segments
}
