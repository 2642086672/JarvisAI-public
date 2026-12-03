"""JKG 规则演化软失效（方向 B）回归：陈旧派生节点可逆地标记 INVALID。

覆盖：
  * 12 类 v1 垃圾节点 + 2 个合法节点：一次 reconcile 后垃圾全部 INVALID，
    合法节点保持 ACTIVE，关联边级联失效；
  * ``dry_run=true`` 只报告不写入；
  * 可逆恢复：节点再次被产出（upsert / ingest）后回到 ACTIVE；
  * 无可评估来源（记忆已遗忘/不存在）不构成“陈旧”证据，只计入 skipped；
  * HTTP 预览/执行接口与 ``/overview`` 的 active/invalid 计数。
"""
from __future__ import annotations

import uuid

import pytest
from sqlalchemy import text

from _fixtures.jkg_schema_factory import create_jkg_schema
from app.core.timeutils import utc_now_iso
from app.jkg.adapter import JkgCompositionAdapter
from app.jkg.schema import JKG_ENABLED_KEY
from app.jkg.service import STALE_NODE_REASON

_INSERT_MEMORY = text(
    "INSERT INTO memory_records("
    "id, memory_type, content, importance, confidence, status, "
    "created_at, updated_at"
    ") VALUES (:id, 'SEMANTIC', :content, 5.0, 0.9, :status, :now, :now)"
)

_UPSERT_SETTING = text(
    "INSERT INTO system_settings(key, value, updated_at) "
    "VALUES (:key, :value, :now) "
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, "
    "updated_at = excluded.updated_at"
)

#: The v1 (jkg-rules/1) garbage derivations documented in
#: JME-AUTO-MEMORY-LOOP-01 §4.1. Under the current rules none of these
#: memories produces a node.
V1_GARBAGE = (
    ("用户", "PERSON"),
    ("省区客服质管、仲裁、理赔、虚假问题件治理、升级工单等工作", "PROJECT"),
    ("用户职业经历:2021-07 至 2022-07 任金华分拨客服工单岗", "PERSON"),
    ("人、梅凯龙品效、庄俊客户服务、庄子建工单与未清仓分单", "PROJECT"),
    ("用户在物流快运行业", "PERSON"),
    ("语音系统整体规划统一放入 JarvisAI 3.0,不", "EVENT"),
    ("热线电话与投诉工单", "PROJECT"),
    ("用户曾提供 11 人团队分工:李瑞英", "PERSON"),
    ("JarvisAI 2.0 当前交付范围", "PROJECT"),
    ("用户在 2025 年 6 月底左右开始一段新关系", "PERSON"),
    ("背景下发展,用户在省区、对方在总部", "PERSON"),
    ("省区客服质管与理赔工作,长期处理", "PROJECT"),
)

#: Legit derivations the current rules still produce.
V1_LEGIT = (
    ("Alice 负责 JarvisAI", "Alice", "PERSON"),
    ("梅凯龙负责 JarvisAI 项目", "梅凯龙", "PERSON"),
)


# ---------------------------------------------------------------------------
# helpers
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


def _node_row(manager, node_id: str):
    with manager.session() as session:
        return session.execute(
            text(
                "SELECT node_id, status, metadata_json FROM jkg_nodes "
                "WHERE node_id=:nid"
            ),
            {"nid": node_id},
        ).mappings().first()


def _edge_status(manager, edge_id: str) -> str:
    with manager.session() as session:
        return str(
            session.execute(
                text("SELECT status FROM jkg_edges WHERE edge_id=:eid"),
                {"eid": edge_id},
            ).scalar()
        )


