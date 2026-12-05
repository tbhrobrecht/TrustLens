"""Bounded subprocess boundary for untrusted repository PDFs."""
import json
import os
import subprocess
import sys
from pathlib import Path

from .config import ROOT, Settings

WORKER = Path(__file__).with_name("pdf_worker.py")
# Only what the interpreter needs. Never GITHUB_TOKEN, LLM_API_KEY or other settings.
ENV_ALLOWLIST = ("PATH", "SYSTEMROOT", "WINDIR", "TMPDIR", "TEMP", "TMP")


def worker_environment() -> dict[str, str]:
    env = {key: os.environ[key] for key in ENV_ALLOWLIST if key in os.environ}
    env.update(LANG="C.UTF-8", PYTHONIOENCODING="utf-8")
    return env


def extract_pdf(data: bytes, settings: Settings) -> dict:
    if len(data) > settings.max_pdf_source_bytes:
        raise ValueError("PDF source exceeds the byte limit")
    try:
        # -I: isolated mode ignores PYTHON* variables, user site-packages and the
        # working directory, so nothing from the repository is importable.
        process = subprocess.run([sys.executable, "-I", str(WORKER),
                                  str(settings.max_pdf_source_bytes), str(settings.max_pdf_pages), str(settings.max_file_bytes),
                                  str(int(settings.pdf_timeout_seconds) + 5)],
                                 input=data, capture_output=True, timeout=settings.pdf_timeout_seconds,
                                 cwd=ROOT, env=worker_environment(), creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired as exc:
        raise ValueError("PDF extraction exceeded the time limit") from exc
    try:
        result = json.loads(process.stdout)
    except (ValueError, UnicodeDecodeError) as exc:
        raise ValueError("PDF extraction unavailable or failed; check backend dependencies") from exc
    if process.returncode or "error" in result:
        raise ValueError(result.get("error", "PDF extraction failed"))
    return result
