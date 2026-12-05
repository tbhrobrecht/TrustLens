import { useEffect, useState } from 'react'

export type ThemePreference = 'system' | 'light' | 'dark'

export const themeStorageKey = 'trustlens.theme'
const darkQuery = '(prefers-color-scheme: dark)'

export function readThemePreference(): ThemePreference {
  try {
    const stored = localStorage.getItem(themeStorageKey)
    return stored === 'light' || stored === 'dark' ? stored : 'system'
  } catch { return 'system' }
}

export function resolveTheme(preference: ThemePreference): 'light' | 'dark' {
  if (preference !== 'system') return preference
  return typeof window.matchMedia === 'function' && window.matchMedia(darkQuery).matches ? 'dark' : 'light'
}

/** Every click visibly switches theme: to the opposite of what is shown, preferring "system" when it already gives that theme. */
export function nextThemePreference(preference: ThemePreference): ThemePreference {
  const target = resolveTheme(preference) === 'dark' ? 'light' : 'dark'
  return resolveTheme('system') === target ? 'system' : target
}

/** Keeps `<html data-theme>` in sync with the saved preference and, for "system", the OS setting. */
export function useTheme() {
  const [preference, setPreference] = useState<ThemePreference>(readThemePreference)
  const [resolved, setResolved] = useState(() => resolveTheme(preference))

  useEffect(() => {
    const apply = () => {
      const theme = resolveTheme(preference)
      document.documentElement.dataset.theme = theme
      setResolved(theme)
    }
    apply()
    try {
      if (preference === 'system') localStorage.removeItem(themeStorageKey)
      else localStorage.setItem(themeStorageKey, preference)
    } catch { /* Preference storage is optional. */ }
    if (preference !== 'system' || typeof window.matchMedia !== 'function') return
    const media = window.matchMedia(darkQuery)
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [preference])

  return { preference, resolved, cycle: () => setPreference(nextThemePreference) }
}
