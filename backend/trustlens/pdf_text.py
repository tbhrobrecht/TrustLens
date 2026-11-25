"""Bounded subprocess boundary for untrusted repository PDFs."""
import json
import subprocess
import sys

from .config import ROOT, Settings


def extract_pdf(data: bytes, settings: Settings) -> dict:
    if len(data) > settings.max_pdf_source_bytes:
        raise ValueError("PDF source exceeds the byte limit")
    try:
        process = subprocess.run([sys.executable, "-m", "trustlens.pdf_worker",
                                  str(settings.max_pdf_source_bytes), str(settings.max_pdf_pages), str(settings.max_file_bytes)],
                                 input=data, capture_output=True, timeout=settings.pdf_timeout_seconds,
                                 cwd=ROOT, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
    except subprocess.TimeoutExpired as exc:
        raise ValueError("PDF extraction exceeded the time limit") from exc
    try:
        result = json.loads(process.stdout)
    except (ValueError, UnicodeDecodeError) as exc:
        raise ValueError("PDF extraction unavailable or failed; check backend dependencies") from exc
    if process.returncode or "error" in result:
        raise ValueError(result.get("error", "PDF extraction failed"))
    return result