def _seed_graph(manager):
    """12 garbage nodes + 3 legit nodes + 2 edges. Returns the id bookkeeping."""
    writer = JkgCompositionAdapter(manager).write_service()
    garbage = []
    for name, entity_type in V1_GARBAGE:
        memory_id = _insert_memory(manager, name)
        node = writer.upsert_node(
            entity_type=entity_type,
            name=name,
            source_memory_id=memory_id,
            metadata={"jkg": {"rule_version": "jkg-rules/1"}},
        )
        garbage.append(node["node_id"])

    legit = {}
    for content, name, entity_type in V1_LEGIT:
        memory_id = _insert_memory(manager, content)
        node = writer.upsert_node(
            entity_type=entity_type,
            name=name,
            source_memory_id=memory_id,
            metadata={"jkg": {"rule_version": "jkg-rules/2"}},
        )
        legit[name] = node["node_id"]
    project = writer.upsert_node(
        entity_type="PROJECT",
        name="JarvisAI",
        source_memory_id=_insert_memory(manager, "Alice 负责 JarvisAI"),
        metadata={"jkg": {"rule_version": "jkg-rules/2"}},
    )
    legit["JarvisAI"] = project["node_id"]

    # A legit relation, and a relation that hangs off a garbage node (cascade).
    legit_edge = writer.create_edge(
        subject_id=legit["Alice"],
        predicate="WORKS_ON",
        object_id=legit["JarvisAI"],
        source_memory_ids=[_insert_memory(manager, "Alice 负责 JarvisAI")],
    )
    cascade_edge = writer.create_edge(
        subject_id=garbage[4],  # 用户在物流快运行业
        predicate="KNOWS",
        object_id=legit["Alice"],
        source_memory_ids=[_insert_memory(manager, "用户在物流快运行业")],
    )
    return {
        "garbage": garbage,
        "legit": legit,
        "legit_edge": legit_edge["edge_id"],
        "cascade_edge": cascade_edge["edge_id"],
    }


# ---------------------------------------------------------------------------
# core behaviour
# ---------------------------------------------------------------------------
def test_twelve_v1_garbage_nodes_are_soft_invalidated(graph):
    ids = _seed_graph(graph)
    service = JkgCompositionAdapter(graph).write_service()

    dry = service.reconcile_stale_nodes(dry_run=True)
    assert dry["dry_run"] is True and dry["wrote"] is False
    assert set(dry["nodes_invalidated"]) == set(ids["garbage"])
    assert all(_node_row(graph, node_id)["status"] == "ACTIVE" for node_id in ids["garbage"])
    assert ids["cascade_edge"] in dry["edges_invalidated"]

    applied = service.reconcile_stale_nodes(dry_run=False)
    assert applied["wrote"] is True
    for node_id in ids["garbage"]:
        row = _node_row(graph, node_id)
        assert row["status"] == "INVALID", node_id
        assert STALE_NODE_REASON in str(row["metadata_json"])
    for name, node_id in ids["legit"].items():
        assert _node_row(graph, node_id)["status"] == "ACTIVE", name
    assert _edge_status(graph, ids["legit_edge"]) == "ACTIVE"
    assert _edge_status(graph, ids["cascade_edge"]) == "INVALID"

    # Second pass is idempotent and finds nothing new among ACTIVE nodes.
    again = service.reconcile_stale_nodes(dry_run=False)
    assert again["nodes_invalidated"] == []
    assert again["wrote"] is False


def test_unevaluable_sources_are_skipped_not_invalidated(graph):
    writer = JkgCompositionAdapter(graph).write_service()
    memory_id = _insert_memory(graph, "用户在物流快运行业")
    node = writer.upsert_node(
        entity_type="PERSON",
        name="用户在物流快运行业",
        source_memory_id=memory_id,
    )
    with graph.session() as session:
        session.execute(
            text("UPDATE memory_records SET status='DELETED' WHERE id=:mid"),
            {"mid": memory_id},
        )

    result = writer.reconcile_stale_nodes(dry_run=False)
    assert node["node_id"] not in result["nodes_invalidated"]
    assert result["skipped"]["no_evaluable_source"] >= 1
    assert _node_row(graph, node["node_id"])["status"] == "ACTIVE"


