"""JKG-WEB-ADMIN-01: controlled admin PATCH + static console shell.

Covered here
------------
* rename through the frozen canonicaliser (whitespace / control chars, empty,
  over-long) without moving ``canonical_name`` / ``normalized_key``;
* soft-invalidate a node with an in-transaction cascade over its ACTIVE edges,
  idempotence, and a restore that deliberately leaves those edges INVALID;
* **the new persistence semantic**: once an operator hides a node or an edge,
  ``upsert_node`` / ``reactivate_node`` / ``_upsert_edge_once`` (and
  ``add_edge_sources``) must not revive it — only the admin restore may;
* edge hide / restore, 404 codes, 422 validation;
* token gating, the public static shell (no memory body, no token), missing
  static files as plain-text 404;
* ``memory_records`` / ``memory_audit_logs`` are byte-identical before and after
  every admin write.

All databases come from the shared ``manager`` fixture (a session temp file);
the JKG tables are installed only through the test-only schema factory.
"""
from __future__ import annotations

import json
import uuid

import pytest
from sqlalchemy import text

from _fixtures.jkg_schema_factory import create_jkg_schema
from app.core.timeutils import utc_now_iso
from app.jkg import JkgCompositionAdapter
from app.jkg.schema import JKG_ENABLED_KEY
from app.jkg.service import (
    MANUAL_INVALIDATION_KEY,
    MANUAL_REASON_ADMIN,
    MANUAL_REASON_CASCADE,
)

_INSERT_MEMORY = text(
    "INSERT INTO memory_records("
    "id, memory_type, content, importance, confidence, status, "
    "created_at, updated_at"
    ") VALUES (:id, 'SEMANTIC', :content, 5.0, 0.9, :status, :now, :now)"
)

_INSERT_AUDIT = text(
    "INSERT INTO memory_audit_logs("
    "id, memory_id, action, actor, detail_json, created_at"
    ") VALUES (:id, :memory_id, :action, :actor, :detail, :created_at)"
)

_UPSERT_SETTING = text(
    "INSERT INTO system_settings(key, value, updated_at) "
    "VALUES (:key, :value, :now) "
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, "
    "updated_at = excluded.updated_at"
)

#: Unique memory body used to prove the console shell never serves graph data.
_CONTENT_MARKER = "MARKER-JKG-WEB-ADMIN-01-DO-NOT-SERVE"

_CSP = (
    "default-src 'self'; script-src 'self'; style-src 'self'; "
    "connect-src 'self'; img-src 'self' data:; base-uri 'none'; "
    "form-action 'none'; frame-ancestors 'none'"
)


# ---------------------------------------------------------------------------
# fixtures / helpers
# ---------------------------------------------------------------------------
@pytest.fixture()
def graph(manager):
    create_jkg_schema(manager)
    with manager.session() as session:
        session.execute(
            _UPSERT_SETTING,
            {"key": JKG_ENABLED_KEY, "value": "1", "now": utc_now_iso()},
        )
    return manager


def _insert_memory(manager, content: str, *, status: str = "ACTIVE") -> str:
    memory_id = uuid.uuid4().hex
    with manager.session() as session:
        session.execute(
            _INSERT_MEMORY,
            {
                "id": memory_id,
                "content": content,
                "status": status,
                "now": utc_now_iso(),
            },
        )
    return memory_id


def _insert_audit(manager, memory_id: str) -> None:
    with manager.session() as session:
        session.execute(
            _INSERT_AUDIT,
            {
                "id": uuid.uuid4().hex,
                "memory_id": memory_id,
                "action": "CREATE",
                "actor": "test",
                "detail": json.dumps({"content": _CONTENT_MARKER}),
                "created_at": utc_now_iso(),
            },
        )


