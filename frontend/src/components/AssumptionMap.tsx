import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { ArrowRight, Network, Workflow, GitBranch, Link2, Unlink } from 'lucide-react'
import { DecisionButtons } from './FindingDetail'
import type { AreaAssignment, AssumptionLink, AssumptionMap as ChainMap, ChainRelation, Decision, Finding, StateChange } from '../api'
import { chains, layers, chainLabel, relationHelp, relationLabel, stateById } from '../lib/assumption-chain'
import { Button } from './ui/button'
import { AssumptionGraph } from './AssumptionGraph'

type Props = {
  findings: Finding[]
  /** When set, only these assumptions are in scope; others are dimmed. */
  scope?: Set<string> | null
  areas?: Map<string, AreaAssignment>
  map: ChainMap | null
  selectedId: string
  reviewer: string
  busy: boolean
  error: string
  onSelect: (id: string) => void
  /** Called with the assumption shown in the side panel, which may differ from `selectedId` when it is out of scope. */
  onReview: (action: Decision['action'], findingId: string) => void
  onOpen: (id: string) => void
  onLink: (data: { upstream_id: string; downstream_id: string; relation?: ChainRelation; action: 'add' | 'remove'; reviewer: string }) => Promise<boolean>
}

const emptyAreas = new Map<string, AreaAssignment>()
const code = (findings: Finding[], id: string) => `ASM-${String(findings.findIndex(f => f.id === id) + 1).padStart(3, '0')}`

