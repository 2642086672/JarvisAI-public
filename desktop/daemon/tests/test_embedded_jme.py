"""V2-UNIFIED module A / Lane 1A: embedded JME store + legacy import.

The tests below are written against the *behaviour* the phone depends on, not
against internal helpers:

* the four status fields the ``IMemoryProvider`` contract names;
* idempotency of the sync queue (replay changes nothing);
* the source database is never written to, and is opened read-only even when a
  caller passes a path that does not exist yet;
* schema v6 compatibility: a synthetic JME-v6-shaped database imports cleanly.
"""
from __future__ import annotations

import json
import sqlite3
from pathlib import Path
from typing import Any, Dict

import pytest
from fastapi.testclient import TestClient

from app.config import ConfigStore
from app.container import DesktopApp
from app.main import create_app
from app.services.embedded_jme import (
    EmbeddedJme,
    content_hash,
    segment_text,
)


# --------------------------------------------------------------------- fixtures
@pytest.fixture()
def jme_store(home: Path) -> EmbeddedJme:
    return EmbeddedJme(home / "jme" / "embedded.db")


@pytest.fixture()
def jme_client(store: ConfigStore, jme_store: EmbeddedJme):
    desktop = DesktopApp(store, jme_store=jme_store)
    app = create_app(store, desktop=desktop)
    with TestClient(app) as client:
        yield client


@pytest.fixture()
def auth_headers(store: ConfigStore) -> Dict[str, str]:
    return {"Authorization": f"Bearer {store.config.api_token}"}


# ---------------------------------------------------------------- schema v6 src
JME_V6_DDL = """
CREATE TABLE schema_migrations (version INTEGER PRIMARY KEY, name TEXT, applied_at TEXT);
CREATE TABLE memory_sources (
    id TEXT PRIMARY KEY, source_type TEXT NOT NULL, source_name TEXT NOT NULL,
    uri TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE memory_records (
    id TEXT PRIMARY KEY,
    memory_type TEXT NOT NULL,
    content TEXT NOT NULL,
    summary TEXT,
    importance REAL NOT NULL DEFAULT 5.0,
    confidence REAL NOT NULL DEFAULT 0.5,
    status TEXT NOT NULL DEFAULT 'ACTIVE',
    source_id TEXT,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL,
    accessed_at TEXT,
    expires_at TEXT,
    metadata_json TEXT,
    search_text TEXT,
    vector_status TEXT NOT NULL DEFAULT 'PENDING',
    vector_updated_at TEXT,
    forgotten_at TEXT,
    forget_reason TEXT,
    merged_into TEXT,
    source_candidate_id TEXT
);
CREATE TABLE memory_audit_logs (
    id TEXT PRIMARY KEY, memory_id TEXT NOT NULL, action TEXT NOT NULL,
    actor TEXT, detail_json TEXT, created_at TEXT NOT NULL
);
"""


def build_jme_v6_db(path: Path, rows: int = 3) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    con = sqlite3.connect(str(path))
    try:
        con.executescript(JME_V6_DDL)
        con.executemany(
            "INSERT INTO schema_migrations (version, name, applied_at) VALUES (?,?,?)",
            [(version, f"m{version}", "2026-01-01T00:00:00Z") for version in range(1, 7)],
        )
        con.execute(
            "INSERT INTO memory_sources (id, source_type, source_name, created_at, updated_at)"
            " VALUES ('src-1','chat','Chat','2026-01-01T00:00:00Z','2026-01-01T00:00:00Z')"
        )
        payload = []
        for index in range(rows):
            payload.append(
                (
                    f"legacy-{index}",
                    "SEMANTIC",
                    f"用户在旧电脑上记住的第 {index} 条记忆 about project {index}",
                    f"摘要 {index}",
                    5.0 + index,
                    0.5,
                    "ACTIVE",
                    "src-1",
                    "2026-01-0%dT10:00:00Z" % (index + 1),
                    "2026-01-0%dT10:00:00Z" % (index + 1),
                    None,
                    json.dumps({"arm": "mac"}) if index == 0 else None,
                    "PENDING",
                )
            )
        con.executemany(
            "INSERT INTO memory_records (id, memory_type, content, summary, importance,"
            " confidence, status, source_id, created_at, updated_at, expires_at,"
            " metadata_json, vector_status) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
            payload,
        )
        con.commit()
    finally:
        con.close()
    return path