def _seed(manager):
    """Alice --WORKS_ON--> JarvisAI, Alice --KNOWS--> Bob, Bob --WORKS_ON--> JarvisAI."""
    writer = JkgCompositionAdapter(manager).write_service()
    alice_memory = _insert_memory(manager, "Alice 负责 JarvisAI")
    bob_memory = _insert_memory(manager, "Alice 认识 Bob")
    jarvis_memory = _insert_memory(manager, "Alice 负责 JarvisAI")
    alice = writer.upsert_node(
        entity_type="PERSON", name="Alice", source_memory_id=alice_memory
    )
    bob = writer.upsert_node(
        entity_type="PERSON", name="Bob", source_memory_id=bob_memory
    )
    jarvis = writer.upsert_node(
        entity_type="PROJECT", name="JarvisAI", source_memory_id=jarvis_memory
    )
    works = writer.create_edge(
        subject_id=alice["node_id"],
        predicate="WORKS_ON",
        object_id=jarvis["node_id"],
        source_memory_ids=[alice_memory],
    )
    knows = writer.create_edge(
        subject_id=alice["node_id"],
        predicate="KNOWS",
        object_id=bob["node_id"],
        source_memory_ids=[bob_memory],
    )
    bob_works = writer.create_edge(
        subject_id=bob["node_id"],
        predicate="WORKS_ON",
        object_id=jarvis["node_id"],
        source_memory_ids=[bob_memory],
    )
    return {
        "alice": alice["node_id"],
        "bob": bob["node_id"],
        "jarvis": jarvis["node_id"],
        "works": works["edge_id"],
        "knows": knows["edge_id"],
        "bob_works": bob_works["edge_id"],
        "alice_memory": alice_memory,
        "bob_memory": bob_memory,
    }


def _node_row(manager, node_id: str):
    with manager.session() as session:
        return session.execute(
            text(
                "SELECT node_id, name, canonical_name, normalized_key, status, "
                "metadata_json, updated_at FROM jkg_nodes WHERE node_id=:nid"
            ),
            {"nid": node_id},
        ).mappings().first()


def _edge_row(manager, edge_id: str):
    with manager.session() as session:
        return session.execute(
            text(
                "SELECT edge_id, status, metadata_json, updated_at "
                "FROM jkg_edges WHERE edge_id=:eid"
            ),
            {"eid": edge_id},
        ).mappings().first()


def _metadata(raw):
    return json.loads(raw) if raw else {}


def _snapshot_memory_tables(manager):
    with manager.session() as session:
        records = [
            dict(row)
            for row in session.execute(
                text("SELECT * FROM memory_records ORDER BY id")
            ).mappings()
        ]
        audits = [
            dict(row)
            for row in session.execute(
                text("SELECT * FROM memory_audit_logs ORDER BY id")
            ).mappings()
        ]
    return records, audits


