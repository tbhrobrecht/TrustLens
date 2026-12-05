import { act, renderHook } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { nextThemePreference, readThemePreference, resolveTheme, themeStorageKey, useTheme } from './theme'

function mockSystemDark(dark: boolean) {
  vi.stubGlobal('matchMedia', vi.fn().mockReturnValue({ matches: dark, addEventListener: vi.fn(), removeEventListener: vi.fn() }))
}

afterEach(() => { localStorage.clear(); vi.unstubAllGlobals(); delete document.documentElement.dataset.theme })

describe('theme preference', () => {
  it('always switches to a visibly different theme', () => {
    mockSystemDark(true)
    expect(nextThemePreference('system')).toBe('light')
    expect(nextThemePreference('light')).toBe('system')
    expect(nextThemePreference('dark')).toBe('light')
    mockSystemDark(false)
    expect(nextThemePreference('system')).toBe('dark')
    expect(nextThemePreference('dark')).toBe('system')
    expect(nextThemePreference('light')).toBe('dark')
  })
  it('ignores unknown stored values', () => {
    localStorage.setItem(themeStorageKey, 'sepia')
    expect(readThemePreference()).toBe('system')
  })
  it('resolves system preference from the OS setting', () => {
    mockSystemDark(true)
    expect(resolveTheme('system')).toBe('dark')
    expect(resolveTheme('light')).toBe('light')
  })
  it('applies and persists the chosen theme', () => {
    mockSystemDark(false)
    const { result } = renderHook(() => useTheme())
    expect(document.documentElement.dataset.theme).toBe('light')
    act(() => result.current.cycle())
    expect(result.current.preference).toBe('dark')
    expect(document.documentElement.dataset.theme).toBe('dark')
    expect(localStorage.getItem(themeStorageKey)).toBe('dark')
    act(() => result.current.cycle())
    expect(localStorage.getItem(themeStorageKey)).toBeNull()
  })
})