# ------------------------------------------------------------------- pure units
def test_segment_text_builds_cjk_bigrams_and_ascii_words() -> None:
    text = segment_text("记忆系统 memory System", None)
    assert "记忆" in text
    assert "忆系" in text
    assert "memory" in text
    assert text == segment_text("记忆系统 memory System", None)


def test_content_hash_is_stable_and_body_only() -> None:
    assert content_hash("abc") == content_hash("abc")
    assert content_hash("abc") != content_hash("abc ")
    assert len(content_hash("abc")) == 64


# ----------------------------------------------------------------------- status
def test_status_matches_imemoryprovider_contract(jme_store: EmbeddedJme) -> None:
    status = jme_store.status()
    for key in ("mode", "connected", "memory_count", "active_count", "fts", "db_path"):
        assert key in status
    assert status["mode"] == "local_desktop"
    assert status["connected"] is True
    assert status["memory_count"] == 0


def test_http_status_uses_camel_case_contract_fields(jme_client: TestClient, auth_headers) -> None:
    body = jme_client.get("/api/v1/jme/status", headers=auth_headers).json()
    assert body["memoryCount"] == 0
    assert body["pendingSyncCount"] == 0
    assert body["connected"] is True


# ------------------------------------------------------------------------- crud
def test_create_read_update_delete_roundtrip(jme_store: EmbeddedJme) -> None:
    created = jme_store.create(
        {"content": "用户偏好深色主题", "memory_type": "PROFILE", "importance": 8}
    )
    memory_id = created["id"]
    assert created["memory_type"] == "PROFILE"
    assert created["status"] == "ACTIVE"

    fetched = jme_store.get(memory_id)
    assert fetched["content"] == "用户偏好深色主题"

    updated = jme_store.update(memory_id, {"content": "用户偏好浅色主题", "importance": 3})
    assert updated["content"] == "用户偏好浅色主题"
    assert updated["importance"] == 3
    assert updated["sync_seq"] > created["sync_seq"]

    removed = jme_store.delete(memory_id, reason="test")
    assert removed["hard"] is False
    assert jme_store.get(memory_id)["status"] == "FORGOTTEN"


def test_create_rejects_unknown_fields_and_bad_types(jme_store: EmbeddedJme) -> None:
    with pytest.raises(Exception):
        jme_store.create({"content": "ok", "backdoor": 1})
    with pytest.raises(Exception):
        jme_store.create({"content": "ok", "memory_type": "NOT_A_TYPE"})
    with pytest.raises(Exception):
        jme_store.create({"content": "   "})


def test_duplicate_id_is_a_conflict(jme_store: EmbeddedJme) -> None:
    jme_store.create({"id": "fixed", "content": "first"})
    with pytest.raises(Exception) as caught:
        jme_store.create({"id": "fixed", "content": "second"})
    assert getattr(caught.value, "status", None) == 409


def test_hard_delete_removes_the_row(jme_store: EmbeddedJme) -> None:
    created = jme_store.create({"content": "临时记忆"})
    jme_store.delete(created["id"], hard=True)
    with pytest.raises(Exception):
        jme_store.get(created["id"])


# ----------------------------------------------------------------------- search
def test_search_finds_chinese_substring(jme_store: EmbeddedJme) -> None:
    jme_store.create({"content": "我最喜欢的城市是杭州西湖", "memory_type": "SEMANTIC"})
    jme_store.create({"content": "明天下午三点开会", "memory_type": "EPISODIC"})
    result = jme_store.search("杭州")
    assert result["meta"]["total"] == 1
    assert "杭州" in result["data"][0]["content"]


def test_search_degrades_to_like_without_lying(jme_store: EmbeddedJme) -> None:
    jme_store.create({"content": "alpha beta gamma"})
    result = jme_store.search("beta")
    assert result["meta"]["total"] == 1
    # The flag must reflect reality, never be hardcoded true.
    assert result["degraded_to_fts"] is (jme_store.fts_mode == "unavailable")


def test_search_quotes_fts_metacharacters(jme_store: EmbeddedJme) -> None:
    jme_store.create({"content": "notes about C++ and NEAR/2 syntax"})
    for hostile in ('"', "AND OR NOT", "a*", "NEAR("):
        result = jme_store.search(hostile)
        assert isinstance(result["data"], list)