# ---------------------------------------------------------------------------
# rename
# ---------------------------------------------------------------------------
def test_rename_canonicalizes_and_keeps_dedupe_key(graph, client, auth_headers):
    ids = _seed(graph)
    before = _node_row(graph, ids["alice"])

    response = client.patch(
        f"/api/v1/jkg/nodes/{ids['alice']}",
        json={"display_name": "  Alice\u200b   Smith  "},
        headers=auth_headers,
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["name"] == "Alice Smith"
    assert data["display_name"] == "Alice Smith"
    assert data["edges_invalidated"] == 0
    # The dedupe key must not move: only the display label changes.
    assert data["canonical_name"] == before["canonical_name"]
    assert data["normalized_key"] == before["normalized_key"]

    row = _node_row(graph, ids["alice"])
    assert row["name"] == "Alice Smith"
    assert row["canonical_name"] == before["canonical_name"]
    assert row["normalized_key"] == before["normalized_key"]
    edit = _metadata(row["metadata_json"])["admin_edit"]
    assert edit["previous_name"] == "Alice"
    assert edit["new_name"] == "Alice Smith"
    assert edit["source"] == "jkg-admin"
    assert edit["at"]


def test_rename_rejects_empty_overlong_and_empty_body(
    graph, client, auth_headers
):
    ids = _seed(graph)
    before = _node_row(graph, ids["alice"])
    url = f"/api/v1/jkg/nodes/{ids['alice']}"

    for payload in (
        {"display_name": "   "},
        {"display_name": "\u200b"},
        {"display_name": "x" * 201},
        {},
        {"display_name": None},
        {"status": "DELETED"},
    ):
        response = client.patch(url, json=payload, headers=auth_headers)
        assert response.status_code == 422, (payload, response.text)

    after = _node_row(graph, ids["alice"])
    assert after["name"] == before["name"]
    assert after["metadata_json"] == before["metadata_json"]
    assert after["updated_at"] == before["updated_at"]


def test_rename_and_hide_in_one_request(graph, client, auth_headers):
    ids = _seed(graph)
    before = _node_row(graph, ids["alice"])

    response = client.patch(
        f"/api/v1/jkg/nodes/{ids['alice']}",
        json={"display_name": "Alice Admin", "status": "INVALID"},
        headers=auth_headers,
    )
    assert response.status_code == 200, response.text
    data = response.json()["data"]
    assert data["name"] == "Alice Admin"
    assert data["status"] == "INVALID"
    assert data["edges_invalidated"] == 2
    assert data["canonical_name"] == before["canonical_name"]
    assert data["normalized_key"] == before["normalized_key"]
    metadata = data["metadata"]
    assert metadata["admin_edit"]["new_name"] == "Alice Admin"
    assert metadata["manual_invalidation"]["active"] is True
    assert metadata["manual_invalidation"]["reason"] == MANUAL_REASON_ADMIN

    assert _edge_row(graph, ids["works"])["status"] == "INVALID"
    assert _edge_row(graph, ids["knows"])["status"] == "INVALID"
    assert _edge_row(graph, ids["bob_works"])["status"] == "ACTIVE"


# ---------------------------------------------------------------------------
# node hide / restore
# ---------------------------------------------------------------------------
def test_node_hide_cascades_only_its_active_edges(
    graph, client, auth_headers
):
    ids = _seed(graph)
    url = f"/api/v1/jkg/nodes/{ids['alice']}"

    response = client.patch(url, json={"status": "INVALID"}, headers=auth_headers)
    assert response.status_code == 200, response.text
    body = response.json()["data"]
    assert body["status"] == "INVALID"
    assert body["edges_invalidated"] == 2

    node = _node_row(graph, ids["alice"])
    assert node["status"] == "INVALID"
    marker = _metadata(node["metadata_json"])[MANUAL_INVALIDATION_KEY]
    assert marker["active"] is True
    assert marker["reason"] == MANUAL_REASON_ADMIN
    assert marker["source"] == "jkg-admin"

    for edge_id in (ids["works"], ids["knows"]):
        edge = _edge_row(graph, edge_id)
        assert edge["status"] == "INVALID"
        cascade = _metadata(edge["metadata_json"])[MANUAL_INVALIDATION_KEY]
        assert cascade["active"] is True
        assert cascade["reason"] == MANUAL_REASON_CASCADE

    # An edge not incident to the hidden node is untouched.
    assert _edge_row(graph, ids["bob_works"])["status"] == "ACTIVE"

    # Same status is idempotent: no row write at all.
    updated_at = _node_row(graph, ids["alice"])["updated_at"]
    again = client.patch(url, json={"status": "INVALID"}, headers=auth_headers)
    assert again.status_code == 200
    assert again.json()["data"]["edges_invalidated"] == 0
    assert _node_row(graph, ids["alice"])["updated_at"] == updated_at


def test_node_restore_does_not_restore_edges(graph, client, auth_headers):
    ids = _seed(graph)
    url = f"/api/v1/jkg/nodes/{ids['alice']}"

    assert client.patch(
        url, json={"status": "INVALID"}, headers=auth_headers
    ).status_code == 200
    restored = client.patch(
        url, json={"status": "ACTIVE"}, headers=auth_headers
    )
    assert restored.status_code == 200, restored.text
    body = restored.json()["data"]
    assert body["status"] == "ACTIVE"
    assert body["edges_invalidated"] == 0

    node = _node_row(graph, ids["alice"])
    assert node["status"] == "ACTIVE"
    marker = _metadata(node["metadata_json"])[MANUAL_INVALIDATION_KEY]
    assert marker["active"] is False
    assert marker["restored_at"]

    # Edges stay INVALID until each one is explicitly restored.
    assert _edge_row(graph, ids["works"])["status"] == "INVALID"
    assert _edge_row(graph, ids["knows"])["status"] == "INVALID"

    # Restoring again is a 200 no-op.
    twice = client.patch(url, json={"status": "ACTIVE"}, headers=auth_headers)
    assert twice.status_code == 200
    assert twice.json()["data"]["edges_invalidated"] == 0


# ---------------------------------------------------------------------------
# the key new semantic: persistent manual hide
# ---------------------------------------------------------------------------
def test_upsert_and_reactivate_do_not_revive_manual_hidden_node(
    graph, client, auth_headers
):
    ids = _seed(graph)
    url = f"/api/v1/jkg/nodes/{ids['alice']}"
    assert client.patch(
        url, json={"status": "INVALID"}, headers=auth_headers
    ).status_code == 200
    hidden = _node_row(graph, ids["alice"])

    writer = JkgCompositionAdapter(graph).write_service()
    fresh_memory = _insert_memory(graph, "Alice 负责 JarvisAI")
    payload = writer.upsert_node(
        entity_type="PERSON", name="Alice", source_memory_id=fresh_memory
    )
    assert payload["created"] is False
    assert payload["status"] == "INVALID"

    after = _node_row(graph, ids["alice"])
    assert after["status"] == "INVALID"
    # Neither metadata nor updated_at may be rewritten by the ingest path.
    assert after["metadata_json"] == hidden["metadata_json"]
    assert after["updated_at"] == hidden["updated_at"]

    assert writer.reactivate_node(ids["alice"]) is False
    assert _node_row(graph, ids["alice"])["status"] == "INVALID"

    # Only the admin restore brings it back.
    restored = client.patch(
        url, json={"status": "ACTIVE"}, headers=auth_headers
    )
    assert restored.status_code == 200
    assert _node_row(graph, ids["alice"])["status"] == "ACTIVE"


def test_create_edge_does_not_revive_manual_hidden_edge(
    graph, client, auth_headers
):
    ids = _seed(graph)
    edge_url = f"/api/v1/jkg/edges/{ids['knows']}"
    hidden = client.patch(
        edge_url, json={"status": "INVALID"}, headers=auth_headers
    )
    assert hidden.status_code == 200, hidden.text
    before = _edge_row(graph, ids["knows"])

    writer = JkgCompositionAdapter(graph).write_service()
    extra_memory = _insert_memory(graph, "Alice 认识 Bob")
    payload = writer.create_edge(
        subject_id=ids["alice"],
        predicate="KNOWS",
        object_id=ids["bob"],
        source_memory_ids=[extra_memory],
    )
    assert payload["status"] == "INVALID"
    # New provenance is still attached; only the status stays hidden.
    assert payload["sources_added"] == [extra_memory]

    after = _edge_row(graph, ids["knows"])
    assert after["status"] == "INVALID"
    assert after["metadata_json"] == before["metadata_json"]

    # The extra source is real (the hide did not suppress the write).
    with graph.session() as session:
        count = session.execute(
            text(
                "SELECT COUNT(*) FROM jkg_edge_sources WHERE edge_id=:eid"
            ),
            {"eid": ids["knows"]},
        ).scalar_one()
    assert count == 2

    # add_edge_sources is not a back door either.
    third_memory = _insert_memory(graph, "Alice 认识 Bob")
    updated = writer.add_edge_sources(
        edge_id=ids["knows"], memory_ids=[third_memory]
    )
    assert updated["status"] == "INVALID"
    assert _edge_row(graph, ids["knows"])["status"] == "INVALID"

    # Admin restore is the only way back.
    restored = client.patch(
        edge_url, json={"status": "ACTIVE"}, headers=auth_headers
    )
    assert restored.status_code == 200
    assert _edge_row(graph, ids["knows"])["status"] == "ACTIVE"


def test_edges_created_after_node_hide_are_born_invalid(
    graph, client, auth_headers
):
    """Cascading at hide time is not enough: an edge created later against a
    hidden endpoint must also be INVALID and carry the manual marker, otherwise
    ingest silently bypasses the persistent hide."""
    ids = _seed(graph)
    node_url = f"/api/v1/jkg/nodes/{ids['alice']}"
    assert client.patch(
        node_url, json={"status": "INVALID"}, headers=auth_headers
    ).status_code == 200

    writer = JkgCompositionAdapter(graph).write_service()
    carol_memory = _insert_memory(graph, "Carol 认识 Alice")
    carol = writer.upsert_node(
        entity_type="PERSON", name="Carol", source_memory_id=carol_memory
    )["node_id"]

    # Hidden node as subject and as object: both directions must be born hidden.
    outgoing = writer.create_edge(
        subject_id=ids["alice"],
        predicate="KNOWS",
        object_id=carol,
        source_memory_ids=[carol_memory],
    )
    incoming = writer.create_edge(
        subject_id=carol,
        predicate="KNOWS",
        object_id=ids["alice"],
        source_memory_ids=[carol_memory],
    )
    for payload in (outgoing, incoming):
        assert payload["status"] == "INVALID"
        assert payload["created"] is True
        assert payload["sources_added"] == [carol_memory]
        row = _edge_row(graph, payload["edge_id"])
        assert row["status"] == "INVALID"
        marker = _metadata(row["metadata_json"])[MANUAL_INVALIDATION_KEY]
        assert marker["active"] is True
        assert marker["reason"] == MANUAL_REASON_CASCADE
        assert marker["source"] == "jkg-admin"

    # Lifecycle re-sync / stale recompute must not revive either edge.
    writer.sync_memory(carol_memory)
    assert _edge_row(graph, outgoing["edge_id"])["status"] == "INVALID"
    assert _edge_row(graph, incoming["edge_id"])["status"] == "INVALID"

    from app.jkg.lifecycle import JkgLifecycleSync

    JkgLifecycleSync(graph)._mark_stale(carol_memory)
    assert _edge_row(graph, outgoing["edge_id"])["status"] == "INVALID"
    assert _edge_row(graph, incoming["edge_id"])["status"] == "INVALID"

    # Restoring the node does not restore edges, including ones born hidden.
    assert client.patch(
        node_url, json={"status": "ACTIVE"}, headers=auth_headers
    ).status_code == 200
    assert _edge_row(graph, outgoing["edge_id"])["status"] == "INVALID"
    assert _edge_row(graph, incoming["edge_id"])["status"] == "INVALID"


def _manual_marker(row):
    return _metadata(row["metadata_json"]).get(MANUAL_INVALIDATION_KEY) or {}


def test_sync_memory_cannot_revive_legacy_invalid_edge_with_hidden_endpoint(
    graph, client, auth_headers
):
    """Source-invalidated edge (no manual marker) + later hidden endpoint.

    Hiding the node only cascades edges that are ACTIVE *at that moment*, so
    this legacy INVALID edge keeps no marker. When its source becomes valid
    again ``sync_memory`` would select ACTIVE; the endpoint hide must win and
    stamp the cascade marker instead.
    """
    ids = _seed(graph)
    writer = JkgCompositionAdapter(graph).write_service()

    with graph.session() as session:
        session.execute(
            text("UPDATE memory_records SET status='DELETED' WHERE id=:mid"),
            {"mid": ids["bob_memory"]},
        )
    writer.sync_memory(ids["bob_memory"])
    row = _edge_row(graph, ids["knows"])
    assert row["status"] == "INVALID"
    assert not _manual_marker(row).get("active")

    # Hide Alice while the edge is INVALID: the node cascade skips it.
    assert client.patch(
        f"/api/v1/jkg/nodes/{ids['alice']}",
        json={"status": "INVALID"},
        headers=auth_headers,
    ).status_code == 200
    row = _edge_row(graph, ids["knows"])
    assert row["status"] == "INVALID"
    assert not _manual_marker(row).get("active")

    # The source is valid again, so the pre-fix recompute would pick ACTIVE.
    with graph.session() as session:
        session.execute(
            text("UPDATE memory_records SET status='ACTIVE' WHERE id=:mid"),
            {"mid": ids["bob_memory"]},
        )
    writer.sync_memory(ids["bob_memory"])

    row = _edge_row(graph, ids["knows"])
    assert row["status"] == "INVALID"
    marker = _manual_marker(row)
    assert marker["active"] is True
    assert marker["reason"] == MANUAL_REASON_CASCADE
    assert marker["source"] == "jkg-admin"


def test_stale_pass_cannot_revive_legacy_invalid_edge_with_hidden_endpoint(
    graph, client, auth_headers
):
    """Lifecycle ``_mark_stale`` recompute has the same endpoint-hide rule.

    The edge keeps two sources: the changed memory (marked stale by the pass)
    and a second still-valid source. That makes ``valid_count > 0``, so the
    pass would select ACTIVE; the hidden endpoint must pin it INVALID.
    """
    ids = _seed(graph)
    writer = JkgCompositionAdapter(graph).write_service()
    extra_memory = _insert_memory(graph, "Alice 负责 JarvisAI")
    writer.add_edge_sources(
        edge_id=ids["works"], memory_ids=[extra_memory]
    )

    # Simulate a non-manual INVALID edge (e.g. stale rules).
    with graph.session() as session:
        session.execute(
            text("UPDATE jkg_edges SET status='INVALID' WHERE edge_id=:eid"),
            {"eid": ids["works"]},
        )

    assert client.patch(
        f"/api/v1/jkg/nodes/{ids['alice']}",
        json={"status": "INVALID"},
        headers=auth_headers,
    ).status_code == 200
    row = _edge_row(graph, ids["works"])
    assert row["status"] == "INVALID"
    assert not _manual_marker(row).get("active")

    from app.jkg.lifecycle import JkgLifecycleSync

    result = JkgLifecycleSync(graph)._mark_stale(ids["alice_memory"])
    assert result["sources_marked"] >= 1

    row = _edge_row(graph, ids["works"])
    assert row["status"] == "INVALID"
    marker = _manual_marker(row)
    assert marker["active"] is True
    assert marker["reason"] == MANUAL_REASON_CASCADE
    assert marker["source"] == "jkg-admin"


def test_lifecycle_recompute_does_not_revive_manual_hidden_edge(
    graph, client, auth_headers
):
    """``sync_memory`` / the stale pass recompute status from source validity;
    a manual hide must survive both (contract: re-sync cannot revive)."""
    ids = _seed(graph)
    edge_url = f"/api/v1/jkg/edges/{ids['knows']}"
    assert client.patch(
        edge_url, json={"status": "INVALID"}, headers=auth_headers
    ).status_code == 200

    writer = JkgCompositionAdapter(graph).write_service()
    writer.sync_memory(ids["bob_memory"])
    assert _edge_row(graph, ids["knows"])["status"] == "INVALID"

    from app.jkg.lifecycle import JkgLifecycleSync

    JkgLifecycleSync(graph)._mark_stale(ids["bob_memory"])
    assert _edge_row(graph, ids["knows"])["status"] == "INVALID"


# ---------------------------------------------------------------------------
# edge hide / restore + error codes
# ---------------------------------------------------------------------------
def test_edge_hide_restore_is_idempotent(graph, client, auth_headers):
    ids = _seed(graph)
    url = f"/api/v1/jkg/edges/{ids['works']}"

    first = client.patch(url, json={"status": "INVALID"}, headers=auth_headers)
    assert first.status_code == 200, first.text
    assert first.json()["data"]["status"] == "INVALID"
    marker = _metadata(_edge_row(graph, ids["works"])["metadata_json"])[
        MANUAL_INVALIDATION_KEY
    ]
    assert marker["active"] is True
    assert marker["reason"] == MANUAL_REASON_ADMIN
    updated_at = _edge_row(graph, ids["works"])["updated_at"]

    again = client.patch(url, json={"status": "INVALID"}, headers=auth_headers)
    assert again.status_code == 200
    assert _edge_row(graph, ids["works"])["updated_at"] == updated_at

    restore = client.patch(url, json={"status": "ACTIVE"}, headers=auth_headers)
    assert restore.status_code == 200
    assert restore.json()["data"]["status"] == "ACTIVE"
    marker = _metadata(_edge_row(graph, ids["works"])["metadata_json"])[
        MANUAL_INVALIDATION_KEY
    ]
    assert marker["active"] is False
    assert marker["restored_at"]


def test_admin_endpoints_return_404_and_422(graph, client, auth_headers):
    missing_node = client.patch(
        "/api/v1/jkg/nodes/does-not-exist",
        json={"status": "INVALID"},
        headers=auth_headers,
    )
    assert missing_node.status_code == 404
    assert missing_node.json()["error"]["code"] == "jkg_node_not_found"

    missing_edge = client.patch(
        "/api/v1/jkg/edges/does-not-exist",
        json={"status": "INVALID"},
        headers=auth_headers,
    )
    assert missing_edge.status_code == 404
    assert missing_edge.json()["error"]["code"] == "jkg_edge_not_found"

    ids = _seed(graph)
    for payload in ({"status": "DELETED"}, {"status": "active"}, {}):
        response = client.patch(
            f"/api/v1/jkg/edges/{ids['works']}",
            json=payload,
            headers=auth_headers,
        )
        assert response.status_code == 422, (payload, response.text)


def test_admin_patch_requires_token(graph, client):
    ids = _seed(graph)
    node = client.patch(
        f"/api/v1/jkg/nodes/{ids['alice']}", json={"status": "INVALID"}
    )
    edge = client.patch(
        f"/api/v1/jkg/edges/{ids['works']}", json={"status": "INVALID"}
    )
    assert node.status_code == 401
    assert edge.status_code == 401


# ---------------------------------------------------------------------------
# static console shell
# ---------------------------------------------------------------------------
def test_static_shell_is_public_and_serves_no_data(
    graph, client, auth_headers, tmp_path, monkeypatch
):
    import app.api.routes.jkg_admin as jkg_admin

    ids = _seed(graph)
    _insert_memory(graph, _CONTENT_MARKER)
    static_dir = tmp_path / "admin"
    static_dir.mkdir()
    (static_dir / "index.html").write_text(
        "<!doctype html><html><head><title>JKG Admin</title></head>"
        "<body><div id=app></div></body></html>",
        encoding="utf-8",
    )
    (static_dir / "app.js").write_text("export const token = 1;\n", encoding="utf-8")
    (static_dir / "styles.css").write_text("body { margin: 0 }\n", encoding="utf-8")
    monkeypatch.setattr(jkg_admin, "STATIC_DIR", static_dir)

    index = client.get("/jkg-admin")
    assert index.status_code == 200
    assert index.headers["content-type"] == "text/html; charset=utf-8"
    assert index.headers["cache-control"] == "no-store"
    assert index.headers["x-content-type-options"] == "nosniff"
    assert index.headers["content-security-policy"] == _CSP
    assert index.headers["referrer-policy"] == "no-referrer"
    # No token, no memory body, no graph data in the public shell.
    assert "JKG Admin" in index.text
    assert _CONTENT_MARKER not in index.text
    assert ids["alice"] not in index.text
    assert "test-token" not in index.text

    assert client.get("/jkg-admin/").status_code == 200
    script = client.get("/jkg-admin/app.js")
    assert script.status_code == 200
    assert script.headers["content-type"] == "text/javascript; charset=utf-8"
    styles = client.get("/jkg-admin/styles.css")
    assert styles.status_code == 200
    assert styles.headers["content-type"] == "text/css; charset=utf-8"

    # Missing files are a plain-text 404, never a directory listing.
    empty = tmp_path / "empty"
    empty.mkdir()
    monkeypatch.setattr(jkg_admin, "STATIC_DIR", empty)
    for path in ("/jkg-admin", "/jkg-admin/", "/jkg-admin/app.js", "/jkg-admin/styles.css"):
        missing = client.get(path)
        assert missing.status_code == 404, path
        assert missing.text == "Not Found"
        assert missing.headers["content-type"].startswith("text/plain")
        assert missing.headers["x-content-type-options"] == "nosniff"


# ---------------------------------------------------------------------------
# authoritative tables untouched
# ---------------------------------------------------------------------------
def test_admin_writes_leave_memory_tables_unchanged(
    graph, client, auth_headers
):
    ids = _seed(graph)
    _insert_audit(graph, ids["alice_memory"])
    before = _snapshot_memory_tables(graph)
    assert before[0] and before[1]

    node_url = f"/api/v1/jkg/nodes/{ids['alice']}"
    edge_url = f"/api/v1/jkg/edges/{ids['knows']}"
    for response in (
        client.patch(
            node_url, json={"display_name": "Alice Smith"}, headers=auth_headers
        ),
        client.patch(node_url, json={"status": "INVALID"}, headers=auth_headers),
        client.patch(edge_url, json={"status": "INVALID"}, headers=auth_headers),
        client.patch(node_url, json={"status": "ACTIVE"}, headers=auth_headers),
        client.patch(edge_url, json={"status": "ACTIVE"}, headers=auth_headers),
    ):
        assert response.status_code == 200, response.text

    assert _snapshot_memory_tables(graph) == before
