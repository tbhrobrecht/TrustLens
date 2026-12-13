import { useMemo, useRef, useState } from 'react'
import { LocateFixed, Maximize2, Minus, Plus } from 'lucide-react'
import type { AreaAssignment, AssumptionLink, AssumptionState, Finding } from '../api'
import { chainLabel, relationHelp, relationLabel } from '../lib/assumption-chain'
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

export const code = (findings: Finding[], id: string) => `ASM-${String(findings.findIndex(f => f.id === id) + 1).padStart(3, '0')}`

export function FindingPreview({ finding, status }: { finding: Finding; status: string }) {
  const count = new Set(finding.evidence.map(e => e.path)).size
  return <>
    <span>{status} · {finding.severity} impact</span>
    <strong>{finding.title}</strong>
    <p>{finding.rationale}</p>
    <span>{count} source {count === 1 ? 'file' : 'files'}</span>
  </>
}

export function AssumptionGraph({ findings, links, states, areas, scope, selectedId, onSelect }: Props) {
  const [legend, setLegend] = useState(() => { const saved = readPreference('trustlens.mapLegend'); return saved ? saved === 'true' : !window.matchMedia?.('(max-width: 800px)').matches })
  const graph = useRef<ClusterGraphHandle>(null)

  const { nodes, edges, groups } = useMemo(() => {
    const members = new Map<string, Finding[]>()
    const nodes: ClusterNode[] = findings.map(f => {
      const group = areas.get(f.id)?.area ?? 'unscoped'
      if (!members.has(group)) members.set(group, [])
      members.get(group)!.push(f)
      const state = states.get(f.id)?.state ?? (f.status === 'pending' ? 'open' : f.status)
      return { id: f.id, label: f.title, group, className: `cg-state-${state}`, size: 10, code: code(findings, f.id),
        ariaLabel: `${code(findings, f.id)} · ${f.title} · ${chainLabel[state]}`,
        preview: <FindingPreview finding={f} status={chainLabel[state]} /> }
    })
    const groups: ClusterGroup[] = Array.from(members, ([id, items], tone) => {
      const label = areas.get(items[0].id)?.label ?? 'Unscoped'
      const reviewed = items.filter(f => ['approved', 'rejected'].includes(f.status)).length
      const files = new Set(items.flatMap(f => f.evidence.map(e => e.path)))
      return { id, label, tone, preview: <>
        <strong>{label}</strong>
        <span>{reviewed} of {items.length} reviewed · {files.size} source {files.size === 1 ? 'file' : 'files'}</span>
        <p>{items.slice(0, 3).map(f => f.title).join(' • ')}</p>
        <span>Select this area to zoom in</span>
      </> }
    })
    const edges: ClusterEdge[] = links.map(l => ({
      id: l.id, source: l.upstream_id, target: l.downstream_id, variant: l.relation === 'follows_from' ? 'solid' : 'dashed',
      ariaLabel: `Inspect dependency: ${findings.find(f => f.id === l.downstream_id)?.title} ${relationLabel[l.relation]} ${findings.find(f => f.id === l.upstream_id)?.title}`,
      preview: <><strong>{code(findings, l.downstream_id)} {relationLabel[l.relation]} {code(findings, l.upstream_id)}</strong>
        <p>{l.explanation || relationHelp[l.relation]}</p><span>Select to inspect the dependent assumption</span></>,
    }))
    return { nodes, edges, groups }
  }, [findings, links, states, areas])

  return <div className="og">
    <ClusterGraph ref={graph} label="Assumption dependency graph" nodes={nodes} edges={edges} groups={groups} arrangement="ring" allLabels
      selectedId={selectedId} dimmed={id => !!scope && !scope.has(id)} onSelect={(kind, id) => {
        const target = kind === 'node' ? id : edges.find(e => e.id === id)?.target
        if (target) onSelect(target)
      }} />
    <div className="og-controls">
      <button className="og-toggle" aria-label="Zoom out" onClick={() => graph.current?.zoom(1 / 1.3)}><Minus size={15} /></button>
      <button className="og-fit" aria-label="Zoom in" onClick={() => graph.current?.zoom(1.3)}><Plus size={15} /></button>
      <button className="og-fit" aria-label="Focus selected assumption" title="Focus selected assumption" onClick={() => graph.current?.focusSelection()}><LocateFixed size={15} /></button>
      <button className="og-fit" aria-label="Fit graph" title="Fit graph (F)" onClick={() => graph.current?.fit()}><Maximize2 size={14} />Fit</button>
    </div>
    <button className="og-legend-toggle" aria-expanded={legend} onClick={() => { setLegend(!legend); writePreference('trustlens.mapLegend', String(!legend)) }}>Legend</button>
    {legend && <div className="og-legend">
      <span><i className="og-dot og-state-open" />Needs review</span>
      <span><i className="og-dot og-state-blocked" />Waiting</span>
      <span><i className="og-dot og-state-covered" />Covered / approved</span>
      <span><i className="og-dot og-state-invalidated" />Invalidated / rejected</span>
      {!!links.length && <div className="flow-key"><span>Follows from</span><span>Builds on</span></div>}
    </div>}
  </div>
}