def test_empty_query_falls_back_to_listing(jme_store: EmbeddedJme) -> None:
    jme_store.create({"content": "one"})
    jme_store.create({"content": "two"})
    assert jme_store.search("   ")["meta"]["total"] == 2


# ------------------------------------------------------------------------ sync
def test_sync_batch_is_idempotent(jme_store: EmbeddedJme) -> None:
    batch = [
        {
            "id": "phone-1",
            "content": "手机上记下的想法",
            "memory_type": "EPISODIC",
            "updated_at": "2026-12-01T10:00:00Z",
        }
    ]
    first = jme_store.apply_sync_batch(batch)
    assert first["inserted"] == 1
    second = jme_store.apply_sync_batch(batch)
    assert second["inserted"] == 0
    assert second["unchanged"] == 1
    assert jme_store.list_items()["meta"]["total"] == 1


def test_sync_keeps_the_newer_local_copy(jme_store: EmbeddedJme) -> None:
    jme_store.create(
        {"id": "shared", "content": "desktop wins", "updated_at": "2026-12-05T00:00:00Z"}
    )
    # Force a desktop timestamp in the future relative to the phone's copy.
    jme_store.update("shared", {"content": "desktop wins v2"})
    result = jme_store.apply_sync_batch(
        [{"id": "shared", "content": "phone loses", "updated_at": "2020-01-01T00:00:00Z"}]
    )
    assert result["unchanged"] == 1
    assert "desktop wins" in jme_store.get("shared")["content"]


def test_sync_delete_tombstones(jme_store: EmbeddedJme) -> None:
    jme_store.create({"id": "gone", "content": "delete me"})
    result = jme_store.apply_sync_batch(
        [{"id": "gone", "deleted": True, "updated_at": "2026-12-06T00:00:00Z"}]
    )
    assert result["updated"] == 1
    assert jme_store.get("gone")["status"] == "FORGOTTEN"


def test_sync_rejects_oversized_batch(jme_store: EmbeddedJme) -> None:
    with pytest.raises(Exception):
        jme_store.apply_sync_batch([{"id": f"x{i}", "content": "c"} for i in range(501)])


def test_pending_sync_count_tracks_the_watermark(jme_store: EmbeddedJme) -> None:
    assert jme_store.pending_sync_count() == 0
    jme_store.create({"content": "one"})
    jme_store.create({"content": "two"})
    assert jme_store.pending_sync_count() == 2
    jme_store.acknowledge_pull(2)
    assert jme_store.pending_sync_count() == 0


# ---------------------------------------------------------------------- import
def test_import_from_jme_v6_is_idempotent(home: Path, jme_store: EmbeddedJme) -> None:
    source = build_jme_v6_db(home / "old-jme" / "jme.db", rows=3)
    first = jme_store.import_from_jme(source)
    assert first["scanned"] == 3
    assert first["inserted"] == 3
    assert first["error_count"] == 0
    assert jme_store.list_items()["meta"]["total"] == 3

    second = jme_store.import_from_jme(source)
    assert second["inserted"] == 0
    assert second["unchanged"] == 3
    assert jme_store.list_items()["meta"]["total"] == 3


def test_import_preserves_metadata_and_timestamps(home: Path, jme_store: EmbeddedJme) -> None:
    source = build_jme_v6_db(home / "old2" / "jme.db", rows=2)
    jme_store.import_from_jme(source)
    item = jme_store.get("legacy-0")
    assert item["created_at"] == "2026-01-01T10:00:00Z"
    assert item["metadata"] == {"arm": "mac"}
    assert item["source_id"] == "src-1"


def test_import_never_writes_to_the_source(home: Path, jme_store: EmbeddedJme) -> None:
    source = build_jme_v6_db(home / "readonly" / "jme.db", rows=2)
    before_bytes = source.read_bytes()
    before_mtime = source.stat().st_mtime_ns
    jme_store.import_from_jme(source)
    assert source.read_bytes() == before_bytes
    assert source.stat().st_mtime_ns == before_mtime
    # And no WAL/journal side files were created next to it.
    leftovers = {p.name for p in source.parent.iterdir()} - {source.name}
    assert leftovers == set()


def test_import_dry_run_writes_nothing(home: Path, jme_store: EmbeddedJme) -> None:
    source = build_jme_v6_db(home / "dry" / "jme.db", rows=4)
    report = jme_store.import_from_jme(source, dry_run=True)
    assert report["inserted"] == 4
    assert report["dry_run"] is True
    assert jme_store.list_items()["meta"]["total"] == 0