def test_reactivation_via_upsert_restores_active(graph):
    ids = _seed_graph(graph)
    writer = JkgCompositionAdapter(graph).write_service()
    writer.reconcile_stale_nodes(dry_run=False)
    garbage_id = ids["garbage"][4]
    assert _node_row(graph, garbage_id)["status"] == "INVALID"

    # A later upsert that produces the same entity brings it back.
    memory_id = _insert_memory(graph, "用户 在物流快运行业 任职")
    payload = writer.upsert_node(
        entity_type="PERSON",
        name="用户在物流快运行业",
        source_memory_id=memory_id,
    )
    assert payload["node_id"] == garbage_id
    assert payload["status"] == "ACTIVE"
    row = _node_row(graph, garbage_id)
    assert row["status"] == "ACTIVE"
    assert "reactivated_at" in str(row["metadata_json"])

    # reactivate_node is idempotent and reports no change on an ACTIVE node.
    assert writer.reactivate_node(garbage_id) is False


def test_reactivation_via_ingest_restores_active(graph):
    writer = JkgCompositionAdapter(graph).write_service()
    memory_id = _insert_memory(graph, "Alice 负责 JarvisAI")
    node = writer.upsert_node(
        entity_type="PERSON",
        name="Alice",
        source_memory_id=memory_id,
    )
    # Simulate a rule version that produced the node but no longer does.
    writer.reconcile_stale_nodes(
        dry_run=False, extractor=lambda *args, **kwargs: _StubExtraction()
    )
    assert _node_row(graph, node["node_id"])["status"] == "INVALID"

    from app.jkg.ingestor import JkgIngestor

    ingestor = JkgIngestor(graph, adapter=JkgCompositionAdapter(graph))
    outcome = ingestor.ingest_memory(memory_id)
    assert outcome.status == "processed", outcome
    assert _node_row(graph, node["node_id"])["status"] == "ACTIVE"


class _StubExtraction:
    eligible = True
    nodes: tuple = ()
    edges: tuple = ()
    rejections: tuple = ()


# ---------------------------------------------------------------------------
# HTTP + overview counts
# ---------------------------------------------------------------------------
def test_http_preview_then_apply_and_overview_counts(
    graph, client, auth_headers
):
    ids = _seed_graph(graph)
    url = "/api/v1/jkg/sync/reconcile-stale-nodes"

    before = client.get("/api/v1/jkg/overview", headers=auth_headers).json()
    counts_before = before["counts"]
    assert counts_before["nodes"] == 15
    assert counts_before["active_nodes"] == 15
    assert counts_before["invalid_nodes"] == 0

    preview = client.post(url, headers=auth_headers)
    assert preview.status_code == 200, preview.text
    body = preview.json()
    assert body["dry_run"] is True and body["wrote"] is False
    assert len(body["nodes_invalidated"]) == 12

    applied = client.post(url, params={"dry_run": "false"}, headers=auth_headers)
    assert applied.status_code == 200, applied.text
    assert applied.json()["wrote"] is True

    after = client.get("/api/v1/jkg/overview", headers=auth_headers).json()
    counts_after = after["counts"]
    assert counts_after["nodes"] == 15
    assert counts_after["active_nodes"] == 3
    assert counts_after["invalid_nodes"] == 12

    listed = client.get(
        "/api/v1/jkg/nodes",
        params={"status": "INVALID", "page_size": 50},
        headers=auth_headers,
    ).json()
    assert listed["meta"]["total"] == 12
    active = client.get(
        "/api/v1/jkg/nodes",
        params={"status": "ACTIVE", "page_size": 50},
        headers=auth_headers,
    ).json()
    assert active["meta"]["total"] == 3


def test_stale_reconcile_requires_token(client):
    response = client.post("/api/v1/jkg/sync/reconcile-stale-nodes")
    assert response.status_code == 401

# ---------------------------------------------------------------------------
# STAGE2-P1-CLOSURE-01 · P1-01 offset 翻页 / P2-01 边截断保护
# ---------------------------------------------------------------------------
def _create_memory_real(manager, content: str) -> str:
    """真实写入链（search_text 被填充），不用裸 INSERT。"""
    from app.schemas.memory import MemoryCreate, MemoryType
    from app.services.memory_service import MemoryService

    return MemoryService(manager).create(
        MemoryCreate(memory_type=MemoryType.SEMANTIC, content=content)
    ).id


