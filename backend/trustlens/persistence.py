"""Immutable analysis payloads and independent, append-only human decisions."""
import json
import sqlite3
from contextlib import contextmanager
from pathlib import Path
from uuid import uuid4

from .models import STORED, Analysis, Decision, DecisionRequest
from .areas import AreaMap, AreaRecord, area_map
from .assumption_chain import AssumptionMap, DependencyRequest, assumption_map, creates_cycle, infer_links, link_id, merge_links
from .graph_builder import BUILDER_VERSION, build_graph
from .graph_models import GraphEdge, GraphNode, KnowledgeGraph
from .graph_validation import validate_graph
from .migrations import migrate
from .history import AnalysisHistory, CarryOverRequest, analysis_history, carry_note
from .persistence_time import utc_now
from .controlled_experiments import VerificationAttachment, VerificationRequest, run_controlled


class RecordLimitError(RuntimeError):
    """An append-only review table reached its per-analysis cap."""


class Store:
    def __init__(self, path: str, max_records_per_analysis: int = 2_000):
        self.path = path
        self.max_records = max_records_per_analysis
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
            migrate(db)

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
        graph = build_graph(analysis)
        with self.connect() as db:
            db.execute("INSERT INTO analyses VALUES (?, ?, ?)", (analysis.id, analysis.created_at, analysis.model_dump_json()))
            self._write_graph(db, graph)
        return analysis

    def get(self, analysis_id: str) -> Analysis | None:
        with self.connect() as db:
            return self._read_analysis(db, analysis_id)

    @staticmethod
    def _read_analysis(db, analysis_id: str) -> Analysis | None:
        row = db.execute("SELECT payload FROM analyses WHERE id = ?", (analysis_id,)).fetchone()
        if row is None:
            return None
        analysis = Analysis.model_validate_json(row["payload"])
        rows = db.execute("SELECT finding_id, payload FROM decisions WHERE analysis_id = ? ORDER BY sequence", (analysis_id,)).fetchall()
        by_id = {f.id: f for f in analysis.findings}
        for row in rows:
            decision = Decision.model_validate_json(row["payload"], context=STORED)
            finding = by_id[row["finding_id"]]
            finding.decisions.append(decision)
            finding.status = decision.action
        return analysis

    def list(self) -> list[dict]:
        with self.connect() as db:
            rows = db.execute("SELECT id, created_at, payload FROM analyses ORDER BY created_at DESC LIMIT 50").fetchall()
        return [{"id": r["id"], "created_at": r["created_at"], "repository": Analysis.model_validate_json(r["payload"]).snapshot.repository} for r in rows]

    def decide(self, analysis_id: str, finding_id: str, request: DecisionRequest) -> Analysis | None:
        decision = Decision(**request.model_dump(), id=str(uuid4()), created_at=utc_now())
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            analysis = self._read_analysis(db, analysis_id)
            if analysis is None or not any(f.id == finding_id for f in analysis.findings):
                return None
            self._check_capacity(db, "decisions", analysis_id, "recorded decisions")
            db.execute("INSERT INTO decisions (id, analysis_id, finding_id, created_at, payload) VALUES (?, ?, ?, ?, ?)", (decision.id, analysis_id, finding_id, decision.created_at, decision.model_dump_json()))
            result = self._read_analysis(db, analysis_id)
            self._write_graph(db, build_graph(result, self._read_verifications(db, analysis_id)))
            return result

    def _check_capacity(self, db, table: str, analysis_id: str, what: str):
        # Table names are fixed literals from this module, never request data.
        count = db.execute(f"SELECT COUNT(*) FROM {table} WHERE analysis_id = ?", (analysis_id,)).fetchone()[0]
        if count >= self.max_records:
            raise RecordLimitError(f"This review already has {count} {what}, the per-review limit. Start a new analysis to continue.")

    @staticmethod
    def _write_graph(db, graph: KnowledgeGraph):
        db.execute("DELETE FROM graph_edges WHERE analysis_id = ?", (graph.analysis_id,))
        db.execute("DELETE FROM graph_nodes WHERE analysis_id = ?", (graph.analysis_id,))
        db.execute("INSERT INTO graph_snapshots VALUES (?, ?, ?, ?) ON CONFLICT(analysis_id) DO UPDATE SET revision=excluded.revision, builder_version=excluded.builder_version, warnings=excluded.warnings", (graph.analysis_id, graph.revision, BUILDER_VERSION, json.dumps(graph.warnings)))
        db.executemany("INSERT INTO graph_nodes VALUES (?, ?, ?, ?)", [(graph.analysis_id, n.id, n.kind, n.model_dump_json()) for n in graph.nodes])
        db.executemany("INSERT INTO graph_edges VALUES (?, ?, ?, ?, ?, ?)", [(graph.analysis_id, e.id, e.kind, e.source, e.target, e.model_dump_json()) for e in graph.edges])
        db.executemany("INSERT INTO graph_edge_evidence VALUES (?, ?, ?)", [(graph.analysis_id, e.id, evidence) for e in graph.edges for evidence in e.evidence_ids])

    def get_graph(self, analysis_id: str) -> KnowledgeGraph | None:
        with self.connect() as db:
            # Serializes lazy legacy backfills with decision writes. Never rebuild
            # from a stale pre-decision snapshot outside the transaction.
            db.execute("BEGIN IMMEDIATE")
            analysis = self._read_analysis(db, analysis_id)
            if analysis is None:
                return None
            observations = self._read_verifications(db, analysis_id)
            row = db.execute("SELECT * FROM graph_snapshots WHERE analysis_id = ?", (analysis_id,)).fetchone()
            if row is None or row["builder_version"] != BUILDER_VERSION:
                graph = build_graph(analysis, observations)
                self._write_graph(db, graph)
                return graph
            nodes = [GraphNode.model_validate_json(r[0]) for r in db.execute("SELECT payload FROM graph_nodes WHERE analysis_id = ? ORDER BY node_id", (analysis_id,))]
            edges = [GraphEdge.model_validate_json(r[0]) for r in db.execute("SELECT payload FROM graph_edges WHERE analysis_id = ? ORDER BY edge_id", (analysis_id,))]
            return validate_graph(KnowledgeGraph(analysis_id=analysis_id, revision=row["revision"], nodes=nodes, edges=edges, warnings=json.loads(row["warnings"])), analysis, observations)

    @staticmethod
    def _read_verifications(db, analysis_id):
        return [VerificationAttachment.model_validate_json(row[0]) for row in db.execute("SELECT payload FROM verification_results WHERE analysis_id=? ORDER BY rowid", (analysis_id,))]

    def verifications(self, analysis_id: str, finding_id: str):
        with self.connect() as db:
            return [r for r in self._read_verifications(db, analysis_id) if r.finding_id == finding_id]

    def run_verification(self, analysis_id: str, finding_id: str, request: VerificationRequest):
        if not request.mapping_note.strip():
            raise ValueError("A non-empty fixture correspondence explanation is required")
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            analysis = self._read_analysis(db, analysis_id)
            if analysis is None or not any(f.id == finding_id for f in analysis.findings):
                return None
            self._check_capacity(db, "verification_results", analysis_id, "verification results")
            record = VerificationAttachment(analysis_id=analysis_id, finding_id=finding_id, revision=analysis.snapshot.revision, mapping_note=request.mapping_note.strip(), result=run_controlled(request.experiment))
            db.execute("INSERT INTO verification_results VALUES (?, ?, ?, ?)", (record.result.id, analysis_id, finding_id, record.model_dump_json()))
            self._write_graph(db, build_graph(analysis, self._read_verifications(db, analysis_id)))
            return record

    @staticmethod
    def _read_links(db, analysis_id):
        return [DependencyRequest.model_validate_json(row[0], context=STORED) for row in db.execute("SELECT payload FROM assumption_links WHERE analysis_id=? ORDER BY sequence", (analysis_id,))]

    def assumption_map(self, analysis_id: str) -> AssumptionMap | None:
        with self.connect() as db:
            analysis = self._read_analysis(db, analysis_id)
            return None if analysis is None else assumption_map(analysis, self._read_links(db, analysis_id))

    def link(self, analysis_id: str, request: DependencyRequest) -> AssumptionMap | None:
        """Raises ValueError for unknown findings or a cycle, LookupError when removing a link that does not exist."""
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            analysis = self._read_analysis(db, analysis_id)
            if analysis is None:
                return None
            ids = {f.id for f in analysis.findings}
            if request.upstream_id not in ids or request.downstream_id not in ids:
                raise ValueError("Both assumptions must belong to this review")
            self._check_capacity(db, "assumption_links", analysis_id, "link edits")
            records = self._read_links(db, analysis_id)
            key = link_id(request.upstream_id, request.downstream_id)
            current = merge_links(infer_links(analysis), records, ids)
            if request.action == "remove" and all(link.id != key for link in current):
                raise LookupError("There is no such link to remove")
            if request.action == "add":
                existing = [link for link in current if link.id != key]
                if request.upstream_id == request.downstream_id:
                    raise ValueError("That link would make an assumption depend on itself")
                if creates_cycle(existing, request.upstream_id, request.downstream_id):
                    title = next(f.title for f in analysis.findings if f.id == request.upstream_id)
                    raise ValueError(f"That link would create a circular dependency: “{title}” already depends on this assumption")
            db.execute("INSERT INTO assumption_links (analysis_id, created_at, payload) VALUES (?, ?, ?)", (analysis_id, utc_now(), request.model_dump_json()))
            return assumption_map(analysis, [*records, request])

    @staticmethod
    def _read_areas(db, analysis_id):
        return [AreaRecord.model_validate_json(row[0], context=STORED) for row in db.execute("SELECT payload FROM area_assignments WHERE analysis_id=? ORDER BY sequence", (analysis_id,))]

    def areas(self, analysis_id: str) -> AreaMap | None:
        with self.connect() as db:
            analysis = self._read_analysis(db, analysis_id)
            return None if analysis is None else area_map(analysis, self._read_areas(db, analysis_id))

    def assign_area(self, analysis_id: str, record: AreaRecord) -> AreaMap | None:
        with self.connect() as db:
            db.execute("BEGIN IMMEDIATE")
            analysis = self._read_analysis(db, analysis_id)
            if analysis is None or not any(f.id == record.finding_id for f in analysis.findings):
                return None
            self._check_capacity(db, "area_assignments", analysis_id, "area moves")
            db.execute("INSERT INTO area_assignments (analysis_id, created_at, payload) VALUES (?, ?, ?)", (analysis_id, utc_now(), record.model_dump_json()))
            return area_map(analysis, self._read_areas(db, analysis_id))

    def history(self, analysis_id: str, limit: int = 20) -> AnalysisHistory | None:
        """Compare with earlier analyses of the same repository (any branch). Read-only."""
        with self.connect() as db:
            row = db.execute("SELECT rowid FROM analyses WHERE id = ?", (analysis_id,)).fetchone()
            if row is None:
                return None
            current = self._read_analysis(db, analysis_id)
            ids = [r[0] for r in db.execute(
                "SELECT id FROM analyses WHERE rowid < ? AND json_extract(payload, '$.snapshot.repository') = ? ORDER BY rowid DESC LIMIT ?",
                (row[0], current.snapshot.repository, limit))]
            return analysis_history(current, [self._read_analysis(db, i) for i in ids])

    def carry_over(self, analysis_id: str, finding_id: str, request: CarryOverRequest) -> Analysis | None:
        """Records an explicit, new decision that references the carried one.

        Raises ValueError when there is nothing safe to carry (new or suspect)."""
        history = self.history(analysis_id)
        entry = None if history is None else next((e for e in history.findings if e.finding_id == finding_id), None)
        if entry is None:
            return None
        if entry.status != "carried" or entry.prior is None:
            raise ValueError("Evidence changed since the prior decision; review this assumption again" if entry.status == "suspect" else "No prior decision to carry over")
        return self.decide(analysis_id, finding_id, DecisionRequest(action=entry.prior.action, reviewer=request.reviewer, note=carry_note(entry.prior, request.note)))
