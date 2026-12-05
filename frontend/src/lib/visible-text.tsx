import type { ReactNode } from 'react'
import '../styles/hardening.css'

// Bidirectional overrides/isolates and invisible format characters can make displayed
// code differ from its logical order (Trojan Source). Display-only: stored quotes and
// evidence validation keep the original text.
const HIDDEN = /[؜​-‏‪-‮⁦-⁩﻿]/g

export const codePointLabel = (char: string) => `U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, '0')}`

// Non-global copy for detection: test() on a /g regex moves lastIndex, which
// matchAll() would then inherit and skip the first match.
const HAS_HIDDEN = new RegExp(HIDDEN.source)

export function hasHiddenControls(text: string) {
  return HAS_HIDDEN.test(text)
}

/** Replace hidden controls with a visible marker, e.g. "⟨U+202E⟩". */
export function revealHiddenControls(text: string) {
  return text.replace(HIDDEN, char => `⟨${codePointLabel(char)}⟩`)
}

export function VisibleText({ text }: { text: string }) {
  if (!hasHiddenControls(text)) return <>{text}</>
  const parts: ReactNode[] = []
  let last = 0
  for (const match of text.matchAll(HIDDEN)) {
    const index = match.index ?? 0
    if (index > last) parts.push(text.slice(last, index))
    const label = codePointLabel(match[0])
    parts.push(<mark key={index} className="hidden-char" title={`Hidden control character ${label}; it can reorder or hide displayed text`}>{label}</mark>)
    last = index + match[0].length
  }
  if (last < text.length) parts.push(text.slice(last))
  return <>{parts}</>
}
