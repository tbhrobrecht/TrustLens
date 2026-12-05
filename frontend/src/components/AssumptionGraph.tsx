import { useMemo, useRef, useState } from 'react'
import { Maximize2 } from 'lucide-react'
import type { AreaAssignment, AssumptionLink, AssumptionState, Finding } from '../api'
import { chainLabel, relationLabel } from '../lib/assumption-chain'
import { readPreference, writePreference } from '../lib/storage'
import { ClusterGraph, type ClusterEdge, type ClusterGraphHandle, type ClusterGroup, type ClusterNode } from './ClusterGraph'

type Props = {
  findings: Finding[]
  links: AssumptionLink[]
  states: Map<string, AssumptionState>
  areas: Map<string, AreaAssignment>
  scope?: Set<string> | null
  selectedId: string
  onSelect: (id: string) => void
}

const code = (findings: Finding[], id: string) => `ASM-${String(findings.findIndex(f => f.id === id) + 1).padStart(3, '0')}`

/** Assumptions clustered by area; arrows are dependencies between them. */
export function AssumptionGraph({ findings, links, states, areas, scope, selectedId, onSelect }: Props) {
  const [showSources, setShowSources] = useState(false)
  // Open on the first visit (and never on small screens); afterwards the reviewer's choice sticks.
  const [legend, setLegend] = useState(() => { const saved = readPreference('trustlens.mapLegend'); return saved ? saved === 'true' : !window.matchMedia?.('(max-width: 800px)').matches })
  const graph = useRef<ClusterGraphHandle>(null)

  const { nodes, edges, groups } = useMemo(() => {
    const groupList: ClusterGroup[] = []
    const groupFor = (f: Finding) => {
      const a = areas.get(f.id)
      const id = a?.area ?? 'unscoped', label = a?.label ?? 'Unscoped'
      if (!groupList.some(g => g.id === id)) groupList.push({ id, label, tone: groupList.length })
      return id
    }
    const nodes: ClusterNode[] = findings.map(f => {
      // Without dependency states, fall back to the recorded decision rather than showing everything as open.
      const state = states.get(f.id)?.state ?? (f.status === 'pending' ? 'open' : f.status)
      return { id: f.id, label: f.title, group: groupFor(f), className: `cg-state-${state}`, size: 7, code: code(findings, f.id), ariaLabel: `${code(findings, f.id)} · ${f.title} · ${chainLabel[state]}`, title: `${code(findings, f.id)} · ${f.title}\n${chainLabel[state]}` }
    })
    const edges: ClusterEdge[] = links.map(l => ({ id: l.id, source: l.upstream_id, target: l.downstream_id, variant: l.relation === 'follows_from' ? 'solid' : 'dashed', selectable: false, title: relationLabel[l.relation] }))
    if (showSources) {
      groupList.push({ id: 'files', label: 'Source files', tone: 7 })
      const seen = new Set<string>()
      for (const f of findings) for (const path of new Set(f.evidence.map(e => e.path))) {
        const id = `src:${path}`
        if (!seen.has(id)) { seen.add(id); nodes.push({ id, label: path.split('/').pop() ?? path, title: path, group: 'files', className: 'cg-file', size: 4, selectable: false }) }
        edges.push({ id: `${f.id}>${id}`, source: f.id, target: id, variant: 'faint', arrow: false, selectable: false })
      }
    }
    return { nodes, edges, groups: groupList }
  }, [findings, links, states, areas, showSources])

  const dimmed = (id: string) => !!scope && !id.startsWith('src:') && !scope.has(id)

  return <div className="og">
    <ClusterGraph ref={graph} label="Assumption dependency graph" nodes={nodes} edges={edges} groups={groups} arrangement="ring" allLabels
      selectedId={selectedId} dimmed={dimmed} onSelect={(kind, id) => { if (kind === 'node' && !id.startsWith('src:')) onSelect(id) }}
      viewKey={`map:${showSources}`} empty="No assumptions to map." />
    <div className="og-controls">
      <button type="button" className="og-toggle" aria-pressed={showSources} aria-label="Show source files" title="Show the files each assumption cites" onClick={() => setShowSources(v => !v)}>Files</button>
      <button type="button" className="og-fit" aria-label="Fit graph" title="Fit graph (F)" onClick={() => graph.current?.fit()}><Maximize2 size={14} /><span>Fit</span></button>
    </div>
    {!links.length && findings.length > 1 && <p className="og-hint">No dependencies yet. Select an assumption and choose “Add dependency”.</p>}
    <button type="button" className="og-legend-toggle" aria-expanded={legend} onClick={() => { setLegend(!legend); writePreference('trustlens.mapLegend', String(!legend)) }}>Legend</button>
    {legend && <div className="og-legend" aria-hidden="true">
      <span><i className="og-dot og-state-open" />Needs review</span>
      <span><i className="og-dot og-state-blocked" />Waiting</span>
      <span><i className="og-dot og-state-covered" />Covered / approved</span>
      <span><i className="og-dot og-state-invalidated" />Invalidated / rejected</span>
      <span><svg width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" className="og-key" /></svg>follows from</span>
      <span><svg width="22" height="6"><line x1="0" y1="3" x2="22" y2="3" className="og-key dashed" /></svg>builds on</span>
    </div>}
  </div>
}