def _seed_healthy_then_stale(manager):
    """3 个健康节点先建 + 1 个陈旧节点后建。

    ``list_nodes`` 按 ``(created_at, node_id)`` 排序，因此陈旧节点落在
    首页（size=3）之外 —— 正是修复前永远不可达的形状。
    """
    writer = JkgCompositionAdapter(manager).write_service()
    healthy = []
    for name in ("Alice", "Bob", "Carol"):
        memory_id = _create_memory_real(manager, f"{name} 负责 JarvisAI")
        healthy.append(
            writer.upsert_node(
                entity_type="PERSON",
                name=name,
                source_memory_id=memory_id,
                metadata={"jkg": {"rule_version": "jkg-rules/2"}},
            )["node_id"]
        )
    stale_memory = _create_memory_real(manager, "用户在物流快运行业")
    stale = writer.upsert_node(
        entity_type="PERSON",
        name="用户在物流快运行业",
        source_memory_id=stale_memory,
        metadata={"jkg": {"rule_version": "jkg-rules/1"}},
    )["node_id"]
    return healthy, stale


def test_stale_node_beyond_first_page_is_reachable_via_offset(graph):
    """P1-01：首页全健康不得让尾部陈旧节点永久不可达。"""
    healthy, stale = _seed_healthy_then_stale(graph)
    service = JkgCompositionAdapter(graph).write_service()

    first = service.reconcile_stale_nodes(dry_run=False, limit=3, offset=0)
    assert first["scanned_nodes"] == 3
    assert first["scanned_total"] == 4
    assert first["truncated"] is True
    assert first["offset"] == 0
    assert first["next_offset"] == 3
    assert first["nodes_invalidated"] == []
    assert _node_row(graph, stale)["status"] == "ACTIVE"

    # 重复同一窗口不产生任何进展（修复前的永久停摆形状）。
    repeat = service.reconcile_stale_nodes(dry_run=False, limit=3, offset=0)
    assert repeat["nodes_invalidated"] == []
    assert repeat["next_offset"] == 3
    assert _node_row(graph, stale)["status"] == "ACTIVE"

    # 沿 next_offset 续扫即命中并软失效尾部陈旧节点。
    second = service.reconcile_stale_nodes(
        dry_run=False, limit=3, offset=first["next_offset"]
    )
    assert second["offset"] == 3
    assert second["scanned_nodes"] == 1
    assert second["truncated"] is False
    assert second["next_offset"] is None
    assert second["nodes_invalidated"] == [stale]
    assert _node_row(graph, stale)["status"] == "INVALID"
    for node_id in healthy:
        assert _node_row(graph, node_id)["status"] == "ACTIVE"


def test_stale_reconcile_offset_keeps_dry_run_read_only(graph):
    """P1-01 不得削弱默认 dry_run 的零写保证。"""
    _, stale = _seed_healthy_then_stale(graph)
    service = JkgCompositionAdapter(graph).write_service()

    preview = service.reconcile_stale_nodes(dry_run=True, limit=3, offset=3)
    assert preview["dry_run"] is True and preview["wrote"] is False
    assert preview["nodes_invalidated"] == [stale]
    assert preview["next_offset"] is None
    assert _node_row(graph, stale)["status"] == "ACTIVE"


def test_stale_reconcile_rejects_negative_offset(graph):
    from app.core.errors import ValidationError

    service = JkgCompositionAdapter(graph).write_service()
    with pytest.raises(ValidationError):
        service.reconcile_stale_nodes(offset=-1)


