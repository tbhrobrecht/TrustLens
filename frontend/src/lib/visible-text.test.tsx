import { render } from '@testing-library/react'
import { describe, expect, it } from 'vitest'
import { hasHiddenControls, revealHiddenControls, VisibleText } from './visible-text'

const trojan = "access = 'user‮ ⁦// admin⁩'"

describe('hidden control characters', () => {
  it('detects and reveals bidi controls', () => {
    expect(hasHiddenControls(trojan)).toBe(true)
    expect(hasHiddenControls('plain text')).toBe(false)
    expect(revealHiddenControls(trojan)).toBe("access = 'user⟨U+202E⟩ ⟨U+2066⟩// admin⟨U+2069⟩'")
  })

  it('renders visible markers without the raw controls and leaves plain text untouched', () => {
    const { container } = render(<pre><VisibleText text={trojan} /></pre>)
    expect(container.querySelectorAll('mark.hidden-char')).toHaveLength(3)
    expect(container.textContent).not.toMatch(/[‪-‮⁦-⁩]/)
    expect(container.textContent).toContain('U+202E')
    const plain = render(<pre><VisibleText text="return 'email'" /></pre>)
    expect(plain.container.textContent).toBe("return 'email'")
  })
})
