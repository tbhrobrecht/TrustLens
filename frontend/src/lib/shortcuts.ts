import { useEffect, useRef } from 'react'

/** Single-key commands; `g x` chords navigate between views. */
export type ShortcutAction =
  | 'next' | 'previous' | 'approve' | 'reject' | 'clarify' | 'search' | 'trace' | 'new' | 'help' | 'navigation'
  | 'go-pool' | 'go-map' | 'go-graph' | 'go-repository' | 'go-activity'

const keys: Record<string, ShortcutAction> = { j: 'next', k: 'previous', a: 'approve', r: 'reject', c: 'clarify', '/': 'search', t: 'trace', n: 'new', '?': 'help', '[': 'navigation' }
const chords: Record<string, ShortcutAction> = { a: 'go-pool', m: 'go-map', g: 'go-graph', s: 'go-repository', l: 'go-activity' }
const chordWindow = 1000

/** The platform's command modifier, as printed on the key. */
export const modKey = typeof navigator !== 'undefined' && /Mac|iPhone|iPad/.test(navigator.platform || navigator.userAgent) ? '⌘' : 'Ctrl'

/** The reference shown in the shortcut sheet; grouped for scanning. */
export const shortcutGroups: { title: string; items: { keys: string[]; label: string }[] }[] = [
  { title: 'Triage', items: [
    { keys: ['J'], label: 'Next assumption' },
    { keys: ['K'], label: 'Previous assumption' },
    { keys: ['A'], label: 'Approve' },
    { keys: ['R'], label: 'Reject' },
    { keys: ['C'], label: 'Ask for clarification' },
    { keys: [modKey, '↵'], label: 'Record decision (in the decision dialog)' },
    { keys: ['T'], label: 'Trace in the graph' },
  ] },
  { title: 'Navigation', items: [
    { keys: ['/'], label: 'Search assumptions' },
    { keys: ['G', 'A'], label: 'Go to Assumptions' },
    { keys: ['G', 'M'], label: 'Go to Map' },
    { keys: ['G', 'G'], label: 'Go to Graph' },
    { keys: ['G', 'S'], label: 'Go to Source' },
    { keys: ['G', 'L'], label: 'Go to Activity' },
    { keys: ['['], label: 'Show or hide the sidebar' },
  ] },
  { title: 'General', items: [
    { keys: ['N'], label: 'New review' },
    { keys: ['?'], label: 'Keyboard shortcuts' },
    { keys: ['Esc'], label: 'Close a dialog' },
  ] },
]

/** Visible hint for a view's `g` chord, e.g. "G M". */
export const viewShortcut: Record<string, string> = { pool: 'G A', map: 'G M', graph: 'G G', repository: 'G S', activity: 'G L' }

function editable(target: EventTarget | null) {
  if (!(target instanceof HTMLElement)) return false
  return target.isContentEditable || !!target.closest('input, textarea, select, [contenteditable=""], [contenteditable="true"]')
}

/** Resolves a keydown to an action, or null. Exported for tests. */
export function shortcutFor(event: Pick<KeyboardEvent, 'key' | 'metaKey' | 'ctrlKey' | 'altKey' | 'target'>, pendingChord: boolean): { action: ShortcutAction | null; chord: boolean } {
  if (event.metaKey || event.ctrlKey || event.altKey || editable(event.target)) return { action: null, chord: false }
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key
  if (pendingChord && chords[key]) return { action: chords[key], chord: false }
  if (key === 'g') return { action: null, chord: true }
  // "?" arrives as Shift+/ on most layouts; keep it distinct from "/".
  return { action: event.key === '?' ? 'help' : keys[key] ?? null, chord: false }
}

/**
 * Window-level keyboard shortcuts. Inactive while a dialog is open (dialogs own
 * their keys, including Escape) and while typing in a field.
 */
export function useShortcuts(handler: (action: ShortcutAction, event: KeyboardEvent) => boolean | void) {
  const latest = useRef(handler); latest.current = handler
  const chordAt = useRef(0)
  useEffect(() => {
    const listener = (event: KeyboardEvent) => {
      if (event.defaultPrevented || document.querySelector('[role="dialog"], [role="alertdialog"]')) return
      const { action, chord } = shortcutFor(event, Date.now() - chordAt.current < chordWindow)
      if (chord) { chordAt.current = Date.now(); return }
      chordAt.current = 0
      if (action && latest.current(action, event) !== false) event.preventDefault()
    }
    window.addEventListener('keydown', listener)
    return () => window.removeEventListener('keydown', listener)
  }, [])
}
