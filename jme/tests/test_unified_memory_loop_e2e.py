"""统一记忆闭环端到端测试（方向 F）：JME → JKG → MCE → 自动治理 → 遗忘。

设计约束（任务书 §5）：

* **全部临时库**（共享 ``manager`` fixture），零生产数据、零生产开关；
* **核心链路零 mock**：真实 ``MemoryService`` 写入（含 FTS/向量索引）、真实
  ``JkgLifecycleSync.tick()``、真实 ``POST /api/v1/mce/resolve``、真实
  ``auto_merge`` / ``auto_expire``、真实两步遗忘；
* 方向 E 的 Token Budget / JKG 1 跳注入 / 遗忘传播**只在** ``app/mce/`` 实现，
  本文件只验证它们与 JME/JKG 协同，不在 ``memory_context_service`` 重复实现。

覆盖的闭环：

    真实写入项目记忆与决策 → 审批入 JME 权威库 → JKG 自动建图（大批量无停摆）
    → MCE 跨会话恢复项目状态并带出 1 跳关系 → auto_merge / auto_expire
    → 退役记忆不得以 ACTIVE 复活 → 真实两步遗忘 → 再 tick / resolve
    → 记忆、JKG 边与 MCE 注入同步清除。
"""
from __future__ import annotations

from app.core.timeutils import utc_now_iso
from app.jkg.adapter import JkgCompositionAdapter
from app.jkg.schema import JKG_ENABLED_KEY
from app.schemas.memory import MemoryCreate, MemoryType, MemoryUpdate
from app.services.memory_service import MemoryService
from sqlalchemy import text

from _fixtures.jkg_schema_factory import create_jkg_schema

MCE_URL = "/api/v1/mce/resolve"
HYBRID_URL = "/api/v1/memories/hybrid-search"

_PROJECT = "jarvisai"


# ---------------------------------------------------------------------------
# helpers
# ---------------------------------------------------------------------------
def _enable_jkg(manager) -> None:
    create_jkg_schema(manager)
    with manager.session() as session:
        session.execute(
            text(
                "INSERT INTO system_settings(key, value, updated_at) "
                "VALUES (:k, '1', :n) "
                "ON CONFLICT(key) DO UPDATE SET value='1', updated_at=:n"
            ),
            {"k": JKG_ENABLED_KEY, "n": utc_now_iso()},
        )


def _create(
    container,
    content: str,
    *,
    memory_type: MemoryType = MemoryType.PROJECT,
    metadata=None,
    expires_at=None,
):
    return container.memory_service.create(
        MemoryCreate(
            memory_type=memory_type,
            content=content,
            metadata=metadata,
            expires_at=expires_at,
        )
    )


def _decision(container, content: str, *, key: str, status: str = "CONFIRMED"):
    return _create(
        container,
        content,
        metadata={
            "project_id": _PROJECT,
            "context_kind": "decision",
            "decision_key": key,
            "decision_status": status,
        },
    )


