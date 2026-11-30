"""Additive graph migration; original analysis and decision tables remain intact."""
import sqlite3

GRAPH_SCHEMA = """
CREATE TABLE graph_snapshots (
    analysis_id TEXT PRIMARY KEY REFERENCES analyses(id),
    revision TEXT NOT NULL, builder_version INTEGER NOT NULL, warnings TEXT NOT NULL
);
CREATE TABLE graph_nodes (
    analysis_id TEXT NOT NULL REFERENCES graph_snapshots(analysis_id),
    node_id TEXT NOT NULL, kind TEXT NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY (analysis_id, node_id)
);
CREATE INDEX graph_nodes_kind ON graph_nodes(analysis_id, kind);
CREATE TABLE graph_edges (
    analysis_id TEXT NOT NULL, edge_id TEXT NOT NULL, kind TEXT NOT NULL,
    source_id TEXT NOT NULL, target_id TEXT NOT NULL, payload TEXT NOT NULL,
    PRIMARY KEY (analysis_id, edge_id),
    FOREIGN KEY (analysis_id, source_id) REFERENCES graph_nodes(analysis_id, node_id),
    FOREIGN KEY (analysis_id, target_id) REFERENCES graph_nodes(analysis_id, node_id)
);
CREATE INDEX graph_edges_source ON graph_edges(analysis_id, source_id);
CREATE INDEX graph_edges_target ON graph_edges(analysis_id, target_id);
CREATE TABLE graph_edge_evidence (
    analysis_id TEXT NOT NULL, edge_id TEXT NOT NULL, evidence_id TEXT NOT NULL,
    PRIMARY KEY (analysis_id, edge_id, evidence_id),
    FOREIGN KEY (analysis_id, edge_id) REFERENCES graph_edges(analysis_id, edge_id) ON DELETE CASCADE,
    FOREIGN KEY (analysis_id, evidence_id) REFERENCES graph_nodes(analysis_id, node_id)
);
"""


def migrate(db: sqlite3.Connection):
    db.execute("CREATE TABLE IF NOT EXISTS schema_migrations (version INTEGER PRIMARY KEY, description TEXT NOT NULL)")
    db.execute("BEGIN IMMEDIATE")
    version = db.execute("SELECT COALESCE(MAX(version), 0) FROM schema_migrations").fetchone()[0]
    if version > 4:
        raise ValueError("Database schema is newer than this application; refusing to modify it")
    if version == 0:
        for statement in GRAPH_SCHEMA.split(";"):
            if statement.strip():
                db.execute(statement)
        db.execute("INSERT INTO schema_migrations VALUES (1, 'Add typed provenance graph tables')")
    if version < 2:
        db.execute("CREATE TABLE verification_results (result_id TEXT PRIMARY KEY, analysis_id TEXT NOT NULL REFERENCES analyses(id), finding_id TEXT NOT NULL, payload TEXT NOT NULL)")
        db.execute("INSERT INTO schema_migrations VALUES (2, 'Add independent controlled verification observations')")
    if version < 3:
        db.execute("CREATE TABLE assumption_links (sequence INTEGER PRIMARY KEY AUTOINCREMENT, analysis_id TEXT NOT NULL REFERENCES analyses(id), created_at TEXT NOT NULL, payload TEXT NOT NULL)")
        db.execute("INSERT INTO schema_migrations VALUES (3, 'Add reviewer-edited assumption dependencies')")
    if version < 4:
        db.execute("CREATE TABLE area_assignments (sequence INTEGER PRIMARY KEY AUTOINCREMENT, analysis_id TEXT NOT NULL REFERENCES analyses(id), created_at TEXT NOT NULL, payload TEXT NOT NULL)")
        db.execute("INSERT INTO schema_migrations VALUES (4, 'Add reviewer area assignments for scoping')")
