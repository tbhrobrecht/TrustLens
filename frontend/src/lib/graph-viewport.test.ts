import { expect, it } from 'vitest'
import { fitGraph, revealGraphRect, zoomAt } from './graph-viewport'

it('keeps the world point under the zoom anchor stationary', () => {
  const camera = { x: -120, y: 50, scale: .6 }, anchor = { x: 340, y: 210 }
  const next = zoomAt(camera, 1.4, anchor)
  expect((anchor.x - next.x) / next.scale).toBeCloseTo((anchor.x - camera.x) / camera.scale)
  expect((anchor.y - next.y) / next.scale).toBeCloseTo((anchor.y - camera.y) / camera.scale)
  expect(zoomAt(camera, 100, anchor).scale).toBe(2)
  expect(zoomAt(camera, 0, anchor).scale).toBe(.001)
})

it('fits offset graph bounds inside the viewport with edge clearance', () => {
  const rect = { x: 450, y: 90, width: 2400, height: 1600 }, size = { width: 940, height: 600 }
  const camera = fitGraph(rect, size)
  expect(rect.x * camera.scale + camera.x).toBeGreaterThanOrEqual(24)
  expect(rect.y * camera.scale + camera.y).toBeGreaterThanOrEqual(24)
  expect((rect.x + rect.width) * camera.scale + camera.x).toBeLessThanOrEqual(size.width - 24)
  expect((rect.y + rect.height) * camera.scale + camera.y).toBeLessThanOrEqual(size.height - 24)
})

it('leaves visible items alone and reveals off-screen keyboard targets', () => {
  const size = { width: 900, height: 500 }, camera = { x: 0, y: 0, scale: 1 }
  expect(revealGraphRect(camera, { x: 100, y: 100, width: 210, height: 130 }, size)).toBe(camera)
  const rect = { x: 1600, y: 1400, width: 210, height: 130 }, next = revealGraphRect(camera, rect, size)
  expect(rect.x + next.x).toBeGreaterThanOrEqual(24)
  expect(rect.x + next.x + rect.width).toBeLessThanOrEqual(size.width - 24)
  expect(rect.y + next.y + rect.height).toBeLessThanOrEqual(size.height - 24)
  expect(next.scale).toBe(1)
})

it('shrinks an oversized focus target to remain visible in narrow viewports', () => {
  const rect = { x: 800, y: 50, width: 210, height: 130 }, size = { width: 240, height: 320 }
  const next = revealGraphRect({ x: 0, y: 0, scale: 2 }, rect, size)
  expect(rect.width * next.scale).toBeLessThanOrEqual(size.width - 48)
  expect(rect.x * next.scale + next.x).toBeGreaterThanOrEqual(24)
})
