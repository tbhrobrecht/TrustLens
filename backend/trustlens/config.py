from pathlib import Path

from pydantic import Field
from pydantic_settings import BaseSettings, SettingsConfigDict

ROOT = Path(__file__).resolve().parents[2]


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=ROOT / ".env", extra="ignore")
    database: str = Field(default=str(ROOT / ".local/trustlens.sqlite3"), validation_alias="TRUSTLENS_DATABASE")
    cors_origins: str = Field(default="http://localhost:5173,http://127.0.0.1:5173", validation_alias="TRUSTLENS_CORS_ORIGINS")
    github_token: str = ""
    llm_base_url: str = "https://api.openai.com/v1"
    llm_api_key: str = ""
    llm_model: str = ""
    llm_temperature: float = Field(default=0, ge=0, le=2)
    llm_max_output_tokens: int = Field(default=6000, ge=256, le=16000)
    max_files: int = Field(default=30, ge=1, le=100, validation_alias="TRUSTLENS_MAX_FILES")
    max_file_bytes: int = Field(default=40_000, ge=100, le=200_000, validation_alias="TRUSTLENS_MAX_FILE_BYTES")
    max_total_bytes: int = Field(default=160_000, ge=100, le=1_000_000, validation_alias="TRUSTLENS_MAX_TOTAL_BYTES")

    @property
    def llm_configured(self) -> bool:
        return bool(self.llm_api_key and self.llm_model and self.llm_base_url)