def _resolve(client, headers, *, query: str = "继续推进项目") -> dict:
    resp = client.post(
        MCE_URL,
        json={"query": query, "project_id": _PROJECT, "include_jkg": True},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    return resp.json()


def _hybrid_active_ids(client, headers, query: str) -> set:
    resp = client.get(
        HYBRID_URL,
        params={"q": query, "status": "ACTIVE", "page_size": 50},
        headers=headers,
    )
    assert resp.status_code == 200, resp.text
    # HybridSearchResponse: {"data": [...], "meta": {...}}
    return {item["memory_id"] for item in resp.json()["data"]}


def _edge_statuses(manager) -> dict:
    with manager.session() as session:
        rows = session.execute(
            text("SELECT edge_id, status FROM jkg_edges")
        ).all()
    return {str(row[0]): str(row[1]) for row in rows}


def _node_status(manager, name: str) -> str:
    with manager.session() as session:
        return str(
            session.execute(
                text("SELECT status FROM jkg_nodes WHERE name=:n"),
                {"n": name},
            ).scalar()
        )


# ---------------------------------------------------------------------------
# 1. real writes → graph, large batch does not stall the lifecycle cursor
# ---------------------------------------------------------------------------
def test_graph_build_from_real_writes_survives_a_large_audit_batch(
    app, manager, auth_headers
):
    container = app.state.container
    _enable_jkg(manager)
    project_memory = _create(
        container,
        "Alice 负责 JarvisAI",
        metadata={"project_id": _PROJECT},
    )
    # Volumetric real writes: 260 audit rows from ONE memory, so the first tick
    # claims a full page (200) and the remainder must be consumed by later ticks
    # without the 60s-overlap cursor ever stalling (A-1).
    bulk = MemoryService(manager)  # real DB + audit writes, no vector backend
    for index in range(260):
        bulk.update(
            project_memory.id,
            MemoryUpdate(content=f"Alice 负责 JarvisAI（第 {index} 次修订）"),
        )

    lifecycle = container.jkg_lifecycle
    first = lifecycle.tick(limit=200)
    assert first["state"] == "ready"
    assert first["entries_read"] == 200
    assert first["wrote"] is True

    second = lifecycle.tick(limit=200)
    assert second["entries_read"] >= 60
    cursor = second["cursor_after"]
    with manager.session() as session:
        last = session.execute(
            text(
                "SELECT created_at, id FROM memory_audit_logs "
                "ORDER BY created_at DESC, id DESC LIMIT 1"
            )
        ).first()
    assert cursor == {"created_at": str(last[0]), "id": str(last[1])}, (
        "第二次 tick 的游标必须推进到 feed 的最后一行（A-1）"
    )

    # A third tick re-reads the 60s overlap window (all rows are inside it) but
    # the cursor stays at the feed tail: no stall, no skipped row.
    third = lifecycle.tick(limit=200)
    assert third["cursor_after"] == cursor

    # The real write produced the graph without a manual upsert.
    assert _node_status(manager, "Alice") == "ACTIVE"


# ---------------------------------------------------------------------------
# 2. MCE restores project state and carries a JKG one-hop relation
# ---------------------------------------------------------------------------
def test_mce_restores_project_state_with_jkg_one_hop(app, manager, client, auth_headers):
    container = app.state.container
    _enable_jkg(manager)
    _create(
        container,
        "[project:jarvisai] 当前阶段：统一记忆闭环",
        metadata={"project_id": _PROJECT, "context_kind": "stage"},
    )
    decision = _decision(
        container, "[project:jarvisai] 决策：JME 是唯一权威记忆库", key="authority"
    )
    _create(
        container,
        "[project:jarvisai] 未解决风险：长会话可能超出模型窗口",
        metadata={"project_id": _PROJECT, "context_kind": "risk"},
    )
    people = _create(
        container,
        "Alice 负责 JarvisAI",
        # A project-context item, so MCE starts its 1-hop scan from its node.
        metadata={"project_id": _PROJECT, "context_kind": "completed"},
    )
    container.jkg_lifecycle.tick()

    body = _resolve(client, auth_headers)
    project = body["project_context"]
    assert project["project_id"] == _PROJECT
    assert decision.id in [
        item["memory_id"] for item in project["confirmed_decisions"]
    ]
    assert any("唯一权威" in item for item in [body["rendered_context"]])
    assert project["jkg_enriched"] is True, project["jkg_state"]
    related = project["related_knowledge"]
    assert related, "MCE 必须带出 JKG 1 跳关系"
    assert any(item["predicate"] == "WORKS_ON" for item in related)
    assert "Alice" in body["rendered_context"]
    assert people.id  # the relation's source memory is a real project memory


# ---------------------------------------------------------------------------
# 3. auto_merge / auto_expire: retired rows never resurface as ACTIVE
# ---------------------------------------------------------------------------
def test_auto_governance_retirement_never_resurrects_memories(
    app, manager, client, auth_headers
):
    container = app.state.container
    _enable_jkg(manager)
    first = _create(container, "用户长期使用 Vim 编辑器")
    second = _create(container, "用户长期使用 Vim 编辑器。")
    expired = _create(
        container,
        "用户临时使用 Trial 版本",
        expires_at="2020-01-01T00:00:00+00:00",
    )
    container.jkg_lifecycle.tick()

    merged = container.auto_memory_service.auto_merge()
    assert merged["status"] == "MERGED"
    assert merged["merged"], merged
    retired_merge_ids = {
        memory_id
        for item in merged["merged"]
        for memory_id in item["memory_ids"]
    }
    assert {first.id, second.id} <= retired_merge_ids

    expired_result = container.auto_memory_service.auto_expire()
    assert expired_result["archived"] == 1

    # C-1: neither the merged sources nor the expired row may reappear as ACTIVE.
    active_ids = _hybrid_active_ids(client, auth_headers, "Vim")
    assert not (retired_merge_ids & active_ids), active_ids
    assert expired.id not in _hybrid_active_ids(client, auth_headers, "Trial")

    with manager.session() as session:
        statuses = dict(
            session.execute(
                text("SELECT id, status FROM memory_records WHERE id IN (:a, :b, :c)"),
                {"a": first.id, "b": second.id, "c": expired.id},
            ).all()
        )
    assert statuses[expired.id] == "ARCHIVED"
    assert statuses[first.id] == "MERGED"
    assert statuses[second.id] == "MERGED"


# ---------------------------------------------------------------------------
# 4. two-step forget propagates to graph and MCE in the same closure
# ---------------------------------------------------------------------------
def test_two_step_forget_clears_memory_graph_and_mce_injection(
    app, manager, client, auth_headers, approved_forget
):
    container = app.state.container
    _enable_jkg(manager)
    decision = _decision(
        container, "[project:jarvisai] 决策：采用方案 A", key="plan"
    )
    people = _create(
        container,
        "Alice 负责 JarvisAI",
        metadata={"project_id": _PROJECT, "context_kind": "completed"},
    )
    container.jkg_lifecycle.tick()

    before = _resolve(client, auth_headers)
    assert decision.id in [
        item["memory_id"] for item in before["project_context"]["confirmed_decisions"]
    ]
    assert any(
        item["predicate"] == "WORKS_ON"
        for item in before["project_context"]["related_knowledge"]
    )

    approved_forget.forget(decision.id, reason="loop e2e forget decision")
    approved_forget.forget(people.id, reason="loop e2e forget person")
    forget_tick = container.jkg_lifecycle.tick()
    assert forget_tick["state"] == "ready"

    after = _resolve(client, auth_headers)
    assert decision.id not in [
        item["memory_id"] for item in after["project_context"]["confirmed_decisions"]
    ]
    assert "采用方案 A" not in after["rendered_context"]
    assert not after["project_context"]["related_knowledge"], (
        "遗忘后 JKG 1 跳关系不得再注入"
    )
    assert not any(status == "ACTIVE" for status in _edge_statuses(manager).values())
    assert decision.id not in _hybrid_active_ids(client, auth_headers, "方案 A")