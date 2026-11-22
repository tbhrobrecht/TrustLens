import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// Check actual theme values, including the selected queue background.
const css = readFileSync('src/styles.css', 'utf8')
const token = (name: string) => css.match(new RegExp(`--${name}:\\s*(#[a-fA-F0-9]{6})`))![1]
function luminance(hex: string) {
  const channels = hex.slice(1).match(/../g)!.map(c => parseInt(c, 16) / 255).map(c => c <= .04045 ? c / 12.92 : ((c + .055) / 1.055) ** 2.4)
  return channels[0] * .2126 + channels[1] * .7152 + channels[2] * .0722
}
function contrast(a: string, b: string) { const values = [luminance(a), luminance(b)].sort((x, y) => y - x); return (values[0] + .05) / (values[1] + .05) }

describe('WCAG AA theme contrast', () => {
  for (const background of ['surface', 'surface-subtle', 'canvas', 'selected']) {
    for (const foreground of ['text', 'muted', 'primary', 'success', 'danger', 'warning']) {
      it(`${foreground} text on ${background} reaches 4.5:1`, () => expect(contrast(token(foreground), token(background))).toBeGreaterThanOrEqual(4.5))
    }
  }
  for (const [foreground, background] of [['danger', 'danger-bg'], ['success', 'success-bg'], ['warning', 'warning-bg']]) {
    it(`${foreground} status text reaches 4.5:1`, () => expect(contrast(token(foreground), token(background))).toBeGreaterThanOrEqual(4.5))
  }
  it('primary button text reaches 4.5:1', () => expect(contrast('#ffffff', token('primary'))).toBeGreaterThanOrEqual(4.5))
  it('control borders and focus rings reach 3:1', () => {
    for (const background of ['surface', 'surface-subtle', 'selected']) {
      for (const foreground of ['control-border', 'focus']) expect(contrast(token(foreground), token(background))).toBeGreaterThanOrEqual(3)
    }
  })
})
