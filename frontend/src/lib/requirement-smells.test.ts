import { describe, expect, it } from 'vitest'
import type { RequirementSmell } from '../api'
import { distinctSmells, segmentLine, smellsInRange } from './requirement-smells'

const smell = (over: Partial<RequirementSmell>): RequirementSmell => ({ id: 'x', path: 'r.md', line: 1, column: 1, end_column: 2, term: 't', category: 'subjective', label: 'subjective language', explanation: 'e', finding_ids: [], ...over })

describe('requirement smell helpers', () => {
  it('splits a line at smell columns, counting code points like the backend', () => {
    const text = '😀 Keep it simple, etc.'
    const parts = segmentLine(text, [smell({ column: 11, end_column: 17, term: 'simple' }), smell({ column: 19, end_column: 23, term: 'etc.' })])
    expect(parts.map(p => [p.text, Boolean(p.smell)])).toEqual([['😀 Keep it ', false], ['simple', true], [', ', false], ['etc.', true]])
    expect(parts.map(p => p.text).join('')).toBe(text)
  })

  it('ignores overlapping or out-of-range hits instead of duplicating text', () => {
    const parts = segmentLine('fast', [smell({ column: 1, end_column: 5 }), smell({ column: 2, end_column: 3 }), smell({ column: 9, end_column: 12 })])
    expect(parts.map(p => p.text).join('')).toBe('fast')
  })

  it('selects smells in an evidence range and dedupes repeated terms', () => {
    const all = [smell({ id: 'a', line: 2, term: 'Fast', category: 'vague_performance' }), smell({ id: 'b', line: 3, term: 'fast', category: 'vague_performance' }), smell({ id: 'c', line: 5 }), smell({ id: 'd', path: 'other.md', line: 2 })]
    const inRange = smellsInRange(all, 'r.md', 2, 4)
    expect(inRange.map(s => s.id)).toEqual(['a', 'b'])
    expect(distinctSmells(inRange).map(s => s.id)).toEqual(['a'])
  })
})
