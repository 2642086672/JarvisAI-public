"""MCE-01B: ``GET /api/v1/mce/projects`` (read-only project index).

Every case runs on the fixture database (``tmp_path``); no production path is
touched and no schema is installed except the test-only JKG factory in the two
graph cases. The endpoint must never write: not a memory row, not an audit row,
not an access timestamp.
"""
from __future__ import annotations

import json
from typing import Any, Dict, Optional

import pytest
from sqlalchemy import text

from app.governance.projection import ReadOnlyProjection
from app.schemas.memory import MemoryCreate, MemoryType

PROJECTS_URL = "/api/v1/mce/projects"


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _create(
    app,
    content: str,
    *,
    project_id: Optional[str] = "jarvisai",
    project_name: Optional[str] = None,
    metadata: Optional[Dict[str, Any]] = None,
    memory_type: MemoryType = MemoryType.PROJECT,
):
    payload: Dict[str, Any] = dict(metadata or {})
    if project_id is not None and "project_id" not in payload:
        payload["project_id"] = project_id
    if project_name:
        payload["project_name"] = project_name
    return app.state.container.memory_service.create(
        MemoryCreate(
            memory_type=memory_type,
            content=content,
            metadata=payload,
            importance=7.0,
            confidence=0.9,
        )
    )


def _insert_raw(
    manager,
    content: str,
    metadata: Optional[Dict[str, Any]],
    *,
    status: str = "ACTIVE",
    expires_at: Optional[str] = None,
    forgotten_at: Optional[str] = None,
) -> str:
    import uuid

    memory_id = uuid.uuid4().hex
    with manager.session() as session:
        session.execute(
            text(
                "INSERT INTO memory_records "
                "(id, memory_type, content, summary, importance, confidence, status, "
                "created_at, updated_at, expires_at, forgotten_at, metadata_json) "
                "VALUES (:id, 'PROJECT', :content, NULL, 5.0, 0.8, :status, "
                ":now, :now, :expires_at, :forgotten_at, :metadata)"
            ),
            {
                "id": memory_id,
                "content": content,
                "status": status,
                "now": "2026-01-01T00:00:00+00:00",
                "expires_at": expires_at,
                "forgotten_at": forgotten_at,
                "metadata": json.dumps(metadata) if metadata is not None else None,
            },
        )
    return memory_id


def _set_updated_at(manager, memory_id: str, value: str) -> None:
    with manager.session() as session:
        session.execute(
            text("UPDATE memory_records SET updated_at=:value WHERE id=:id"),
            {"value": value, "id": memory_id},
        )


def _upsert_setting(manager, key: str, value: str) -> None:
    with manager.session() as session:
        session.execute(
            text(
                "INSERT INTO system_settings(key, value, updated_at) "
                "VALUES (:key, :value, :now) "
                "ON CONFLICT(key) DO UPDATE SET value=excluded.value, "
                "updated_at=excluded.updated_at"
            ),
            {"key": key, "value": value, "now": "2026-01-01T00:00:00+00:00"},
        )


