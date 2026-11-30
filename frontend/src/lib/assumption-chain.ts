import type { AssumptionLink, AssumptionMap, AssumptionState, ChainRelation, ChainState, StateChange } from '../api'

export const chainLabel: Record<ChainState, string> = {
  open: 'Needs review',
  blocked: 'Waiting on upstream',
  covered: 'Covered by approval',
  invalidated: 'Invalidated',
  approved: 'Approved',
  rejected: 'Rejected',
  clarify: 'Clarification needed',
}
export const relationLabel: Record<ChainRelation, string> = { follows_from: 'follows from', builds_on: 'builds on' }
export const relationHelp: Record<ChainRelation, string> = {
  follows_from: 'A direct consequence: approving the upstream assumption also authorizes this one.',
  builds_on: 'Adds its own choice: approving the upstream unblocks it, but it still needs review.',
}

export const stateById = (map: AssumptionMap | null) => new Map<string, AssumptionState>((map?.states ?? []).map(s => [s.finding_id, s]))

/** Columns of finding ids, roots first. Depth is the longest upstream path, so arrows always point right. */
export function layers(ids: string[], links: AssumptionLink[]): string[][] {
  const ups = new Map<string, string[]>()
  for (const link of links) ups.set(link.downstream_id, [...(ups.get(link.downstream_id) ?? []), link.upstream_id])
  const depth = new Map<string, number>()
  const visit = (id: string, trail: Set<string>): number => {
    if (depth.has(id)) return depth.get(id)!
    if (trail.has(id)) return 0
    const next = new Set(trail).add(id)
    const value = Math.max(-1, ...(ups.get(id) ?? []).map(up => visit(up, next))) + 1
    depth.set(id, value)
    return value
  }
  const columns: string[][] = []
  for (const id of ids) (columns[visit(id, new Set())] ??= []).push(id)
  return columns.filter(Boolean)
}

/** Groups connected through links; isolated assumptions come last, in one shared group. */
export function chains(ids: string[], links: AssumptionLink[]): { linked: string[][]; standalone: string[] } {
  const parent = new Map(ids.map(id => [id, id]))
  const find = (id: string): string => parent.get(id) === id ? id : find(parent.get(id)!)
  for (const link of links) if (parent.has(link.upstream_id) && parent.has(link.downstream_id)) parent.set(find(link.downstream_id), find(link.upstream_id))
  const groups = new Map<string, string[]>()
  for (const id of ids) groups.set(find(id), [...(groups.get(find(id)) ?? []), id])
  const linked = [...groups.values()].filter(group => group.length > 1)
  return { linked, standalone: [...groups.values()].filter(group => group.length === 1).flat() }
}

/** Downstream finding ids whose derived state changed between two maps. */
export function changes(before: AssumptionMap | null, after: AssumptionMap, skip: string): StateChange[] {
  if (!before) return []
  const old = stateById(before)
  return after.states.filter(s => s.finding_id !== skip && old.get(s.finding_id) && old.get(s.finding_id)!.state !== s.state).map(s => ({ finding_id: s.finding_id, before: old.get(s.finding_id)!.state, after: s.state }))
}
