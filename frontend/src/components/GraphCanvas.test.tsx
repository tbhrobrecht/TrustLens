import { createRef } from 'react'
import { act, fireEvent, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { GraphEdge, GraphNode } from '../api'
import { layoutGraph } from '../lib/graph-layout'
import { GraphCanvas, type GraphCanvasHandle } from './GraphCanvas'

const nodes: GraphNode[] = [
  { id: 'a', kind: 'Assumption', label: 'Candidate choice', source: null, finding_id: 'f', review_status: 'pending', attributes: {} },
  { id: 'c', kind: 'CodeArtifact', label: 'Generated implementation', source: null, finding_id: null, review_status: null, attributes: {} },
]
const edges: GraphEdge[] = [{ id: 'ac', source: 'a', target: 'c', kind: 'PROPAGATES_TO', provenance: 'deterministic', verification: 'hypothesis', confidence: null, rule: 'fixture', explanation: 'Potential relationship', evidence_ids: [] }]
const layout = layoutGraph(nodes, edges)
let width = 900
function readCamera(element: HTMLElement) { return { x: Number(element.dataset.graphX), y: Number(element.dataset.graphY), scale: Number(element.dataset.graphScale) } }
function setup() {
  const ref = createRef<GraphCanvasHandle>(), onSelect = vi.fn()
  render(<GraphCanvas ref={ref} nodes={nodes} edges={edges} layout={layout} selection={{ kind: 'node', id: 'a' }} resetKey="run" busy={false} onSelect={onSelect} onScale={vi.fn()} />)
  return { ref, onSelect, frame: screen.getByRole('region', { name: /Graph canvas/ }) }
}
beforeEach(() => {
  width = 900
  vi.stubGlobal('ResizeObserver', undefined)
  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) { return this.classList.contains('graph-scroll') ? width : 0 })
  vi.spyOn(Element.prototype, 'clientHeight', 'get').mockImplementation(function (this: Element) { return this.classList.contains('graph-scroll') ? 500 : 0 })
})
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals() })

it('preserves the camera on resize and changes framing only on explicit fit/reset/focus', () => {
  const { ref, frame } = setup(), initial = readCamera(frame)
  width = 500; fireEvent(window, new Event('resize'))
  expect(readCamera(frame)).toEqual(initial)
  act(() => ref.current!.fit())
  expect(readCamera(frame).scale).toBeLessThan(initial.scale)
  act(() => ref.current!.reset())
  expect(readCamera(frame).scale).toBe(1)
  act(() => ref.current!.focusSelection())
  const next = readCamera(frame), point = layout.positions.get('a')!
  expect(next.scale).toBe(1)
  expect(point.x * next.scale + next.x).toBeGreaterThanOrEqual(24)
  expect((point.x + 210) * next.scale + next.x).toBeLessThanOrEqual(width - 24)
})

it('pans with keyboard/wheel and keeps pointer-centered zoom stable', async () => {
  const user = userEvent.setup(), { frame } = setup()
  frame.focus(); const before = readCamera(frame)
  await user.keyboard('{ArrowRight}{ArrowDown}')
  expect(readCamera(frame)).toEqual({ ...before, x: before.x - 80, y: before.y - 80 })
  fireEvent.wheel(frame, { deltaX: 20, deltaY: 30 })
  expect(readCamera(frame)).toEqual({ ...before, x: before.x - 100, y: before.y - 110 })
  const old = readCamera(frame)
  fireEvent.wheel(frame, { ctrlKey: true, deltaY: -100, clientX: 400, clientY: 250 })
  const next = readCamera(frame)
  expect(next.scale).toBeGreaterThan(old.scale)
  expect((400 - next.x) / next.scale).toBeCloseTo((400 - old.x) / old.scale)
  expect((250 - next.y) / next.scale).toBeCloseTo((250 - old.y) / old.scale)
  const browserZoom = new KeyboardEvent('keydown', { key: '+', ctrlKey: true, bubbles: true, cancelable: true })
  frame.dispatchEvent(browserZoom)
  expect(browserZoom.defaultPrevented).toBe(false)
})

it('reveals keyboard-focused nodes without selecting them or moving the page', async () => {
  const user = userEvent.setup(), { ref, frame, onSelect } = setup()
  act(() => ref.current!.reset())
  screen.getByRole('button', { name: 'Inspect Assumption: Candidate choice' }).focus()
  await user.keyboard('{ArrowRight}')
  expect(screen.getByRole('button', { name: 'Inspect Code: Generated implementation' })).toHaveFocus()
  const camera = readCamera(frame), point = layout.positions.get('c')!
  expect((point.x + 210) * camera.scale + camera.x).toBeLessThanOrEqual(width - 24)
  expect(onSelect).not.toHaveBeenCalled()
  await user.keyboard('{Enter}')
  expect(onSelect).toHaveBeenCalledWith({ kind: 'node', id: 'c' })
})

