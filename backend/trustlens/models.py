from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator

ReviewStatus = Literal["pending", "approved", "rejected", "clarify"]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


class AnalysisRequest(StrictModel):
    source: Literal["demo", "github", "benchmark", "local"] = "demo"
    benchmark_id: str = Field(default="", max_length=100)
    analysis_method: Literal["default", "static", "hybrid"] = "default"
    repository_url: str = Field(default="", max_length=300)
    branch: str = Field(default="main", min_length=1, max_length=200)
    scope: str = Field(default="", max_length=300)
    max_files: int = Field(default=30, ge=1, le=100)

    @field_validator("scope")
    @classmethod
    def safe_scope(cls, value: str) -> str:
        value = value.strip().strip("/")
        if "\\" in value or any(p in {"..", "."} for p in value.split("/")):
            raise ValueError("Scope must be a repository-relative file or folder path")
        return value


class Artifact(StrictModel):
    path: str
    content: str
    kind: Literal["requirements", "specification", "code", "test", "other"]
    size_bytes: int


class Snapshot(StrictModel):
    repository: str
    branch: str
    revision: str
    source: Literal["demo", "github", "benchmark", "local"]
    scope: str
    artifacts: list[Artifact]
    warnings: list[str]


class Evidence(StrictModel):
    path: str = Field(min_length=1, max_length=500)
    start_line: int = Field(ge=1)
    end_line: int = Field(ge=1)
    quote: str = Field(min_length=1, max_length=8000)
    role: Literal["human_requirement", "generated_decision", "supporting_context"]


class Candidate(StrictModel):
    title: str = Field(min_length=1, max_length=160)
    category: Literal["policy", "behavior", "data", "security", "reliability"]
    severity: Literal["high", "medium", "low"]
    rationale: str = Field(min_length=1, max_length=4000)
    alternatives: list[str] = Field(min_length=1, max_length=6)
    affected_artifacts: list[str] = Field(min_length=1, max_length=30)
    impact: str = Field(min_length=1, max_length=2000)
    confidence: float = Field(ge=0, le=1)
    evidence: list[Evidence] = Field(min_length=2, max_length=12)


class SourceAnchor(StrictModel):
    path: str = Field(min_length=1, max_length=500)
    start_line: int = Field(ge=1)
    end_line: int = Field(ge=1)
    quote: str = Field(min_length=1, max_length=8000)


class RelationshipProposal(StrictModel):
    kind: Literal["IMPLEMENTS", "TESTS", "PROPAGATES_TO"]
    source: SourceAnchor
    target: SourceAnchor
    explanation: str = Field(min_length=1, max_length=2000)
    confidence: float = Field(ge=0, le=1)


class DiscoveredRelationship(RelationshipProposal):
    origin: Literal["deterministic", "llm_inferred"]
    rule: str = Field(min_length=1)


class PromotionProposal(StrictModel):
    specification: SourceAnchor
    test: SourceAnchor
    explanation: str = Field(min_length=1, max_length=2000)


class AnalysisOutput(StrictModel):
    findings: list[Candidate] = Field(max_length=20)
    relationships: list[RelationshipProposal] = Field(default_factory=list, max_length=100)
    promotions: list[PromotionProposal] = Field(default_factory=list, max_length=100)


class DecisionRequest(StrictModel):
    action: Literal["approved", "rejected", "clarify"]
    reviewer: str = Field(min_length=1, max_length=100)
    note: str = Field(min_length=1, max_length=2000)

    @field_validator("reviewer", "note")
    @classmethod
    def nonempty(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("A non-empty reviewer and decision note are required")
        return value.strip()


class Decision(DecisionRequest):
    id: str
    created_at: str


class Finding(Candidate):
    id: str
    status: ReviewStatus = "pending"
    decisions: list[Decision] = Field(default_factory=list)


class LLMRun(StrictModel):
    request_sha256: str
    response_sha256: str | None = None
    provider_sha256: str | None = None
    response_model: str | None = None
    finish_reason: str | None = None
    elapsed_seconds: float = Field(ge=0)
    prompt_tokens: int | None = Field(default=None, ge=0)
    completion_tokens: int | None = Field(default=None, ge=0)
    total_tokens: int | None = Field(default=None, ge=0)


class Analysis(StrictModel):
    id: str
    created_at: str
    mode: Literal["deterministic_demo", "llm", "unconfigured", "static", "hybrid"]
    model: str | None
    snapshot: Snapshot
    findings: list[Finding]
    relationships: list[DiscoveredRelationship] = Field(default_factory=list, max_length=200)
    discovery_version: int = 0
    semantic_promotions: list[PromotionProposal] = Field(default_factory=list, max_length=100)
    llm_run: LLMRun | None = None
    semantic_relationships: list[RelationshipProposal] = Field(default_factory=list, max_length=100)

