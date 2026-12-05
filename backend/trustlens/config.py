from pathlib import Path
from typing import Literal
from urllib.parse import urlsplit

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore", populate_by_name=True)
    database: str = Field(default=str(ROOT / ".local/trustlens.sqlite3"), validation_alias="TRUSTLENS_DATABASE")
    cors_origins: str = Field(default="http://localhost:5173,http://127.0.0.1:5173", validation_alias="TRUSTLENS_CORS_ORIGINS")
    # Host-header allowlist (DNS-rebinding defence). "testserver" is FastAPI's TestClient host.
    allowed_hosts: str = Field(default="127.0.0.1,localhost,::1,testserver", validation_alias="TRUSTLENS_ALLOWED_HOSTS")
    max_request_bytes: int = Field(default=64_000, ge=1_000, le=10_000_000, validation_alias="TRUSTLENS_MAX_REQUEST_BYTES")
    # Append-only review records (decisions, links, area moves, verifications) per analysis.
    max_records_per_analysis: int = Field(default=2_000, ge=1, le=100_000, validation_alias="TRUSTLENS_MAX_RECORDS_PER_ANALYSIS")
    github_token: str = ""
    # No implicit hosted provider. A model must still be explicitly selected.
    llm_base_url: str = "http://localhost:11434/v1"
    llm_api_key: str = "ollama"
    llm_model: str = ""
    llm_temperature: float = Field(default=0, ge=0, le=2)
    llm_max_output_tokens: int = Field(default=6000, ge=256, le=16000)
    llm_timeout_seconds: float = Field(default=300, ge=1, le=1800)
    llm_probe_timeout_seconds: float = Field(default=5, ge=0.1, le=30)
    llm_context_window: int = Field(default=32768, ge=1024, le=2_000_000)
    # Optional provider extensions, e.g. {"reasoning_effort": "none"}; never auto-detected.
    llm_extra_body: dict = Field(default_factory=dict)
    llm_output_scope: Literal["full", "findings"] = "full"
    llm_tokenizer_path: str = ""
    llm_tokenizer_model: str = ""
    llm_request_format: Literal["full", "compact"] = "full"
    llm_max_findings: int = Field(default=20, ge=1, le=20)
    max_pdf_source_bytes: int = Field(default=2_000_000, ge=1000, le=10_000_000)
    max_pdf_total_bytes: int = Field(default=10_000_000, ge=1000, le=50_000_000)
    max_pdf_pages: int = Field(default=32, ge=1, le=100)
    pdf_timeout_seconds: float = Field(default=20, ge=1, le=60)
    ingestion_timeout_seconds: float = Field(default=180, ge=1, le=300, validation_alias="TRUSTLENS_INGESTION_TIMEOUT_SECONDS")
    local_root: str = Field(default="", validation_alias="TRUSTLENS_LOCAL_ROOT")
    max_files: int = Field(default=30, ge=1, le=100, validation_alias="TRUSTLENS_MAX_FILES")
    max_file_bytes: int = Field(default=40_000, ge=100, le=200_000, validation_alias="TRUSTLENS_MAX_FILE_BYTES")
    max_total_bytes: int = Field(default=160_000, ge=100, le=1_000_000, validation_alias="TRUSTLENS_MAX_TOTAL_BYTES")

    @field_validator("llm_base_url")
    @classmethod
    def valid_llm_url(cls, value: str) -> str:
        if not value:
            return value
        url = urlsplit(value)
        # Accessing port validates malformed numeric/range values at startup.
        _ = url.port
        if url.scheme not in {"http", "https"} or not url.hostname or url.username or url.password or url.query or url.fragment:
            raise ValueError("LLM_BASE_URL must be an HTTP(S) URL without credentials, query or fragment")
        return value.rstrip("/")

    @field_validator("llm_extra_body")
    @classmethod
    def safe_extensions(cls, value: dict) -> dict:
        if set(value) & {"model", "messages", "response_format", "stream", "temperature", "max_tokens", "max_completion_tokens"}:
            raise ValueError("LLM_EXTRA_BODY cannot override core analysis parameters")
        return value

    @property
    def llm_configured(self) -> bool:
        return all(value.strip() for value in (self.llm_api_key, self.llm_model, self.llm_base_url))