def test_http_stale_reconcile_accepts_offset(graph, client, auth_headers):
    _, stale = _seed_healthy_then_stale(graph)
    url = "/api/v1/jkg/sync/reconcile-stale-nodes"

    first = client.post(
        url,
        params={"dry_run": "false", "limit": 3, "offset": 0},
        headers=auth_headers,
    )
    assert first.status_code == 200, first.text
    body = first.json()
    assert body["offset"] == 0
    assert body["next_offset"] == 3
    assert body["nodes_invalidated"] == []

    second = client.post(
        url,
        params={"dry_run": "false", "limit": 3, "offset": body["next_offset"]},
        headers=auth_headers,
    )
    assert second.status_code == 200, second.text
    assert second.json()["nodes_invalidated"] == [stale]
    assert second.json()["next_offset"] is None

    bad = client.post(url, params={"offset": -1}, headers=auth_headers)
    assert bad.status_code == 422


def test_high_degree_node_with_truncated_edges_is_skipped_not_invalidated(
    graph, monkeypatch
):
    """P2-01：边页被截断不构成「节点陈旧」的证据。"""
    import app.jkg.service as service_module

    writer = JkgCompositionAdapter(graph).write_service()
    stale_memory = _create_memory_real(graph, "用户在物流快运行业")
    garbage = writer.upsert_node(
        entity_type="PERSON",
        name="用户在物流快运行业",
        source_memory_id=stale_memory,
        metadata={"jkg": {"rule_version": "jkg-rules/1"}},
    )["node_id"]
    for name in ("Alice", "Bob"):
        anchor_memory = _create_memory_real(graph, f"{name} 负责 JarvisAI")
        anchor = writer.upsert_node(
            entity_type="PERSON", name=name, source_memory_id=anchor_memory
        )["node_id"]
        writer.create_edge(
            subject_id=garbage,
            predicate="KNOWS",
            object_id=anchor,
            source_memory_ids=[stale_memory],
        )

    # 正向对照：真实上限下该节点确实被判陈旧，证明下面的跳过来自截断保护。
    control = writer.reconcile_stale_nodes(dry_run=True)
    assert garbage in control["nodes_invalidated"]
    assert control["skipped"]["edges_truncated"] == 0

    # 把边页上限收窄到 1，使 2 条边装不下：必须保守跳过而非按残缺边集失效。
    monkeypatch.setattr(service_module, "_MAX_STALE_EDGES_PER_NODE", 1)
    guarded = writer.reconcile_stale_nodes(dry_run=False)
    assert guarded["skipped"]["edges_truncated"] >= 1
    assert garbage not in guarded["nodes_invalidated"]
    assert _node_row(graph, garbage)["status"] == "ACTIVE"
# ---------------------------------------------------------------------------
# MCE-01B · edges_invalidated 去重
# ---------------------------------------------------------------------------
def test_edges_invalidated_lists_each_edge_once(graph):
    """两个陈旧端点共享同一条边时，报告必须按 edge_id 保序去重。

    级联失效以前按「节点 × 边」拼接，共享边会出现两次，导致
    ``edges_invalidated`` 的长度与实际失效边数不一致（审计按数量对账时会误判）。
    """
    writer = JkgCompositionAdapter(graph).write_service()
    first_memory = _insert_memory(graph, "用户在物流快运行业")
    first = writer.upsert_node(
        entity_type="PERSON",
        name="用户在物流快运行业",
        source_memory_id=first_memory,
    )["node_id"]
    second_memory = _insert_memory(graph, "用户")
    second = writer.upsert_node(
        entity_type="PERSON",
        name="用户",
        source_memory_id=second_memory,
    )["node_id"]
    shared_edge = writer.create_edge(
        subject_id=first,
        predicate="KNOWS",
        object_id=second,
        source_memory_ids=[first_memory],
    )["edge_id"]

    preview = writer.reconcile_stale_nodes(dry_run=True)
    assert {first, second} <= set(preview["nodes_invalidated"])
    assert preview["edges_invalidated"].count(shared_edge) == 1
    assert len(preview["edges_invalidated"]) == len(
        set(preview["edges_invalidated"])
    )

    applied = writer.reconcile_stale_nodes(dry_run=False)
    assert applied["edges_invalidated"] == preview["edges_invalidated"]
    assert applied["edges_invalidated"] == [shared_edge]
    assert _edge_status(graph, shared_edge) == "INVALID"