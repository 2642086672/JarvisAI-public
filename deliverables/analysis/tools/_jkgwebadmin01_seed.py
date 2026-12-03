"""JKG-WEB-ADMIN-01 smoke seed (task helper, temp DB only).

Usage: python _jkgwebadmin01_seed.py <temp-data-dir>
Never touches jme/data/jme.db.
"""
from __future__ import annotations

import json
import sqlite3
import sys
from datetime import datetime, timezone
from pathlib import Path

JME_ROOT = Path(r"D:\JarvisAI\jme")
sys.path.insert(0, str(JME_ROOT))

from app.database.migrations import MIGRATIONS  # noqa: E402
from app.jkg.schema import JKG_SCHEMA_STATEMENTS  # noqa: E402


def now_iso() -> str:
    return datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def main() -> None:
    data_dir = Path(sys.argv[1]).resolve()
    data_dir.mkdir(parents=True, exist_ok=True)
    db_path = data_dir / "jme.db"
    if db_path.exists():
        db_path.unlink()

    conn = sqlite3.connect(str(db_path))
    try:
        conn.execute(
            "CREATE TABLE IF NOT EXISTS schema_migrations ("
            "version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL)"
        )
        for migration in MIGRATIONS:
            for statement in migration.statements:
                try:
                    conn.execute(statement)
                except sqlite3.OperationalError as exc:
                    if "already exists" not in str(exc).lower():
                        raise
            for statement in migration.fts5_statements:
                try:
                    conn.execute(statement)
                except sqlite3.OperationalError:
                    pass
            conn.execute(
                "INSERT OR IGNORE INTO schema_migrations(version, name, applied_at) "
                "VALUES (?, ?, ?)",
                (migration.version, migration.name, now_iso()),
            )

        for statement in JKG_SCHEMA_STATEMENTS:
            conn.execute(statement)

        now = now_iso()
        conn.execute(
            "INSERT OR REPLACE INTO system_settings(key, value, updated_at) "
            "VALUES ('jme.schema_version', '6', ?)",
            (now,),
        )
        conn.execute(
            "INSERT OR REPLACE INTO system_settings(key, value, updated_at) "
            "VALUES ('jkg.enabled', '1', ?)",
            (now,),
        )

        memories = [
            ("m_smoke_1", "PROFILE", "我叫梅凯龙，是一名开发者。"),
            ("m_smoke_2", "SEMANTIC", "JarvisAI 是一个本地优先的个人助手项目。"),
            ("m_smoke_3", "SEMANTIC", "产品发布会在十一月举行。"),
        ]
        for memory_id, memory_type, content in memories:
            conn.execute(
                "INSERT INTO memory_records"
                "(id, memory_type, content, summary, importance, confidence, status, "
                "created_at, updated_at) "
                "VALUES (?, ?, ?, ?, 7.0, 0.9, 'ACTIVE', ?, ?)",
                (memory_id, memory_type, content, content[:40], now, now),
            )

        nodes = [
            ("n_smoke_person", "PERSON", "梅凯龙", "梅凯龙", "梅凯龙", "m_smoke_1"),
            ("n_smoke_project", "PROJECT", "JarvisAI", "JarvisAI", "jarvisai", "m_smoke_2"),
            ("n_smoke_event", "EVENT", "产品发布会", "产品发布会", "产品发布会", "m_smoke_3"),
        ]
        for node_id, entity_type, name, canonical, normalized, source in nodes:
            conn.execute(
                "INSERT INTO jkg_nodes"
                "(node_id, entity_type, name, canonical_name, normalized_key, "
                " source_memory_id, status, generation, metadata_json, created_at, updated_at) "
                "VALUES (?, ?, ?, ?, ?, ?, 'ACTIVE', 1, NULL, ?, ?)",
                (node_id, entity_type, name, canonical, normalized, source, now, now),
            )

        edges = [
            ("e_smoke_1", "WORKS_ON", "n_smoke_person", "n_smoke_project", "m_smoke_1"),
            ("e_smoke_2", "ATTENDS", "n_smoke_person", "n_smoke_event", "m_smoke_3"),
        ]
        for edge_id, predicate, subject, obj, source in edges:
            conn.execute(
                "INSERT INTO jkg_edges"
                "(edge_id, predicate, subject_id, object_id, status, generation, "
                " confidence, metadata_json, recorded_at, updated_at) "
                "VALUES (?, ?, ?, ?, 'ACTIVE', 1, 0.9, NULL, ?, ?)",
                (edge_id, predicate, subject, obj, now, now),
            )
            conn.execute(
                "INSERT INTO jkg_edge_sources"
                "(source_id, edge_id, memory_id, created_at, invalidated_at, "
                " invalidation_reason) VALUES (?, ?, ?, ?, NULL, NULL)",
                (f"s_{edge_id}", edge_id, source, now),
            )

        conn.commit()
        counts = {
            "memories": conn.execute("SELECT COUNT(*) FROM memory_records").fetchone()[0],
            "nodes": conn.execute("SELECT COUNT(*) FROM jkg_nodes").fetchone()[0],
            "edges": conn.execute("SELECT COUNT(*) FROM jkg_edges").fetchone()[0],
            "sources": conn.execute("SELECT COUNT(*) FROM jkg_edge_sources").fetchone()[0],
        }
        print(json.dumps({"db": str(db_path), "counts": counts}, ensure_ascii=False))
    finally:
        conn.close()


if __name__ == "__main__":
    main()