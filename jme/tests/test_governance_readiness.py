"""方向 D：P1 治理启用性的分层事实 + JMR/JME/JKG 协同兼容性（临时库）。

本文件只做两件事：

1. 证明“表已装”与“门禁已激活”在 HTTP 上被**分层**暴露，运营不能再把
   ``p1.governance_enabled=1`` 误读为门禁生效；
2. 在临时库里真实开启治理（``p1_governance_enabled=True`` + enforce），跑一遍
   JME 写入 → JMR 任务 → JKG 生命周期同步，记录是否有阻塞项。

不触碰生产库、不启动 daemon、不改生产开关。
"""
from __future__ import annotations

from dataclasses import replace

import pytest
from fastapi.testclient import TestClient
from sqlalchemy import text

from _fixtures.jkg_schema_factory import create_jkg_schema
from app.core.timeutils import utc_now_iso
from app.governance import deactivate_governance
from app.governance.schema import install_p1_schema
from app.main import create_app
from app.p1_gate import is_active

_UPSERT_SETTING = text(
    "INSERT INTO system_settings(key, value, updated_at) "
    "VALUES (:key, :value, :now) "
    "ON CONFLICT(key) DO UPDATE SET value = excluded.value, "
    "updated_at = excluded.updated_at"
)


# ---------------------------------------------------------------------------
# layering: installed schema != active gate
# ---------------------------------------------------------------------------
def test_status_distinguishes_schema_install_from_runtime_activation(
    client, auth_headers, manager, monkeypatch
):
    monkeypatch.delenv("JME_P1_GOVERNANCE_ENABLED", raising=False)
    before = client.get("/api/v1/p1/status", headers=auth_headers).json()
    assert before["governance_enabled"] is False
    assert before["gate_active"] is False
    assert before["p1_schema_installed"] is False
    assert before["governance_runtime_active"] is False
    assert before["activation_source"] == "off"
    assert before["settings_schema_flag"] is None
    assert (
        before["settings_schema_flag_meaning"] == "install_marker_not_activation"
    )

    # 安装 P1 表：标记行变成 1，但门禁依然没有激活——这正是被混淆的两件事。
    install_p1_schema(manager)
    after = client.get("/api/v1/p1/status", headers=auth_headers).json()
    assert after["p1_schema_installed"] is True
    assert after["settings_schema_flag"] == "1"
    assert after["governance_runtime_active"] is False
    assert after["gate_active"] is False
    assert after["activation_source"] == "off"

    # /jmr/status 必须报告同一组分层事实。
    jmr = client.get("/api/v1/jmr/status", headers=auth_headers).json()
    assert jmr["p1_schema_installed"] is True
    assert jmr["p1_settings_schema_flag"] == "1"
    assert jmr["governance_runtime_active"] is False
    assert jmr["governance_active"] is False
    assert jmr["activation_source"] == "off"


def test_status_names_the_activation_switch_when_gate_is_active(
    governed_client
):
    client, headers, _manager = governed_client
    body = client.get("/api/v1/p1/status", headers=headers).json()
    assert body["p1_schema_installed"] is True
    assert body["governance_runtime_active"] is True
    assert body["activation_source"] == "settings:p1_governance_enabled"

    jmr = client.get("/api/v1/jmr/status", headers=headers).json()
    assert jmr["governance_runtime_active"] is True
    assert jmr["governance_active"] is True
    assert jmr["activation_source"] == "settings:p1_governance_enabled"


# ---------------------------------------------------------------------------
# compatibility chain under an ACTIVE gate (temp DB only)
# ---------------------------------------------------------------------------
@pytest.fixture()
def governed_client(manager, settings, auth_headers):
    """P1 + JKG tables first, THEN activate the gate (documented order)."""
    install_p1_schema(manager)
    create_jkg_schema(manager)
    enabled = replace(settings, p1_governance_enabled=True)
    application = create_app(enabled, manager=manager)
    try:
        with TestClient(application) as client:
            yield client, auth_headers, manager
    finally:
        deactivate_governance()


