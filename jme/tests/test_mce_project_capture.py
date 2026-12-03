"""MCE-01B: project-scoped ``POST /api/v1/memories/auto-remember``.

The chain under test is the one the contract freezes:

    auto-remember(project_id) -> PENDING candidate (metadata.project_id)
        -> human approval -> authoritative memory metadata.project_id
        -> JKG incremental ingest -> MCE project recall / project index

``project_id`` is optional. Without it every existing receipt is unchanged; with
it the capture is held for review and never auto-written. Credentials are still
blocked by ``security_gate`` on this path.
"""
from __future__ import annotations

import json

from sqlalchemy import text

from _fixtures.jkg_schema_factory import create_jkg_schema
from app.jkg.schema import JKG_ENABLED_KEY

AUTO_URL = "/api/v1/memories/auto-remember"
PROJECTS_URL = "/api/v1/mce/projects"
RESOLVE_URL = "/api/v1/mce/resolve"

_TEXT = "记住，Alice 负责 JarvisAI"


def _remember(client, headers, text_value: str = _TEXT, **extra):
    payload = {
        "text": text_value,
        "conversation_id": "conv-mce-01b",
        **extra,
    }
    response = client.post(AUTO_URL, json=payload, headers=headers)
    assert response.status_code == 200, response.text
    return response.json()["data"]


def _candidate(client, headers, candidate_id: str):
    response = client.get(
        f"/api/v1/memories/candidates/{candidate_id}", headers=headers
    )
    assert response.status_code == 200, response.text
    return response.json()["data"]


def _approve(client, headers, candidate_id: str):
    response = client.post(
        f"/api/v1/memories/candidates/{candidate_id}/approve",
        json={},
        headers=headers,
    )
    assert response.status_code == 200, response.text
    return response.json()["data"]


def _active_memories(manager):
    with manager.session() as session:
        return session.execute(
            text(
                "SELECT id, metadata_json, source_candidate_id FROM memory_records "
                "WHERE status='ACTIVE' ORDER BY created_at ASC"
            )
        ).mappings().all()