def test_import_rejects_a_non_jme_database(home: Path, jme_store: EmbeddedJme) -> None:
    bogus = home / "bogus.db"
    con = sqlite3.connect(str(bogus))
    con.execute("CREATE TABLE unrelated (x INTEGER)")
    con.commit()
    con.close()
    with pytest.raises(Exception) as caught:
        jme_store.import_from_jme(bogus)
    assert getattr(caught.value, "code", None) == "source_invalid"


def test_import_reports_missing_source(home: Path, jme_store: EmbeddedJme) -> None:
    with pytest.raises(Exception) as caught:
        jme_store.import_from_jme(home / "nope" / "missing.db")
    assert getattr(caught.value, "code", None) == "source_missing"


def test_preview_reports_source_schema(home: Path, jme_store: EmbeddedJme) -> None:
    source = build_jme_v6_db(home / "preview" / "jme.db", rows=2)
    preview = jme_store.preview_import(source)
    assert preview["source_stats"]["readable"] is True
    assert preview["source_stats"]["total"] == 2
    assert preview["source_stats"]["jme_schema_v6"] is True


# ------------------------------------------------------------------- HTTP layer
def test_http_crud_and_search(jme_client: TestClient, auth_headers) -> None:
    created = jme_client.post(
        "/api/v1/jme/memories",
        headers=auth_headers,
        json={"content": "HTTP 层写入的记忆", "memory_type": "SEMANTIC"},
    )
    assert created.status_code == 201
    memory_id = created.json()["data"]["id"]

    listed = jme_client.get("/api/v1/jme/memories", headers=auth_headers).json()
    assert listed["meta"]["total"] == 1

    found = jme_client.get(
        "/api/v1/jme/memories", headers=auth_headers, params={"q": "HTTP"}
    ).json()
    assert found["meta"]["total"] == 1

    updated = jme_client.patch(
        f"/api/v1/jme/memories/{memory_id}",
        headers=auth_headers,
        json={"importance": 9},
    )
    assert updated.status_code == 200
    assert updated.json()["data"]["importance"] == 9


def test_http_requires_a_token(jme_client: TestClient) -> None:
    assert jme_client.get("/api/v1/jme/status").status_code == 401


def test_http_sync_endpoint(jme_client: TestClient, auth_headers) -> None:
    body = jme_client.post(
        "/api/v1/jme/sync",
        headers=auth_headers,
        json={"records": [{"id": "p1", "content": "手机离线记忆"}]},
    ).json()
    assert body["inserted"] == 1
    assert body["batch_size"] == 1


def test_http_import_defaults_to_dry_run(
    jme_client: TestClient, auth_headers, home: Path
) -> None:
    source = build_jme_v6_db(home / "http-import" / "jme.db", rows=2)
    body = jme_client.post(
        "/api/v1/jme/import",
        headers=auth_headers,
        json={"source_path": str(source)},
    ).json()
    assert body["dry_run"] is True
    assert jme_client.get("/api/v1/jme/status", headers=auth_headers).json()["memoryCount"] == 0


def test_http_audit_is_redacted(jme_client: TestClient, auth_headers) -> None:
    jme_client.post(
        "/api/v1/jme/memories",
        headers=auth_headers,
        json={"content": "正文不应该出现在审计里"},
    )
    entries = jme_client.get("/api/v1/jme/audit", headers=auth_headers).json()["entries"]
    assert entries
    blob = json.dumps(entries, ensure_ascii=False)
    assert "正文不应该出现在审计里" not in blob
    assert "content_length" in blob


def test_http_jkg_overview_graceful_and_counts(
    jme_client: TestClient, auth_headers
) -> None:
    assert jme_client.get("/api/v1/jme/jkg/overview").status_code == 401

    jme_client.post(
        "/api/v1/jme/memories",
        headers=auth_headers,
        json={"content": "用于图谱概览测试的记忆", "memory_type": "SEMANTIC"},
    )
    overview = jme_client.get(
        "/api/v1/jme/jkg/overview", headers=auth_headers
    ).json()
    assert overview["enabled"] is True
    assert overview["state"] == "ready"
    assert overview["status"] == "not_extracted"
    assert overview["node_count"] == 0
    assert overview["edge_count"] == 0
    assert overview["memory_count"] == 1
    assert overview["active_memory_count"] == 1
    assert overview["updated_at"] is not None
