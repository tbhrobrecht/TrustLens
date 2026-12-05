import unicodedata
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, field_validator, model_validator

ReviewStatus = Literal["pending", "approved", "rejected", "clarify"]


class StrictModel(BaseModel):
    model_config = ConfigDict(extra="forbid")


STORED = {"stored": True}


def plain_text(value: str, allow_newlines: bool = False, info=None) -> str:
    """Reject control and bidi/format characters that could spoof names in the audit log.

    Only new input is checked: records read back from storage (validation context
    ``STORED``) were accepted under earlier rules and must stay readable.
    """
    if info is not None and (info.context or {}).get("stored"):
        return value
    allowed = {"\n", "\t", "\r"} if allow_newlines else set()
    if any(unicodedata.category(ch) in {"Cc", "Cf"} and ch not in allowed for ch in value):
        raise ValueError("Control or invisible formatting characters are not allowed")
    return value


class AnalysisRequest(StrictModel):
    source: Literal["demo", "github", "benchmark", "local"] = "demo"
    benchmark_id: str = Field(default="", max_length=100)
    analysis_method: Literal["default", "static", "hybrid"] = "default"
    repository_url: str = Field(default="", max_length=300)
    branch: str = Field(default="main", min_length=1, max_length=200)
    scope: str = Field(default="", max_length=300)
    max_files: int = Field(default=30, ge=1, le=100)
    requirement_paths: list[str] = Field(default_factory=list, max_length=10)

    @field_validator("requirement_paths")
    @classmethod
    def safe_requirements(cls, paths: list[str]) -> list[str]:
        result = []
        for path in paths:
            path = path.strip()
            if not path or len(path) > 500 or path.startswith("/") or "\\" in path or ":" in path or any(p in {"", ".", ".."} for p in path.split("/")) or not path.lower().endswith((".md", ".txt", ".pdf")):
                raise ValueError("Requirements baselines must be repository-relative .md, .txt or .pdf file paths")
            if path not in result:
                result.append(path)
        return result

    @field_validator("scope")
    @classmethod
    def safe_scope(cls, value: str) -> str:
        value = value.strip().strip("/")
        if "\\" in value or any(p in {"..", "."} for p in value.split("/")):
            raise ValueError("Scope must be a repository-relative file or folder path")
        return value


class PDFPage(StrictModel):
    page: int = Field(ge=1)
    start_line: int = Field(ge=1)
    end_line: int = Field(ge=1)

    @model_validator(mode="after")
    def ordered(self):
        if self.end_line < self.start_line:
            raise ValueError("PDF page line ranges must be ordered")
        return self


class Artifact(StrictModel):
    path: str
    content: str
    kind: Literal["requirements", "specification", "code", "test", "other"]
    size_bytes: int
    media_type: str = "text/plain"
    source_sha256: str | None = None
    source_size_bytes: int | None = None
    extraction_method: str | None = None
    page_count: int | None = None
    pages: list[PDFPage] = Field(default_factory=list)

    @model_validator(mode="after")
    def valid_pdf_mapping(self):
        if self.media_type == "application/pdf":
            previous_page = previous_line = 0
            if not self.pages or not self.page_count or not self.source_sha256 or not self.extraction_method:
                raise ValueError("PDF text requires original-source and page-mapping provenance")
            for page in self.pages:
                if page.page <= previous_page or page.start_line <= previous_line or page.page > self.page_count or page.end_line > len(self.content.splitlines()):
                    raise ValueError("PDF page mappings must match the extracted snapshot lines")
                previous_page, previous_line = page.page, page.end_line
        return self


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
    def nonempty(cls, value: str, info) -> str:
        if not value.strip():
            raise ValueError("A non-empty reviewer and decision note are required")
        return plain_text(value.strip(), allow_newlines=info.field_name == "note", info=info)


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
    estimated_input_tokens: int | None = Field(default=None, ge=0)
    token_count_method: str | None = None
    tokenizer_sha256: str | None = None
    request_format: Literal["full", "compact"] = "full"


class AssumptionAssessment(StrictModel):
    status: Literal["completed", "missing_requirements", "not_run"]
    message: str
    requirement_paths: list[str] = Field(default_factory=list)
    llm_inference_performed: bool = False


class Analysis(StrictModel):
    id: str
    created_at: str
    mode: Literal["deterministic_demo", "llm", "unconfigured", "static", "hybrid"]
    model: str | None
    snapshot: Snapshot
    findings: list[Finding]
    assessment: AssumptionAssessment | None = None
    relationships: list[DiscoveredRelationship] = Field(default_factory=list, max_length=200)
    discovery_version: int = 0
    semantic_promotions: list[PromotionProposal] = Field(default_factory=list, max_length=100)
    llm_run: LLMRun | None = None
    semantic_relationships: list[RelationshipProposal] = Field(default_factory=list, max_length=100)

