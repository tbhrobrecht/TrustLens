"""Immutable analysis payloads and independent, append-only human decisions."""
import sqlite3
from contextlib import contextmanager
from datetime import datetime, timezone
from pathlib import Path
from uuid import uuid4

from .models import Analysis, Decision, DecisionRequest


def utc_now() -> str:
    return datetime.now(timezone.utc).isoformat()


class Store:
    def __init__(self, path: str):
        self.path = path
        Path(path).parent.mkdir(parents=True, exist_ok=True)
        with self.connect() as db:
            db.executescript("""
                CREATE TABLE IF NOT EXISTS analyses (
                    id TEXT PRIMARY KEY, created_at TEXT NOT NULL, payload TEXT NOT NULL
                );
                CREATE TABLE IF NOT EXISTS decisions (
                    sequence INTEGER PRIMARY KEY AUTOINCREMENT,
                    id TEXT NOT NULL UNIQUE, analysis_id TEXT NOT NULL REFERENCES analyses(id),
                    finding_id TEXT NOT NULL, created_at TEXT NOT NULL, payload TEXT NOT NULL
                );
                CREATE INDEX IF NOT EXISTS decisions_finding ON decisions(analysis_id, finding_id, sequence);
            """)

    @contextmanager
    def connect(self):
        db = sqlite3.connect(self.path, timeout=10)
        db.row_factory = sqlite3.Row
        db.execute("PRAGMA foreign_keys = ON")
        try:
            yield db
            db.commit()
        except Exception:
            db.rollback()
            raise
        finally:
            db.close()

    def save(self, analysis: Analysis) -> Analysis:
        with self.connect() as db:
            db.execute("INSERT INTO analyses VALUES (?, ?, ?)", (analysis.id, analysis.created_at, analysis.model_dump_json()))
        return analysis

    def get(self, analysis_id: str) -> Analysis | None:
        with self.connect() as db:
            row = db.execute("SELECT payload FROM analyses WHERE id = ?", (analysis_id,)).fetchone()
            if row is None:
                return None
            analysis = Analysis.model_validate_json(row["payload"])
            rows = db.execute("SELECT finding_id, payload FROM decisions WHERE analysis_id = ? ORDER BY sequence", (analysis_id,)).fetchall()
        by_id = {f.id: f for f in analysis.findings}
        for row in rows:
            decision = Decision.model_validate_json(row["payload"])
            finding = by_id[row["finding_id"]]
            finding.decisions.append(decision)
            finding.status = decision.action
        return analysis

    def list(self) -> list[dict]:
        with self.connect() as db:
            rows = db.execute("SELECT id, created_at, payload FROM analyses ORDER BY created_at DESC LIMIT 50").fetchall()
        return [{"id": r["id"], "created_at": r["created_at"], "repository": Analysis.model_validate_json(r["payload"]).snapshot.repository} for r in rows]

    def decide(self, analysis_id: str, finding_id: str, request: DecisionRequest) -> Analysis | None:
        analysis = self.get(analysis_id)
        if analysis is None or not any(f.id == finding_id for f in analysis.findings):
            return None
        decision = Decision(**request.model_dump(), id=str(uuid4()), created_at=utc_now())
        with self.connect() as db:
            db.execute("INSERT INTO decisions (id, analysis_id, finding_id, created_at, payload) VALUES (?, ?, ?, ?, ?)", (decision.id, analysis_id, finding_id, decision.created_at, decision.model_dump_json()))
        return self.get(analysis_id)