def _projects(client, headers, **params) -> Dict[str, Any]:
    response = client.get(PROJECTS_URL, params=params, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()


def _by_id(body: Dict[str, Any]) -> Dict[str, Dict[str, Any]]:
    return {item["project_id"]: item for item in body["data"]}


def _memory_count(app) -> int:
    with app.state.container.manager.session() as session:
        return int(
            session.execute(text("SELECT COUNT(*) FROM memory_records")).scalar_one()
        )


# ---------------------------------------------------------------------------
# auth
# ---------------------------------------------------------------------------
def test_projects_require_the_token(client):
    assert client.get(PROJECTS_URL).status_code == 401


def test_projects_reject_a_wrong_token(client):
    response = client.get(PROJECTS_URL, headers={"X-API-Token": "wrong-token"})
    assert response.status_code == 401


# ---------------------------------------------------------------------------
# aggregation
# ---------------------------------------------------------------------------
def test_projects_are_derived_from_explicit_project_metadata(
    client, auth_headers, app
):
    first = _create(
        app,
        "[project:jarvisai] 当前阶段：MCE-01B",
        project_name="JarvisAI",
        metadata={"context_kind": "stage"},
    )
    second = _create(
        app,
        "[project:jarvisai] 决策：项目列表只读",
        project_name="JarvisAI",
        metadata={"context_kind": "decision"},
    )
    other = _create(
        app,
        "[project:blog] 笔记",
        project_id="blog",
        project_name="个人博客",
    )

    body = _projects(client, auth_headers)
    projects = _by_id(body)
    assert set(projects) == {"jarvisai", "blog"}
    assert projects["jarvisai"]["memory_count"] == 2
    assert projects["jarvisai"]["display_name"] == "JarvisAI"
    assert projects["blog"]["memory_count"] == 1
    assert projects["blog"]["display_name"] == "个人博客"
    assert projects["jarvisai"]["last_active_at"]
    assert body["meta"]["total"] == 2
    assert first.id != second.id and other.id


def test_untagged_memories_never_create_a_project(client, auth_headers, app):
    app.state.container.memory_service.create(
        MemoryCreate(
            memory_type=MemoryType.SEMANTIC,
            content="用户喜欢手冲咖啡",
            importance=5.0,
            confidence=0.8,
        )
    )
    body = _projects(client, auth_headers)
    assert body["data"] == []
    assert body["meta"]["total"] == 0


def test_project_id_is_normalised_to_one_key(client, auth_headers, app):
    _create(app, "决策 A", project_id="JarvisAI")
    _create(app, "决策 B", project_id="  jarvisai  ")
    body = _projects(client, auth_headers)
    assert body["meta"]["total"] == 1
    assert body["data"][0]["project_id"] == "jarvisai"
    assert body["data"][0]["memory_count"] == 2


def test_last_active_is_the_newest_updated_at(client, auth_headers, app, manager):
    older = _create(app, "旧项目记忆", project_id="older")
    _set_updated_at(manager, older.id, "2026-01-01T00:00:00+00:00")
    newer = _create(app, "新项目记忆", project_id="newer")
    _set_updated_at(manager, newer.id, "2026-03-01T00:00:00+00:00")

    body = _projects(client, auth_headers)
    projects = _by_id(body)
    assert projects["older"]["last_active_at"] == "2026-01-01T00:00:00+00:00"
    assert projects["newer"]["last_active_at"] == "2026-03-01T00:00:00+00:00"
    # Newest activity first.
    assert [item["project_id"] for item in body["data"]] == ["newer", "older"]


# ---------------------------------------------------------------------------
# lifecycle exclusions
# ---------------------------------------------------------------------------
def test_non_active_expired_and_forgotten_rows_are_excluded(
    client, auth_headers, manager
):
    _insert_raw(
        manager,
        "[project:deleted] 记忆",
        {"project_id": "deleted"},
        status="DELETED",
    )
    _insert_raw(
        manager,
        "[project:archived] 记忆",
        {"project_id": "archived"},
        status="ARCHIVED",
    )
    _insert_raw(
        manager,
        "[project:merged] 记忆",
        {"project_id": "merged"},
        status="MERGED",
    )
    _insert_raw(
        manager,
        "[project:expired] 记忆",
        {"project_id": "expired"},
        expires_at="2020-01-01T00:00:00+00:00",
    )
    _insert_raw(
        manager,
        "[project:forgotten] 记忆",
        {"project_id": "forgotten"},
        forgotten_at="2026-01-01T00:00:00+00:00",
    )
    live = _insert_raw(
        manager,
        "[project:live] 记忆",
        {"project_id": "live"},
    )

    body = _projects(client, auth_headers)
    assert [item["project_id"] for item in body["data"]] == ["live"]
    assert body["data"][0]["memory_count"] == 1
    assert live


def test_malformed_metadata_does_not_break_the_index(client, auth_headers, manager):
    _insert_raw(manager, "[project:broken] 记忆", None)
    _insert_raw(manager, "普通内容，没有项目标记", {"project_id": 17})
    _insert_raw(manager, "[project:ok] 记忆", {"project_id": "ok"})

    body = _projects(client, auth_headers)
    assert {item["project_id"] for item in body["data"]} == {"broken", "ok"}


# ---------------------------------------------------------------------------
# pagination
# ---------------------------------------------------------------------------
def test_pagination_uses_the_shared_envelope(client, auth_headers, app):
    for index in range(5):
        _create(app, f"项目 {index} 记忆", project_id=f"p{index}")

    first = _projects(client, auth_headers, page=1, page_size=2)
    assert len(first["data"]) == 2
    assert first["meta"] == {
        "page": 1,
        "page_size": 2,
        "total": 5,
        "total_pages": 3,
    }

    last = _projects(client, auth_headers, page=3, page_size=2)
    assert len(last["data"]) == 1
    seen = {
        item["project_id"]
        for page in (first, last)
        for item in page["data"]
    }
    assert seen <= {f"p{index}" for index in range(5)}


def test_page_size_is_bounded_by_the_contract(client, auth_headers):
    assert client.get(
        PROJECTS_URL, params={"page_size": 101}, headers=auth_headers
    ).status_code == 422
    assert client.get(
        PROJECTS_URL, params={"page": 0}, headers=auth_headers
    ).status_code == 422


# ---------------------------------------------------------------------------
# JKG source
# ---------------------------------------------------------------------------
def test_active_project_node_without_memories_is_listed(
    client, auth_headers, app, manager
):
    from _fixtures.jkg_schema_factory import create_jkg_schema
    from app.jkg.adapter import JkgCompositionAdapter
    from app.jkg.schema import JKG_ENABLED_KEY

    create_jkg_schema(manager)
    _upsert_setting(manager, JKG_ENABLED_KEY, "1")
    memory = _create(app, "Alice 负责 JarvisAI", project_id="jarvisai")
    writer = JkgCompositionAdapter(manager).write_service()
    node = writer.upsert_node(
        entity_type="PROJECT",
        name="GraphOnly",
        source_memory_id=memory.id,
        metadata={"project_id": "graph-only", "project_name": "Graph Only"},
    )

    body = _projects(client, auth_headers)
    projects = _by_id(body)
    assert "jarvisai" in projects
    assert projects["graph-only"]["memory_count"] == 0
    assert projects["graph-only"]["display_name"] == "Graph Only"
    assert projects["graph-only"]["last_active_at"]
    assert node["node_id"]


def test_invalid_project_node_and_dead_source_are_excluded(
    client, auth_headers, app, manager
):
    from _fixtures.jkg_schema_factory import create_jkg_schema
    from app.jkg.adapter import JkgCompositionAdapter
    from app.jkg.schema import JKG_ENABLED_KEY

    create_jkg_schema(manager)
    _upsert_setting(manager, JKG_ENABLED_KEY, "1")
    live_memory = _create(app, "Alice 负责 JarvisAI", project_id="jarvisai")
    dead_memory = _create(app, "Bob 负责 JarvisAI", project_id="dead-project")
    writer = JkgCompositionAdapter(manager).write_service()
    invalid = writer.upsert_node(
        entity_type="PROJECT",
        name="InvalidProject",
        source_memory_id=live_memory.id,
        metadata={"project_id": "invalid-project"},
    )
    dead = writer.upsert_node(
        entity_type="PROJECT",
        name="DeadProject",
        source_memory_id=dead_memory.id,
        metadata={"project_id": "dead-project"},
    )
    with manager.session() as session:
        session.execute(
            text("UPDATE jkg_nodes SET status='INVALID' WHERE node_id=:nid"),
            {"nid": invalid["node_id"]},
        )
        session.execute(
            text("UPDATE memory_records SET status='DELETED' WHERE id=:mid"),
            {"mid": dead_memory.id},
        )

    body = _projects(client, auth_headers)
    ids = {item["project_id"] for item in body["data"]}
    assert "invalid-project" not in ids
    assert "dead-project" not in ids
    assert "jarvisai" in ids
    assert dead["node_id"]


# ---------------------------------------------------------------------------
# read-only invariants
# ---------------------------------------------------------------------------
def test_projects_endpoint_writes_nothing(client, auth_headers, app, manager):
    _create(app, "[project:jarvisai] 决策：只读", project_id="jarvisai")
    projection = ReadOnlyProjection(manager)
    before = projection.content_digest()
    before_count = _memory_count(app)

    for _ in range(2):
        assert _projects(client, auth_headers)["meta"]["total"] == 1

    assert projection.content_digest() == before
    assert _memory_count(app) == before_count
    with manager.session() as session:
        accessed = int(
            session.execute(
                text(
                    "SELECT COUNT(*) FROM memory_records "
                    "WHERE accessed_at IS NOT NULL"
                )
            ).scalar_one()
        )
    assert accessed == 0


def test_projects_surface_never_returns_memory_content(client, auth_headers, app):
    _create(
        app,
        "内部代号 Goldfish 的服务器密码提示",
        project_id="jarvisai",
        project_name="JarvisAI",
    )
    response = client.get(PROJECTS_URL, headers=auth_headers)
    assert response.status_code == 200
    assert "Goldfish" not in response.text
    assert "密码" not in response.text# ---------------------------------------------------------------------------
# service layer
# ---------------------------------------------------------------------------
def test_disabled_engine_refuses_the_project_index(manager):
    """The kill switch is enforced in the adapter, not only in the router."""
    from app.mce.adapter import MceAdapter, MceDisabledError
    from app.mce.config import MceConfig

    adapter = MceAdapter(manager, config=MceConfig(enabled=False))
    with pytest.raises(MceDisabledError):
        adapter.list_projects()