def _candidate_count(manager) -> int:
    with manager.session() as session:
        return int(
            session.execute(
                text("SELECT COUNT(*) FROM memory_candidates")
            ).scalar_one()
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


# ---------------------------------------------------------------------------
# backward compatibility: no project_id
# ---------------------------------------------------------------------------
def test_absent_project_id_keeps_the_existing_auto_save_path(
    client, auth_headers, manager
):
    data = _remember(client, auth_headers)
    assert data["status"] == "SAVED", data
    assert data["memory_id"]
    assert data["candidate_id"]

    rows = _active_memories(manager)
    assert len(rows) == 1
    metadata = json.loads(rows[0]["metadata_json"])
    assert "project_id" not in metadata
    assert rows[0]["source_candidate_id"] == data["candidate_id"]


# ---------------------------------------------------------------------------
# project-scoped capture: held, approved, scoped
# ---------------------------------------------------------------------------
def test_project_scoped_capture_is_held_as_a_pending_candidate(
    client, auth_headers, manager
):
    data = _remember(client, auth_headers, project_id="JarvisAI")
    assert data["status"] == "PENDING_REVIEW", data
    assert data["code"] == "candidate_pending_review"
    candidate_id = data["candidate_id"]
    assert candidate_id

    # Nothing reached the authority.
    assert _active_memories(manager) == []
    assert _candidate_count(manager) == 1

    candidate = _candidate(client, auth_headers, candidate_id)
    assert candidate["status"] == "PENDING"
    assert candidate["conversation_id"] == "conv-mce-01b"
    assert candidate["metadata"]["project_id"] == "jarvisai"

    # The project index is still empty: a pending candidate is not evidence.
    body = client.get(PROJECTS_URL, headers=auth_headers).json()
    assert body["data"] == []


def test_candidate_approval_carries_project_id_into_the_authoritative_memory(
    client, auth_headers, manager
):
    data = _remember(client, auth_headers, project_id="jarvisai")
    candidate_id = data["candidate_id"]
    approved = _approve(client, auth_headers, candidate_id)
    assert approved["status"] == "APPROVED"

    rows = _active_memories(manager)
    assert len(rows) == 1
    metadata = json.loads(rows[0]["metadata_json"])
    assert metadata["project_id"] == "jarvisai"
    assert metadata["candidate_id"] == candidate_id
    # Candidate-only bookkeeping must not leak into the authoritative row.
    assert "auto_memory" not in metadata
    assert "ruleset_version" not in metadata
    assert rows[0]["source_candidate_id"] == candidate_id

    body = client.get(PROJECTS_URL, headers=auth_headers).json()
    assert body["meta"]["total"] == 1
    assert body["data"][0]["project_id"] == "jarvisai"
    assert body["data"][0]["memory_count"] == 1


def test_approved_project_memory_is_recalled_by_mce(
    client, auth_headers, manager
):
    data = _remember(client, auth_headers, project_id="jarvisai")
    _approve(client, auth_headers, data["candidate_id"])
    memory_id = _active_memories(manager)[0]["id"]

    response = client.post(
        RESOLVE_URL,
        json={"query": "", "project_id": "jarvisai", "include_jkg": False},
        headers=auth_headers,
    )
    assert response.status_code == 200, response.text
    body = response.json()
    sources = {
        item["memory_id"] for item in body["project_context"]["sources"]
    }
    assert memory_id in sources
    assert body["project_context"]["project_id"] == "jarvisai"


def test_approved_project_memory_reaches_the_jkg_graph(
    app, manager, client, auth_headers
):
    create_jkg_schema(manager)
    _upsert_setting(manager, JKG_ENABLED_KEY, "1")

    data = _remember(client, auth_headers, project_id="jarvisai")
    _approve(client, auth_headers, data["candidate_id"])
    memory_id = _active_memories(manager)[0]["id"]

    tick = app.state.container.jkg_lifecycle.tick()
    assert tick["state"] == "ready"

    with manager.session() as session:
        node = session.execute(
            text(
                "SELECT name, metadata_json FROM jkg_nodes "
                "WHERE source_memory_id=:mid ORDER BY name ASC LIMIT 1"
            ),
            {"mid": memory_id},
        ).mappings().first()
    assert node is not None, "审批后的项目记忆必须能被 JKG 增量同步建图"
    metadata = json.loads(node["metadata_json"] or "{}")
    assert metadata.get("project_id") == "jarvisai"


def test_project_scope_normalises_the_supplied_id(client, auth_headers, manager):
    data = _remember(client, auth_headers, project_id="  JarvisAI  ")
    candidate = _candidate(client, auth_headers, data["candidate_id"])
    assert candidate["metadata"]["project_id"] == "jarvisai"
    _approve(client, auth_headers, data["candidate_id"])
    metadata = json.loads(_active_memories(manager)[0]["metadata_json"])
    assert metadata["project_id"] == "jarvisai"


# ---------------------------------------------------------------------------
# security / validation still apply
# ---------------------------------------------------------------------------
def test_credentials_are_blocked_even_with_a_project_scope(
    client, auth_headers, manager
):
    before = _candidate_count(manager)
    data = _remember(
        client,
        auth_headers,
        "记住，我的 api key 是 sk-abcdefghijklmnopqrstuvwx",
        project_id="jarvisai",
    )
    assert data["status"] == "DENIED", data
    assert data["code"] == "credential_blocked"
    assert _candidate_count(manager) == before
    assert _active_memories(manager) == []


def test_unusable_project_ids_are_rejected_before_any_write(
    client, auth_headers, manager
):
    for bad in ("   ", "a" * 65, "bad\x01id"):
        response = client.post(
            AUTO_URL,
            json={
                "text": _TEXT,
                "conversation_id": "conv-mce-01b",
                "project_id": bad,
            },
            headers=auth_headers,
        )
        assert response.status_code == 422, (bad, response.text)
    assert _candidate_count(manager) == 0