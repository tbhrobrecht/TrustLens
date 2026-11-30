import type { GraphEdge, GraphNode, NodeKind } from '../api'

export type GraphSelection = { kind: 'node' | 'edge'; id: string } | null
export const kindLabels: Record<NodeKind, string> = { Requirement: 'Requirement', Assumption: 'Assumption', SpecificationElement: 'Specification', CodeArtifact: 'Code', TestArtifact: 'Test', DocumentationArtifact: 'Documentation', Evidence: 'Evidence', HumanDecision: 'Human decision', VerificationResult: 'Verification' }

/** Clusters for the traceability graph, in the order work flows through a project. */
export const kindGroups: { id: NodeKind; label: string; tone: number }[] = [
  { id: 'Requirement', label: 'Requirements', tone: 0 },
  { id: 'HumanDecision', label: 'Decisions', tone: 1 },
  { id: 'Assumption', label: 'Assumptions', tone: 4 },
  { id: 'VerificationResult', label: 'Verification', tone: 5 },
  { id: 'SpecificationElement', label: 'Specification', tone: 3 },
  { id: 'CodeArtifact', label: 'Code', tone: 2 },
  { id: 'TestArtifact', label: 'Tests', tone: 6 },
  { id: 'DocumentationArtifact', label: 'Documentation', tone: 7 },
  { id: 'Evidence', label: 'Citations', tone: 7 },
]

export const reviewState = (node: GraphNode) => node.review_status === 'pending' ? 'open' : node.review_status ?? ''
export function edgeVariant(edge: GraphEdge): 'solid' | 'dashed' | 'dotted' | 'approved' {
  if (edge.kind === 'AUTHORIZED_BY' && edge.verification === 'human_confirmed') return 'approved'
  if (edge.provenance === 'llm_proposed') return 'dotted'
  return edge.verification === 'hypothesis' ? 'dashed' : 'solid'
}
