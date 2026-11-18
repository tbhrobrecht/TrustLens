"""Shared clock formatting without coupling the analysis engine to SQLite."""
from datetime import datetime, timezone


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()