def _seed_duplicates(client, headers) -> None:
    """Seed the duplicate pair through the GOVERNED write path.

    With the gate active, a raw SQL insert into ``memory_records`` is refused
    (asserted later in this test); seeding through the service boundary is the
    only authorised way to create authoritative memories.
    """
    for content in (
        "Bifrost 网关采用 PostgreSQL 主从架构",
        "Bifrost 网关采用 PostgreSQL 主从架构，并计划 Q3 迁移到 TiDB",
    ):
        created = client.post(
            "/api/v1/memories",
            json={"memory_type": "PROJECT", "content": content},
            headers=headers,
        )
        assert created.status_code == 201, created.text


def test_active_gate_keeps_jme_write_jmr_run_and_jkg_tick_working(
    governed_client
):
    client, headers, manager = governed_client
    assert is_active() is True
    with manager.session() as session:
        session.execute(
            _UPSERT_SETTING,
            {"key": "jkg.enabled", "value": "1", "now": utc_now_iso()},
        )

    # 1. JME 权威写入门禁生效：普通写入仍通过服务边界放行。
    created = client.post(
        "/api/v1/memories",
        json={"memory_type": "PROJECT", "content": "治理启用态下的真实记忆"},
        headers=headers,
    )
    assert created.status_code == 201, created.text

    # 2. JMR 任务在门禁生效时完成（派生表写入不受 ORM 门禁影响）。
    _seed_duplicates(client, headers)
    run = client.post(
        "/api/v1/jmr/runs",
        json={"task_id": "T-GOV-READY", "run_id": "R-GOV-READY"},
        headers=headers,
    )
    assert run.status_code == 200, run.text
    assert run.json()["data"]["status"] == "SUCCEEDED"

    # 3. JKG 生命周期同步在门禁生效时正常推进游标。
    tick = client.post(
        "/api/v1/jkg/sync/tick", params={"limit": 50}, headers=headers
    )
    assert tick.status_code == 200, tick.text
    body = tick.json()
    assert body["state"] == "ready"
    assert body["wrote"] is True
    assert body["entries_read"] >= 1

    # 4. 三个模块的只读状态在同一进程内一致。
    p1 = client.get("/api/v1/p1/status", headers=headers).json()
    jmr = client.get("/api/v1/jmr/status", headers=headers).json()
    jkg = client.get("/api/v1/jkg/status", headers=headers).json()
    assert p1["governance_runtime_active"] is True
    assert jmr["governance_runtime_active"] is True
    assert jkg["state"] == "ready"
    assert p1["orm_gate"]["active"] is True

    # 5. 受门禁保护的写入无法绕过：绕过服务层的裸 SQL 写入被拒绝。
    from app.p1_gate import UnauthorizedWriteError

    with pytest.raises(UnauthorizedWriteError):
        with manager.session() as session:
            session.execute(
                text(
                    "INSERT INTO memory_records(id, memory_type, content, "
                    "importance, confidence, status, created_at, updated_at) "
                    "VALUES ('M-GOV-BYPASS','SEMANTIC','raw bypass',5.0,0.5,"
                    "'ACTIVE','2026-01-01T00:00:00+00:00',"
                    "'2026-01-01T00:00:00+00:00')"
                )
            )


# ---------------------------------------------------------------------------
# documented constraint: schema installation must precede activation
# ---------------------------------------------------------------------------
def test_schema_install_after_activation_is_refused_by_the_gate(
    governed_client
):
    """已知阻塞项（如实钉死）：门禁激活后，引用 memory_records 的 schema DDL 被拒。

    连接级门禁把“提及受保护表且非纯读”的语句一律视为写。`CREATE TABLE ...
    REFERENCES memory_records(id)` 因此也被拦截。正确顺序是先装 schema、后激活
    门禁（见 JMR-GOVERNANCE-READINESS-AND-MIGRATION.md §3）。
    """
    from app.p1_gate import UnauthorizedWriteError

    _client, _headers, manager = governed_client
    with pytest.raises(UnauthorizedWriteError):
        with manager.session() as session:
            session.execute(
                text(
                    "CREATE TABLE IF NOT EXISTS probe_derived ("
                    "id TEXT PRIMARY KEY, memory_id TEXT NOT NULL "
                    "REFERENCES memory_records(id) ON DELETE CASCADE)"
                )
            )