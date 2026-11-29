"""Shared clock formatting without coupling the analysis engine to SQLite."""
from datetime import UTC, datetime


def utc_now() -> str:
    return datetime.now(UTC).isoformat()