it('drags the background with pointer capture and stops panning on release', () => {
  class TestPointerEvent extends MouseEvent {
    pointerId: number
    constructor(type: string, init: PointerEventInit = {}) { super(type, init); this.pointerId = init.pointerId ?? 1 }
  }
  vi.stubGlobal('PointerEvent', TestPointerEvent)
  const { frame } = setup(), before = readCamera(frame)
  frame.setPointerCapture = vi.fn(); frame.hasPointerCapture = vi.fn(() => true); frame.releasePointerCapture = vi.fn()
  fireEvent.pointerDown(frame, { button: 0, pointerId: 7, clientX: 100, clientY: 100 })
  fireEvent.pointerMove(frame, { pointerId: 7, clientX: 300, clientY: 180 })
  expect(readCamera(frame)).toEqual({ ...before, x: before.x + 200, y: before.y + 80 })
  fireEvent.pointerUp(frame, { pointerId: 7 })
  expect(frame.releasePointerCapture).toHaveBeenCalledWith(7)
  fireEvent.pointerMove(frame, { pointerId: 7, clientX: 600, clientY: 300 })
  expect(readCamera(frame)).toEqual({ ...before, x: before.x + 200, y: before.y + 80 })
})

it('restores independent cameras when switching overview and focused modes without remounting', () => {
  const props = { nodes, edges, layout, selection: null, resetKey: 'run', busy: false, onSelect: vi.fn(), onScale: vi.fn() }
  const ref = createRef<GraphCanvasHandle>(), { rerender } = render(<GraphCanvas {...props} ref={ref} viewKey="focused" />)
  const frame = screen.getByRole('region', { name: /Graph canvas/ })
  fireEvent.keyDown(frame, { key: 'ArrowRight' }); const focused = readCamera(frame)
  rerender(<GraphCanvas {...props} ref={ref} viewKey="overview" overview />)
  act(() => ref.current!.zoom(.2)); fireEvent.keyDown(frame, { key: 'ArrowUp' })
  const overview = readCamera(frame)
  rerender(<GraphCanvas {...props} ref={ref} viewKey="focused" />)
  expect(readCamera(frame)).toEqual(focused)
  rerender(<GraphCanvas {...props} ref={ref} viewKey="overview" overview />)
  expect(readCamera(frame)).toEqual(overview)
  expect(screen.getByRole('region', { name: /Graph canvas/ })).toBe(frame)
})

it('keeps every overview node and link accessible at semantic zoom with only a selected relationship label', async () => {
  const user = userEvent.setup(), onSelect = vi.fn(), ref = createRef<GraphCanvasHandle>()
  const props = { nodes, edges, layout, resetKey: 'run', busy: false, onSelect, onScale: vi.fn(), overview: true }
  const { container, rerender } = render(<GraphCanvas {...props} ref={ref} selection={null} />)
  act(() => ref.current!.zoom(.2))
  expect(container.querySelector('.graph-semantic-compact')).toBeInTheDocument()
  expect(screen.getAllByRole('button', { name: /^Inspect / })).toHaveLength(3)
  expect(container.querySelectorAll('.graph-edge-label')).toHaveLength(0)
  const link = screen.getByRole('button', { name: /Inspect PROPAGATES_TO relationship/ })
  expect(link.tagName).toBe('path')
  expect(link).toHaveAttribute('vector-effect', 'non-scaling-stroke')
  vi.spyOn(link, 'matches').mockReturnValue(true)
  link.focus(); await user.keyboard('{Enter}')
  expect(Number(screen.getByRole('region', { name: /Graph canvas/ }).dataset.graphScale)).toBe(1)
  expect(onSelect).toHaveBeenCalledWith({ kind: 'edge', id: 'ac' })
  rerender(<GraphCanvas {...props} ref={ref} selection={{ kind: 'edge', id: 'ac' }} />)
  expect(screen.getAllByRole('button', { name: /Inspect PROPAGATES_TO relationship/ })).toHaveLength(1)
  expect(link).toHaveFocus()
  expect(link).not.toHaveAttribute('aria-hidden', 'true')
  expect(link).toHaveAttribute('aria-pressed', 'true')
  expect(container.querySelectorAll('.graph-edge-label')).toHaveLength(0)
  act(() => screen.getByRole('region', { name: /Graph canvas/ }).focus())
  expect(container.querySelectorAll('.graph-edge-label')).toHaveLength(1)
})

it('does not overwrite a focused camera while visiting an empty filtered overview', () => {
  const props = { layout, selection: null, resetKey: 'run', busy: false, onSelect: vi.fn(), onScale: vi.fn() }
  const { rerender } = render(<GraphCanvas {...props} nodes={nodes} edges={edges} viewKey="focused" />)
  const frame = screen.getByRole('region', { name: /Graph canvas/ })
  fireEvent.keyDown(frame, { key: 'ArrowRight' }); const focused = readCamera(frame)
  rerender(<GraphCanvas {...props} nodes={[]} edges={[]} overview viewKey="overview" />)
  fireEvent.keyDown(frame, { key: 'ArrowUp' }); const emptyOverview = readCamera(frame)
  rerender(<GraphCanvas {...props} nodes={nodes} edges={edges} viewKey="focused" />)
  expect(readCamera(frame)).toEqual(focused)
  rerender(<GraphCanvas {...props} nodes={[]} edges={[]} overview viewKey="overview" />)
  expect(readCamera(frame)).toEqual(emptyOverview)
})

