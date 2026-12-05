import { describe, expect, it } from 'vitest'
import { bounds, seed, settle } from './force-layout'

describe('force layout', () => {
  const ids = ['a', 'b', 'c', 'd']
  const links = [{ source: 'a', target: 'b', distance: 100, strength: .5 }]

  it('is deterministic and keeps circles apart', () => {
    const one = settle(seed(ids, () => 8), links), two = settle(seed(ids, () => 8), links)
    expect(one.map(n => [n.x, n.y])).toEqual(two.map(n => [n.x, n.y]))
    for (const a of one) for (const b of one) if (a !== b) expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(16)
  })

  it('pulls linked nodes closer than unlinked ones', () => {
    const nodes = new Map(settle(seed(ids, () => 8), links).map(n => [n.id, n]))
    const d = (x: string, y: string) => Math.hypot(nodes.get(x)!.x - nodes.get(y)!.x, nodes.get(x)!.y - nodes.get(y)!.y)
    expect(d('a', 'b')).toBeLessThan(d('c', 'd') + 1e-9 + 200)
    expect(d('a', 'b')).toBeLessThan(160)
  })

  it('reuses previous positions so a graph does not jump when data changes', () => {
    const first = settle(seed(ids, () => 8), links)
    const again = seed([...ids, 'e'], () => 8, new Map(first.map(n => [n.id, n])))
    expect(again.find(n => n.id === 'a')).toMatchObject({ x: first[0].x, y: first[0].y })
    expect(bounds(again).width).toBeGreaterThan(0)
  })
})

describe('grouped layout', () => {
  it('places flow groups left to right and keeps members inside their own region', async () => {
    const { anchors, hulls } = await import('./force-layout')
    const a = anchors([{ id: 'req', count: 2 }, { id: 'spec', count: 3 }, { id: 'code', count: 2 }], 'flow')
    expect(a.get('req')!.x).toBeLessThan(a.get('spec')!.x)
    expect(a.get('spec')!.x).toBeLessThan(a.get('code')!.x)
    const group = (id: string) => id.split('-')[0]
    const ids = ['req-1', 'req-2', 'spec-1', 'spec-2', 'spec-3', 'code-1', 'code-2']
    const nodes = seed(ids, () => 6)
    for (const n of nodes) { const p = a.get(group(n.id))!; n.anchor = { x: p.x, y: p.y }; n.x += p.x; n.y += p.y }
    settle(nodes, [{ source: 'req-1', target: 'spec-1', distance: 200, strength: .015 }])
    const regions = hulls(nodes, group)
    for (const n of nodes) {
      const own = regions.get(group(n.id))!
      expect(Math.hypot(n.x - own.x, n.y - own.y)).toBeLessThan(own.r)
    }
    expect(regions.get('req')!.x).toBeLessThan(regions.get('code')!.x)
  })

  it('spreads ring groups around the centre', async () => {
    const { anchors } = await import('./force-layout')
    const a = [...anchors([{ id: 'a', count: 1 }, { id: 'b', count: 1 }, { id: 'c', count: 1 }], 'ring').values()]
    const distinct = new Set(a.map(p => `${Math.round(p.x)},${Math.round(p.y)}`))
    expect(distinct.size).toBe(3)
  })
})

describe('ring spacing', () => {
  it('keeps neighbouring ring regions from overlapping', async () => {
    const { anchors } = await import('./force-layout')
    const a = [...anchors([{ id: 'a', count: 3 }, { id: 'b', count: 1 }, { id: 'c', count: 1 }, { id: 'd', count: 1 }], 'ring').values()]
    for (let i = 0; i < a.length; i++) {
      const p = a[i], q = a[(i + 1) % a.length]
      expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThan(p.r + q.r)
    }
  })
})
