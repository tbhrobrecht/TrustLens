"""Typed property graph contract; semantic hypotheses are distinct from observations."""
from typing import Literal

from pydantic import Field, JsonValue, model_validator

from .models import ReviewStatus, StrictModel

NodeKind = Literal["Requirement", "Assumption", "SpecificationElement", "CodeArtifact", "TestArtifact", "DocumentationArtifact", "Evidence", "HumanDecision", "VerificationResult"]
EdgeKind = Literal["DERIVED_FROM", "INTRODUCES_ASSUMPTION", "IMPLEMENTS", "TESTS", "SUPPORTS", "CONTRADICTS", "DEPENDS_ON", "PROPAGATES_TO", "REFERENCES", "AUTHORIZED_BY"]
Provenance = Literal["observed", "deterministic", "curated", "llm_proposed", "human_confirmed"]


class SourceRef(StrictModel):
    path: str = Field(min_length=1)
    revision: str = Field(min_length=1)
    start_line: int = Field(ge=1)
    end_line: int = Field(ge=1)

    @model_validator(mode="after")
    def ordered(self):
        if self.end_line < self.start_line:
            raise ValueError("Source range must be ordered")
        return self


class GraphNode(StrictModel):
    id: str
    kind: NodeKind
    label: str
    source: SourceRef | None = None
    finding_id: str | None = None
    review_status: ReviewStatus | None = None
    attributes: dict[str, JsonValue] = Field(default_factory=dict)


class GraphEdge(StrictModel):
    id: str
    kind: EdgeKind
    source: str
    target: str
    provenance: Provenance
    verification: Literal["observed", "hypothesis", "human_confirmed"]
    confidence: float | None = Field(default=None, ge=0, le=1)
    rule: str = Field(min_length=1)
    explanation: str = Field(min_length=1)
    evidence_ids: list[str] = Field(min_length=1)
    value_expectation: bool | None = None


class KnowledgeGraph(StrictModel):
    analysis_id: str
    revision: str
    schema_version: int = 1
    nodes: list[GraphNode]
    edges: list[GraphEdge]
    warnings: list[str] = Field(default_factory=list)


class GraphPath(StrictModel):
    node_ids: list[str]
    edge_ids: list[str]
    depth: int
    uncertain: bool


class TraversalResult(StrictModel):
    start: str
    direction: Literal["upstream", "downstream"]
    paths: list[GraphPath]
    truncated: bool


class Promotion(StrictModel):
    rule: str
    finding_id: str
    explanation: str
    path: GraphPath
    evidence_ids: list[str]


class PropagationReport(StrictModel):
    finding_id: str
    assumption_node_id: str
    authorization: ReviewStatus
    paths: list[GraphPath]
    affected_artifacts: list[str]
    max_depth: int
    truncated: bool
    promotions: list[Promotion]
    impact_kind: Literal["graph_derived_potential"] = "graph_derived_potential"
    clarification_question: str