export function AssumptionMap({ findings, scope, areas, map, selectedId, reviewer, busy, error, onSelect, onReview, onOpen, onLink }: Props) {
  const links = useMemo(() => map?.links ?? [], [map])
  const states = useMemo(() => stateById(map), [map])
  const [network, setNetwork] = useState(false)
  const [simulation, setSimulation] = useState<{ id: string; action: 'approved' | 'rejected' } | null>(null)
  const groups = useMemo(() => chains(findings.map(f => f.id), links), [findings, links])
  const board = useRef<HTMLDivElement>(null)
  const inScope = (id: string) => !scope || scope.has(id)
  const selected = findings.find(f => f.id === selectedId && inScope(f.id)) ?? findings.find(f => inScope(f.id)) ?? findings[0]
  useLayoutEffect(() => {
    const active = board.current?.querySelector<HTMLElement>('.flow-node[aria-pressed=true]')
    active?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [selected?.id, network])
  useLayoutEffect(() => { setSimulation(null) }, [selected?.id, map])
  if (!findings.length) return <div className="detail-placeholder"><GitBranch size={24} /><h2>No assumptions to map</h2><p>Run an analysis that produces candidate assumptions first.</p></div>
  const action = simulation?.id === selected.id && selected.status !== 'approved' && selected.status !== 'rejected' && map?.impact[selected.id] ? simulation.action : null
  const outcomes = action ? map?.impact[selected.id]?.[action] : null
  const renderNode = (id: string) => {
    const finding = findings.find(f => f.id === id)!
    const current = states.get(id)?.state ?? (finding.status === 'pending' ? 'open' : finding.status)
    const projected = action && id === selected.id ? action : outcomes?.find(change => change.finding_id === id)?.after
    const state = projected ?? current
    return <button key={id} data-node={id} className={`flow-node ${inScope(id) ? '' : 'outside'}`}
      aria-pressed={selected.id === id} onClick={() => { setSimulation(null); onSelect(id) }}>
      <span className="flow-id mono">{code(findings, id)}</span>
      <strong>{finding.title}</strong>
      <span className={`flow-state chain-pill-${state}`}>{projected && '→ '}{chainLabel[state]}</span>
    </button>
  }
  return <div className="chain-workspace">
    <div className="chain-canvas og-host" role="region" aria-label="Assumption dependency map">
      <div className="flow-toolbar">
        <div className="segmented">
          <button aria-pressed={!network} onClick={() => setNetwork(false)}><Workflow size={14} />Flow</button>
          <button aria-pressed={network} onClick={() => { setSimulation(null); setNetwork(true) }}><Network size={14} />Network</button>
        </div>
        {!network && links.length > 0 && <div className="flow-key">
          <span>Follows from</span><span>Builds on</span>
        </div>}
        <span>{links.length} {links.length === 1 ? 'link' : 'links'}</span>
      </div>
      {network ? <AssumptionGraph findings={findings} links={links} states={states} areas={areas ?? emptyAreas} scope={scope} selectedId={selected?.id ?? ''} onSelect={onSelect} /> :
        <div className="flow-board" ref={board}>
          {action && <button className="flow-reset" onClick={() => setSimulation(null)}>Previewing {action === 'approved' ? 'approval' : 'rejection'} · Exit preview ×</button>}
          {groups.linked.map(group => <FlowGroup key={group[0]} ids={group} links={links} selected={selected.id} renderNode={renderNode} />)}
          {groups.standalone.length > 0 && <section className="flow-independent"><h3>Independent</h3>
            <div>{groups.standalone.map(renderNode)}</div>
          </section>}
        </div>}
    </div>
    {selected && <ChainPanel preview={action} onPreview={next => {
      setNetwork(false)
      setSimulation(action === next ? null : { id: selected.id, action: next })
    }} key={selected.id} finding={selected} findings={findings} map={map} reviewer={reviewer} busy={busy} error={error} onSelect={onSelect} onReview={onReview} onOpen={onOpen} onLink={onLink} />}
  </div>
}

function FlowGroup({ ids, links, selected, renderNode }: {
  ids: string[]; links: AssumptionLink[]; selected: string; renderNode: (id: string) => React.ReactNode
}) {
  const marker = useId()
  const host = useRef<HTMLDivElement>(null)
  const edges = useMemo(() => links.filter(l => ids.includes(l.upstream_id) && ids.includes(l.downstream_id)), [ids, links])
  const columns = useMemo(() => layers(ids, edges), [ids, edges])
  const [paths, setPaths] = useState<string[]>([])
  useLayoutEffect(() => {
    const container = host.current!
    const nodes = new Map(Array.from(container.querySelectorAll<HTMLElement>('[data-node]'), node => [node.dataset.node!, node]))
    const draw = () => setPaths(edges.map(edge => {
      const start = nodes.get(edge.upstream_id)!
      const end = nodes.get(edge.downstream_id)!
      const x = start.offsetLeft + start.offsetWidth
      const y = start.offsetTop + start.offsetHeight / 2
      const right = end.offsetLeft
      const target = end.offsetTop + end.offsetHeight / 2
      const mid = (x + right) / 2
      return `M${x},${y} C${mid},${y} ${mid},${target} ${right - 5},${target}`
    }))
    draw()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver(draw)
    observer.observe(container)
    nodes.forEach(node => observer.observe(node))
    return () => observer.disconnect()
  }, [edges])
  return <div className="flow-group" ref={host}>
    <svg aria-hidden="true">
      <defs><marker id={marker} markerWidth="5" markerHeight="6" refX="1" refY="3" orient="auto">
        <path d="M0 0 L5 3 L0 6 Z" fill="context-stroke" />
      </marker></defs>
      {edges.map((link, index) => <path key={link.id} d={paths[index]} fill="none"
        stroke={selected === link.upstream_id || selected === link.downstream_id ? 'var(--accent)' : 'var(--graph-line)'}
        strokeWidth="1.6" strokeDasharray={link.relation === 'builds_on' ? '5 4' : undefined}
        markerEnd={`url(#${marker})`}><title>{relationLabel[link.relation]}</title></path>)}
    </svg>
    {columns.map(column => <div key={column[0]}>{column.map(renderNode)}</div>)}
  </div>
}

type Preview = 'approved' | 'rejected'
function Outcome({ label, changes, findings, active, onClick }: {
  label: string; changes: StateChange[] | undefined; findings: Finding[]; active: boolean; onClick: () => void
}) {
  return <div className="chain-outcome">
    <button aria-pressed={active} onClick={onClick}>If {label} <ArrowRight size={14} /></button>
    {changes?.length ? <ul>{changes.map(c => <li key={c.finding_id}>
      <span className="mono">{code(findings, c.finding_id)}</span>
      <span className={`chain-pill chain-pill-${c.after}`}>{chainLabel[c.after]}</span>
    </li>)}</ul> : <span className="muted small">Nothing downstream changes.</span>}
  </div>
}

function ChainPanel({ preview, onPreview, finding, findings, map, reviewer, busy, error, onSelect, onReview, onOpen, onLink }: Omit<Props, 'selectedId' | 'findings' | 'scope' | 'areas'> & { finding: Finding; findings: Finding[]; preview: Preview | null; onPreview: (action: Preview) => void }) {
  const state = map?.states.find(s => s.finding_id === finding.id)
  const links = map?.links ?? []
  const upstream = links.filter(l => l.downstream_id === finding.id)
  const downstream = links.filter(l => l.upstream_id === finding.id)
  const impact = map?.impact[finding.id]
  const [adding, setAdding] = useState(false)
  const [target, setTarget] = useState('')
  const [relation, setRelation] = useState<ChainRelation>('builds_on')
  const [name, setName] = useState(reviewer)
  const [needName, setNeedName] = useState(false)
  const remove = (upstream_id: string, downstream_id: string) => { if (!name.trim()) { setNeedName(true); return } void onLink({ upstream_id, downstream_id, action: 'remove', reviewer: name }) }
  // Anything that already depends on this assumption, directly or indirectly, would form a cycle.
  const descendants = useMemo(() => {
    const found = new Set<string>(), stack = [finding.id]
    while (stack.length) { const id = stack.pop()!; for (const l of links) if (l.upstream_id === id && !found.has(l.downstream_id)) { found.add(l.downstream_id); stack.push(l.downstream_id) } }
    return found
  }, [links, finding.id])
  const candidates = findings.filter(f => f.id !== finding.id && !descendants.has(f.id) && !upstream.some(l => l.upstream_id === f.id))
  const title = (id: string) => findings.find(f => f.id === id)?.title ?? id
  const decided = finding.status === 'approved' || finding.status === 'rejected'

  return <aside className="chain-panel" aria-label="Selected assumption">
    <div className="chain-panel-body">
      <div className="chain-card-top"><span className="mono">{code(findings, finding.id)}</span>{state && <span className={`chain-pill chain-pill-${state.state}`}>{chainLabel[state.state]}</span>}</div>
      <h2>{finding.title}</h2>
      {state && !(state.state === 'open' && !state.because_of.length) && <p className="chain-reason">{state.reason}{state.because_of.length > 0 && <> {state.because_of.map(id => <button key={id} className="text-button mono" onClick={() => onSelect(id)}>{code(findings, id)}</button>)}</>}</p>}
      {impact && !decided && <section className="chain-impact" aria-label="Downstream impact preview"><h3>Impact preview</h3><p className="small muted">Select an outcome to preview it on the map.</p><Outcome label="approved" active={preview === 'approved'} onClick={() => onPreview('approved')} changes={impact.approved} findings={findings} /><Outcome label="rejected" active={preview === 'rejected'} onClick={() => onPreview('rejected')} changes={impact.rejected} findings={findings} /></section>}
      {(upstream.length > 0 || downstream.length > 0) && <section className="chain-links"><h3>Links</h3><ul>
        {upstream.map(l => <li key={l.id}><span className="muted">{relationLabel[l.relation]}</span> <button className="text-button" onClick={() => onSelect(l.upstream_id)}>{title(l.upstream_id)}</button><Button variant="ghost" size="icon" aria-label={`Remove link to ${title(l.upstream_id)}`} title="Remove link" disabled={busy} onClick={() => remove(l.upstream_id, finding.id)}><Unlink size={14} /></Button></li>)}
        {downstream.map(l => <li key={l.id}><span className="muted">leads to</span> <button className="text-button" onClick={() => onSelect(l.downstream_id)}>{title(l.downstream_id)}</button><Button variant="ghost" size="icon" aria-label={`Remove link to ${title(l.downstream_id)}`} title="Remove link" disabled={busy} onClick={() => remove(finding.id, l.downstream_id)}><Unlink size={14} /></Button></li>)}
      </ul></section>}
      {adding ? <form className="chain-add" onSubmit={async e => { e.preventDefault(); if (await onLink({ upstream_id: target, downstream_id: finding.id, relation, action: 'add', reviewer: name })) { setAdding(false); setTarget('') } }}>
        <label>This assumption depends on<select value={target} onChange={e => setTarget(e.target.value)} required><option value="">Choose an assumption…</option>{candidates.map(f => <option key={f.id} value={f.id}>{code(findings, f.id)} · {f.title}</option>)}</select></label>
        <label>Relationship<select value={relation} onChange={e => setRelation(e.target.value as ChainRelation)}><option value="builds_on">Builds on it</option><option value="follows_from">Follows directly from it</option></select></label>
        <p className="small muted">{relationHelp[relation]}</p>
        <label>Your name<input value={name} onChange={e => setName(e.target.value)} required /></label>
        <div className="chain-add-actions"><Button type="submit" size="sm" disabled={busy || !target || !name.trim()}>Add link</Button><Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>Cancel</Button></div>
      </form> : <Button variant="ghost" size="sm" className="chain-add-toggle" onClick={() => setAdding(true)}><Link2 size={14} />Link to an upstream assumption</Button>}
      {!adding && needName && <label className="chain-name">Your name, then remove again<input value={name} onChange={e => setName(e.target.value)} /></label>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
    <footer className="chain-panel-footer">
      <DecisionButtons size="sm" onReview={action => onReview(action, finding.id)} />
      <Button variant="ghost" size="sm" onClick={() => onOpen(finding.id)}>Open in queue →</Button>
    </footer>
  </aside>
}
