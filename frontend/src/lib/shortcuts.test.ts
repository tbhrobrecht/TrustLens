import { describe, expect, it } from 'vitest'
import { shortcutFor } from './shortcuts'
import { relativeTime } from './format'

const key = (k: string, extra: Partial<KeyboardEvent> = {}) => ({ key: k, metaKey: false, ctrlKey: false, altKey: false, target: document.body, ...extra }) as KeyboardEvent

describe('shortcutFor', () => {
  it('maps single keys and g-chords', () => {
    expect(shortcutFor(key('j'), false).action).toBe('next')
    expect(shortcutFor(key('A'), false).action).toBe('approve')
    expect(shortcutFor(key('?'), false).action).toBe('help')
    expect(shortcutFor(key('g'), false)).toEqual({ action: null, chord: true })
    expect(shortcutFor(key('m'), true).action).toBe('go-map')
    expect(shortcutFor(key('a'), true).action).toBe('go-pool')
  })
  it('ignores modified keys and typing in fields', () => {
    expect(shortcutFor(key('a', { metaKey: true }), false).action).toBeNull()
    const input = document.createElement('input')
    expect(shortcutFor(key('j', { target: input }), false).action).toBeNull()
  })
})

describe('relativeTime', () => {
  const now = Date.parse('2026-12-05T12:00:00Z')
  it('reads recent times relative to now and older ones as a date', () => {
    expect(relativeTime('2026-12-05T11:59:50Z', now)).toBe('just now')
    expect(relativeTime('2026-12-05T10:00:00Z', now)).toMatch(/2/)
    expect(relativeTime('2026-11-01T10:00:00Z', now)).toMatch(/Nov/)
    expect(relativeTime('not a date', now)).toBe('not a date')
  })
})
