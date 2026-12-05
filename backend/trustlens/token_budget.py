"""Local-only token counting. Never download a tokenizer or send source elsewhere."""
import hashlib
import json
from dataclasses import dataclass
from functools import lru_cache
from pathlib import Path

from .config import ROOT, Settings


class TokenBudgetError(ValueError):
    pass


@dataclass(frozen=True)
class InputBudget:
    tokens: int
    method: str
    tokenizer_sha256: str | None = None


@lru_cache(maxsize=2)
def _load_tokenizer(path: str, mtime: int, size: int):
    try:
        from tokenizers import Tokenizer
        raw = Path(path).read_bytes()
        if len(raw) != size or len(raw) > 25_000_000:
            raise ValueError("Tokenizer changed while loading")
        return Tokenizer.from_str(raw.decode("utf-8")), hashlib.sha256(raw).hexdigest()
    except Exception as exc:
        raise TokenBudgetError("Cannot load the configured local tokenizer. Check LLM_TOKENIZER_PATH and backend dependencies.") from exc


def tokenizer_identity(settings: Settings) -> str | None:
    if not settings.llm_tokenizer_path:
        return None
    if settings.llm_tokenizer_model != settings.llm_model:
        raise TokenBudgetError("Configured tokenizer does not match LLM_MODEL. Update or clear LLM_TOKENIZER_PATH and LLM_TOKENIZER_MODEL when switching models.")
    path = Path(settings.llm_tokenizer_path)
    if not path.is_absolute():
        path = ROOT / path
    try:
        stat = path.stat()
        if not 0 < stat.st_size <= 25_000_000:
            raise OSError("Invalid tokenizer size")
    except OSError as exc:
        raise TokenBudgetError("Configured local tokenizer file is unavailable or exceeds 25 MB.") from exc
    return _load_tokenizer(str(path.resolve()), stat.st_mtime_ns, stat.st_size)[1]


def budget_identity(settings: Settings, include_llm: bool = True) -> dict:
    """Freeze acquisition bounds and local vocabulary without recording its disk path."""
    return {"max_pdf_source_bytes": settings.max_pdf_source_bytes,
            "request_format": settings.llm_request_format,
            "max_findings": settings.llm_max_findings,
            "ingestion_timeout_seconds": settings.ingestion_timeout_seconds,
            "max_pdf_total_bytes": settings.max_pdf_total_bytes,
            "max_pdf_pages": settings.max_pdf_pages,
            "pdf_timeout_seconds": settings.pdf_timeout_seconds,
            "token_count_method": ("local_tokenizer" if settings.llm_tokenizer_path else "utf8_byte_bound") if include_llm else None,
            "tokenizer_model": settings.llm_tokenizer_model if include_llm and settings.llm_tokenizer_path else None,
            "tokenizer_sha256": tokenizer_identity(settings) if include_llm else None}


def input_budget(messages: list[dict], schema: dict, settings: Settings) -> InputBudget:
    texts = [message["content"] for message in messages]
    texts.append(json.dumps(schema, ensure_ascii=False, separators=(",", ":")))
    if not settings.llm_tokenizer_path:
        return InputBudget(sum(len(text.encode("utf-8")) for text in texts) + 512, "utf8_byte_bound")
    digest = tokenizer_identity(settings)
    path = Path(settings.llm_tokenizer_path)
    if not path.is_absolute():
        path = ROOT / path
    stat = path.stat()
    tokenizer, _ = _load_tokenizer(str(path.resolve()), stat.st_mtime_ns, stat.st_size)
    # Explicitly configured vocabulary; add a conservative template allowance and
    # count the schema even for providers that use it only as a decoding grammar.
    tokens = sum(len(tokenizer.encode(text, add_special_tokens=False).ids) for text in texts)
    return InputBudget(tokens + 512, "local_tokenizer", digest)
