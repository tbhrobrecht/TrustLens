import { readFileSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'

// CSSOM constraint checks only. jsdom does not render boxes, zoom or screenshots.
const stylesheet = document.createElement('style')
stylesheet.textContent = readFileSync('src/styles.css', 'utf8').replace(/@import[^;]+;/g, '').replace(/@theme\s*\{[^}]*\}/g, '')
document.head.append(stylesheet)
afterAll(() => stylesheet.remove())

function declarations(selector: string, width: number) {
  const values = new Map<string, string>()
  function visit(rules: CSSRuleList) {
    for (const rule of Array.from(rules)) {
      if (rule.type === 4) {
        const media = rule as CSSMediaRule
        const limits = [...media.conditionText.matchAll(/\((min|max)-width:\s*(\d+)px\)/g)]
        if (limits.length && limits.every(([, bound, value]) => bound === 'max' ? width <= Number(value) : width >= Number(value))) visit(media.cssRules)
      } else if (rule.type === 1) {
        const styleRule = rule as CSSStyleRule
        if (!styleRule.selectorText.split(',').map(s => s.trim()).includes(selector)) continue
        for (let i = 0; i < styleRule.style.length; i++) {
          const property = styleRule.style[i]
          values.set(property, styleRule.style.getPropertyValue(property))
        }
      }
    }
  }
  visit(stylesheet.sheet!.cssRules)
  return (property: string) => values.get(property)
}

describe('responsive stylesheet constraints', () => {
  for (const [viewport, zoom] of [[320, 1], [375, 1], [768, 1], [1024, 1], [1440, 1], [1920, 1], [1440, 2], [1024, 2]]) {
    const width = viewport / zoom
    it(`defines a reflow path at ${viewport}px / ${zoom * 100}% zoom`, () => {
      const layout = declarations('.pool-layout', width)
      expect(layout('display')).toBe(width <= 800 ? 'block' : 'grid')
      expect(declarations('.comparison-columns', width)('grid-template-columns')).toBe(width <= 800 ? '1fr' : 'repeat(2, minmax(0, 1fr))')
      expect(declarations('.detail-panel', width)('min-width')).toBe('0')
      expect(declarations('.workspace-panel', width)('overflow')).not.toBe('hidden')
      expect(declarations('.button', width)('white-space')).toBe('normal')
      expect(declarations('.source-link', width)('overflow-wrap')).toBe('anywhere')
      expect(declarations('.dialog-body', width)('overflow')).toBe('auto')
      expect(declarations('.dialog-header', width)('flex-shrink')).toBe('0')
    })
  }
  it('contains wide code and graph canvases in their own scroll regions', () => {
    expect(declarations('.source-scroll', 375)('overflow')).toBe('auto')
    expect(declarations('.graph-scroll', 375)('overflow')).toBe('hidden')
    expect(declarations('.source-view', 375)('min-width')).toBe('0')
    expect(declarations('.graph-main', 375)('min-width')).toBe('0')
  })
  it('keeps scrollable source/dialog/navigation controls reachable in short viewports', () => {
    expect(declarations('.navigation-rail', 768)('overflow-y')).toBe('auto')
    expect(declarations('.dialog-content', 375)('max-height')).toBe('92dvh')
    expect(declarations('.dialog-body', 375)('min-height')).toBe('0')
    expect(declarations('.review-footer', 375)('position')).toBe('static')
    expect(declarations('.pool-layout.show-detail .detail-panel', 375)('overflow')).toBe('visible')
    expect(declarations('.detail-content', 1024)('overflow')).toBe('auto')
    expect(declarations('.review-footer', 1024)('position')).toBe('static')
  })
  it('allocates the remaining viewport to review without fixed header-height subtraction', () => {
    for (const width of [320, 375, 768, 1024, 1440, 720, 512]) {
      expect(declarations('.is-review-workspace .main-shell', width)('height')).toBe('100dvh')
      expect(declarations('.is-review-workspace .main-shell', width)('min-height')).toBe('24rem')
      expect(declarations('main.review-main', width)('flex')).toBe('1')
      expect(declarations('main.review-main', width)('min-height')).toBe('0')
      expect(declarations('.pool-workspace', width)('flex')).toBe('1')
      expect(declarations('.pool-layout', width)('height')).toBe('auto')
      expect(declarations('.pool-layout', width)('min-height')).toBe('14rem')
      expect(declarations('.finding-list', width)('overflow')).toBe('auto')
      expect(declarations('.detail-content', width)('overflow')).toBe('auto')
      expect(declarations('.review-footer', width)('flex-shrink')).toBe('0')
    }
  })
  it('switches the adjustable split to a single bounded mobile pane', () => {
    expect(declarations('.pane-resizer', 1440)('touch-action')).toBe('none')
    expect(declarations('.pane-resizer', 375)('display')).toBe('none')
    expect(declarations('.pool-layout.show-detail .detail-panel', 375)('display')).toBe('flex')
    expect(declarations('.pool-layout.show-detail .detail-panel', 375)('height')).toBe('100%')
    expect(declarations('.toolbar-primary', 375)('flex-direction')).toBe('column')
    expect(declarations('.toolbar-filters', 1440)('min-width')).toBe('0')
  })
  it('lets the graph use remaining height with one clipped camera viewport and a bounded inspector', () => {
    for (const width of [320, 375, 768, 1024, 1440, 720, 512]) {
      expect(declarations('.graph-page-workspace', width)('flex')).toBe('1')
      expect(declarations('.traceability-view', width)('flex')).toBe('1')
      expect(declarations('.graph-workspace', width)('flex')).toBe('1')
      expect(declarations('.graph-main', width)('min-height')).toBe('0')
      expect(declarations('.graph-scroll', width)('flex')).toBe('1')
      expect(declarations('.graph-scroll', width)('max-height')).toBeUndefined()
      expect(declarations('.graph-inspector-body', width)('overflow')).toBe('auto')
      expect(declarations('.graph-toolbar', width)('flex-shrink')).toBe('0')
    }
    expect(declarations('.graph-inspector[hidden]', 1440)('display')).toBe('none')
    expect(declarations('.graph-panel-resizer', 1440)('touch-action')).toBe('none')
    expect(declarations('.graph-workspace.inspector-open', 375)('grid-template-columns')).toBe('minmax(0, 1fr)')
    expect(declarations('.dialog-body .graph-inspector-body', 375)('overflow')).toBe('visible')
  })
  it('reflows overview controls at mobile and 200% zoom without reserving canvas space for filters', () => {
    for (const width of [320, 375, 768, 720, 512]) {
      expect(declarations('.graph-toolbar', width)('grid-template-columns')).toBe('minmax(0, 1fr) auto')
      expect(declarations('.graph-mode', width)('grid-row')).toBe('1')
      expect(declarations('.graph-assumption', width)('grid-row')).toBe('2')
      expect(declarations('.graph-assumption', width)('grid-column')).toBe('1 / -1')
      expect(declarations('.graph-navigation', width)('grid-row')).toBe('3')
      expect(declarations('.graph-panel-actions', width)('grid-row')).toBe('3')
      expect(declarations('.graph-assumption input', width)('min-width')).toBe('0')
      expect(declarations('.graph-controls-form select', width)('min-width')).toBe('0')
      expect(declarations('.graph-inspector-body pre', width)('white-space')).toBe('pre-wrap')
      expect(declarations('.graph-query-actions .button', width)('overflow-wrap')).toBe('anywhere')
    }
  })
})