it('fits a filtered node at readable scale without including the old origin of its type group', () => {
  const manyNodes = Array.from({ length: 80 }, (_, i) => ({ ...nodes[1], id: `code-${i}`, label: `Code ${i}` }))
  const fullLayout = layoutGraph(manyNodes, [], true), target = manyNodes.at(-1)!, position = fullLayout.positions.get(target.id)!
  const { container } = render(<GraphCanvas overview nodes={[target]} edges={[]} layout={fullLayout} selection={null} resetKey="run" busy={false} onSelect={vi.fn()} onScale={vi.fn()} />)
  expect(readCamera(screen.getByRole('region', { name: /Graph canvas/ })).scale).toBe(1)
  expect(container.querySelector('[data-graph-node]')).toHaveStyle({ left: `${position.x}px`, top: `${position.y}px` })
  expect(container.querySelector('.graph-group-label')).not.toBeInTheDocument()
})

it('shows collision-checked relationship labels before selection and previews endpoints without changing camera or selection', () => {
  const routed = layoutGraph(nodes, edges, true), ref = createRef<GraphCanvasHandle>(), onSelect = vi.fn()
  const { container } = render(<GraphCanvas overview ref={ref} nodes={nodes} edges={edges} layout={routed} selection={null} resetKey="run" busy={false} onSelect={onSelect} onScale={vi.fn()} />)
  const frame = screen.getByRole('region', { name: /Graph canvas/ })
  expect(container.querySelector('.graph-edge-label')).toHaveTextContent('propagates to')
  const path = container.querySelector('[data-graph-edge="ac"]')!
  expect(path).toHaveAttribute('data-source', 'a')
  expect(path).toHaveAttribute('data-target', 'c')
  expect(path).toHaveAttribute('data-source-side', 'right')
  expect(path).toHaveAttribute('data-target-side', 'left')
  expect(path).toHaveAttribute('marker-start')
  expect(path).toHaveAttribute('marker-end')
  expect(path.querySelector('title')).toHaveTextContent('Candidate choice -> PROPAGATES TO -> Generated implementation')
  const before = readCamera(frame)
  fireEvent.mouseEnter(path)
  expect(screen.getByRole('status')).toHaveTextContent('Candidate choice')
  expect(screen.getByRole('status')).toHaveTextContent('Generated implementation')
  expect(screen.getByRole('status')).toHaveTextContent('hypothesis')
  expect(onSelect).not.toHaveBeenCalled()
  expect(readCamera(frame)).toEqual(before)
  act(() => ref.current!.zoom(.2))
  expect(container.querySelectorAll('[data-graph-edge]')).toHaveLength(1)
  expect(container.querySelector('.graph-edge-label')).not.toBeInTheDocument()
  const arrow = container.querySelector('marker[orient="auto"]')!
  expect(Number(arrow.getAttribute('markerWidth'))).toBeGreaterThan(8)
  fireEvent.mouseLeave(path)
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

it('keeps authorization, observed events and LLM hypotheses visually and textually distinct', () => {
  const data = [edges[0], { ...edges[0], id: 'human', kind: 'AUTHORIZED_BY' as const, provenance: 'human_confirmed' as const, verification: 'human_confirmed' as const }, { ...edges[0], id: 'proposal', provenance: 'llm_proposed' as const }]
  const { container } = render(<GraphCanvas overview nodes={nodes} edges={data} layout={layoutGraph(nodes, data, true)} selection={null} resetKey="run" busy={false} onSelect={vi.fn()} onScale={vi.fn()} />)
  expect(container.querySelector('[data-graph-edge="human"]')).toHaveClass('authorized')
  expect(container.querySelector('[data-graph-edge="human"]')).not.toHaveClass('uncertain')
  expect(container.querySelector('[data-graph-edge="proposal"]')).toHaveClass('uncertain', 'proposed')
  expect(container.querySelector('[data-graph-edge="proposal"] title')).toHaveTextContent('llm proposed; hypothesis')
})

it('does not label a node with a persisted self relationship as unconnected', () => {
  const data = [nodes[0]], links = [{ ...edges[0], target: 'a' }]
  render(<GraphCanvas overview nodes={data} edges={links} layout={layoutGraph(data, links, true)} selection={null} resetKey="run" busy={false} onSelect={vi.fn()} onScale={vi.fn()} />)
  expect(screen.getByText('Connected records (1)')).toBeInTheDocument()
  expect(screen.queryByText('Unconnected records')).not.toBeInTheDocument()
})
