import { useId, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { FileText, ChevronRight, Network, Workflow, GitBranch, Link2, Unlink } from 'lucide-react'
import { DecisionButtons } from './FindingDetail'
import type { AreaAssignment, AssumptionLink, AssumptionMap as ChainMap, ChainRelation, Decision, Finding, StateChange } from '../api'
import { chains, layers, chainLabel, relationHelp, relationLabel, stateById } from '../lib/assumption-chain'
import { Button } from './ui/button'
import { Dialog } from './ui/dialog'
import { useMapPreview } from './MapPreview'
import { MapFiles, Citations, type SourceProps } from './MapFiles'
import { AssumptionGraph, FindingPreview, code } from './AssumptionGraph'

type Props = SourceProps & {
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
export function AssumptionMap({ onSource, findings, scope, areas, map, selectedId, reviewer, busy, error, onSelect, onReview, onOpen, onLink }: Props) {
  const links = useMemo(() => map?.links ?? [], [map])
  const states = useMemo(() => stateById(map), [map])
  const [view, setView] = useState<'regions' | 'flow' | 'files'>('regions')
  const tip = useMapPreview()
  const [simulation, setSimulation] = useState<{ id: string; action: 'approved' | 'rejected' } | null>(null)
  const groups = useMemo(() => chains(findings.map(f => f.id), links), [findings, links])
  const board = useRef<HTMLDivElement>(null)
  const inScope = (id: string) => !scope || scope.has(id)
  const selected = findings.find(f => f.id === selectedId && inScope(f.id)) ?? findings.find(f => inScope(f.id)) ?? findings[0]
  useLayoutEffect(() => {
    const active = board.current?.querySelector<HTMLElement>('.flow-node[aria-pressed=true]')
    active?.scrollIntoView?.({ block: 'nearest', inline: 'nearest' })
  }, [selected?.id, view])
  useLayoutEffect(() => { setSimulation(null) }, [selected?.id, map])
  if (!findings.length) return <div className="detail-placeholder"><GitBranch size={24} /><h2>No assumptions to map</h2><p>Run an analysis that produces candidate assumptions first.</p></div>
  const action = simulation?.id === selected.id && selected.status !== 'approved' && selected.status !== 'rejected' && map?.impact[selected.id] ? simulation.action : null
  const outcomes = action ? map?.impact[selected.id]?.[action] : null
  const renderNode = (id: string) => {
    const finding = findings.find(f => f.id === id)!
    const current = states.get(id)?.state ?? (finding.status === 'pending' ? 'open' : finding.status)
    const projected = action && id === selected.id ? action : outcomes?.find(change => change.finding_id === id)?.after
    const state = projected ?? current
    return <button {...tip.bind(<FindingPreview finding={finding} status={chainLabel[state]} />)} key={id} data-node={id} className={`flow-node ${inScope(id) ? '' : 'outside'}`}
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
          <button aria-pressed={view === 'regions'} onClick={() => { setSimulation(null); setView('regions') }}><Network size={14} />Regions</button>
          <button aria-pressed={view === 'flow'} onClick={() => setView('flow')}><Workflow size={14} />Flow</button>
          <button aria-pressed={view === 'files'} onClick={() => { setSimulation(null); setView('files') }}><FileText size={14} />Files</button>
        </div>
        {view === 'flow' && links.length > 0 && <div className="flow-key">
          <span>Follows from</span><span>Builds on</span>
        </div>}
        {view !== 'files' && <span>{links.length} {links.length === 1 ? 'link' : 'links'}</span>}
      </div>
      {tip.popup}
      {view === 'files' ? <MapFiles findings={findings} selected={selected} scope={scope} onSelect={onSelect} onSource={onSource} /> :
        view === 'regions' ? <AssumptionGraph findings={findings} links={links} states={states} areas={areas ?? emptyAreas} scope={scope} selectedId={selected?.id ?? ''} onSelect={onSelect} /> :
        <div className="flow-board" ref={board}>
          {action && <button className="flow-reset" onClick={() => setSimulation(null)}>Previewing {action === 'approved' ? 'approval' : 'rejection'} · Exit preview ×</button>}
          {groups.linked.map(group => <FlowGroup key={group[0]} ids={group} links={links} selected={selected.id} renderNode={renderNode} />)}
          {groups.standalone.length > 0 && <section className="flow-independent"><h3>Independent</h3>
            <div>{groups.standalone.map(renderNode)}</div>
          </section>}
        </div>}
    </div>
    {selected && <ChainPanel onSource={onSource} preview={action} onPreview={next => {
      setView('flow')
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
  return <button className="chain-outcome" aria-label={`If ${label}`} aria-pressed={active} onClick={onClick}>
    <span>If {label}</span>
    <span>{changes?.length ? changes.map(c => <span key={c.finding_id} title={findings.find(f => f.id === c.finding_id)?.title}>
      {code(findings, c.finding_id)} · {chainLabel[c.after]}
    </span>) : 'No change'}</span><ChevronRight size={14} />
  </button>
}

function ChainPanel({ onSource, preview, onPreview, finding, findings, map, reviewer, busy, error, onSelect, onReview, onOpen, onLink }: Omit<Props, 'selectedId' | 'findings' | 'scope' | 'areas'> & { finding: Finding; findings: Finding[]; preview: Preview | null; onPreview: (action: Preview) => void }) {
  const state = map?.states.find(s => s.finding_id === finding.id)
  const links = map?.links ?? []
  const upstream = links.filter(l => l.downstream_id === finding.id)
  const downstream = links.filter(l => l.upstream_id === finding.id)
  const impact = map?.impact[finding.id]
  const [details, setDetails] = useState(false)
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
  const status = state?.state ?? (finding.status === 'pending' ? 'open' : finding.status)
  const decided = finding.status === 'approved' || finding.status === 'rejected'

  return <aside className="chain-panel" aria-label="Selected assumption">
    <div className="chain-panel-body">
      <div className="chain-card-top"><span className="mono">{code(findings, finding.id)}</span><span className={`chain-pill chain-pill-${status}`}>{chainLabel[status]}</span></div>
      <h2>{finding.title}</h2>
      <p className="chain-reason">{finding.rationale}</p>
      {state && state.state !== 'open' && <p className="chain-context">{state.reason}
        {state.because_of.map(id => <button key={id} className="text-button mono" onClick={() => onSelect(id)}>{code(findings, id)}</button>)}
      </p>}
      <div className="map-detail-actions">
        <Button size="sm" variant="outline" onClick={() => setDetails(true)}>Review details</Button>
        <Button size="sm" variant="ghost" onClick={() => onOpen(finding.id)}>Open in queue <ChevronRight size={14} /></Button>
      </div>
      <Dialog open={details} onOpenChange={setDetails} title={finding.title} description={`${code(findings, finding.id)} · ${finding.category} · ${finding.severity} impact`}>
        <div className="map-details">
          <h3>If this assumption is wrong</h3><p>{finding.impact}</p>
          {!!finding.alternatives.length && <><h3>Other interpretations</h3><ul>{finding.alternatives.map(a => <li key={a}>{a}</li>)}</ul></>}
          <h3>Source evidence</h3>
          {finding.evidence.length ? <Citations finding={finding} onSource={(...args) => { setDetails(false); onSource(...args) }} /> : <p>No source evidence is available.</p>}
        </div>
      </Dialog>
      {impact && !decided && ((impact.approved?.length ?? 0) + (impact.rejected?.length ?? 0) > 0) && <section className="chain-impact" aria-label="Downstream impact preview">
        <h3>Preview a decision</h3><p className="muted">See which assumptions would change without saving a decision.</p>
        <Outcome label="approved" active={preview === 'approved'} onClick={() => onPreview('approved')} changes={impact.approved} findings={findings} />
        <Outcome label="rejected" active={preview === 'rejected'} onClick={() => onPreview('rejected')} changes={impact.rejected} findings={findings} />
      </section>}
      {[upstream, downstream].map((items, i) => items.length > 0 && <section key={i} className="chain-links">
        <h3>{i ? 'Assumptions that depend on this one' : 'This assumption depends on'}</h3>
        <ul>{items.map(l => {
          const id = i ? l.downstream_id : l.upstream_id
          return <li key={l.id}><div>
            <button className="text-button" onClick={() => onSelect(id)}>{title(id)}</button>
            <details><summary>{l.relation === 'follows_from' ? 'Direct consequence' : 'Requires a separate review'}</summary>
              <p>{relationHelp[l.relation]}</p>{l.explanation && <p>{l.explanation}</p>}
            </details>
          </div><Button variant="ghost" size="icon" aria-label={`Remove link to ${title(id)}`} title="Remove link" disabled={busy} onClick={() => remove(l.upstream_id, l.downstream_id)}><Unlink size={14} /></Button></li>
        })}</ul>
      </section>)}
      {adding ? <form className="chain-add" onSubmit={async e => { e.preventDefault(); if (await onLink({ upstream_id: target, downstream_id: finding.id, relation, action: 'add', reviewer: name })) { setAdding(false); setTarget('') } }}>
        <label>This assumption depends on<select value={target} onChange={e => setTarget(e.target.value)} required><option value="">{candidates.length ? 'Choose an assumption…' : 'No eligible assumptions'}</option>{candidates.map(f => <option key={f.id} value={f.id}>{code(findings, f.id)} · {f.title}</option>)}</select></label>
        <label>Relationship<select value={relation} onChange={e => setRelation(e.target.value as ChainRelation)}><option value="builds_on">Builds on it</option><option value="follows_from">Follows directly from it</option></select></label>
        <p className="small muted">{relationHelp[relation]}</p>
        <label>Your name<input value={name} onChange={e => setName(e.target.value)} required /></label>
        <div className="chain-add-actions"><Button type="submit" size="sm" disabled={busy || !target || !name.trim()}>Add link</Button><Button type="button" variant="ghost" size="sm" onClick={() => setAdding(false)}>Cancel</Button></div>
      </form> : <Button aria-label="Link to an upstream assumption" variant="ghost" size="sm" className="chain-add-toggle" onClick={() => setAdding(true)}><Link2 size={14} />Add dependency</Button>}
      {!adding && needName && <label className="chain-name">Enter your name, then select Remove link again<input value={name} onChange={e => setName(e.target.value)} /></label>}
      {error && <p className="field-error" role="alert">{error}</p>}
    </div>
    <footer className="chain-panel-footer">
      <h3>Your decision</h3>
      <DecisionButtons size="sm" onReview={action => onReview(action, finding.id)} />
    </footer>
  </aside>
}
