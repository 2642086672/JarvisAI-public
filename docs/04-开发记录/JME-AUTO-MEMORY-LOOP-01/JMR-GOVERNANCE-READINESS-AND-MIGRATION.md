# JMR × JME × JKG 治理启用条件与迁移方案

- 日期：2026-11-22
- 方向：JME-AUTO-MEMORY-LOOP-01 · D（JMR 自动治理集成）
- 结论：**代码、测试、文档完成；生产开关保持关闭。** 本文是启用前的唯一依据。

## 1. 三个开关的真实语义（方向 D 的分层修复）

| 事实 | 位置 | 含义 | 是否激活门禁 |
|---|---|---|---|
| `system_settings['p1.governance_enabled']` | 数据库 | **表已安装标记**（installer 写入） | **否** |
| `JME_P1_GOVERNANCE_ENABLED` | 环境变量（`Settings` 镜像） | 运行进程的真正激活开关 | **是** |
| `is_active()` / `governance_runtime_active` | 进程内状态 | 连接级写门禁此刻是否生效 | 是（结果） |

历史陷阱：数据库标记为 `1`、报告写“已开启”，但门禁实际未激活。现在
`GET /api/v1/p1/status` 与 `GET /api/v1/jmr/status` 分层暴露：

```json
{
  "p1_schema_installed": true,
  "governance_runtime_active": false,
  "activation_source": "off",
  "p1_settings_schema_flag": "1",
  "settings_schema_flag_meaning": "install_marker_not_activation"
}
```

`activation_source` 取值：`off` / `environment:JME_P1_GOVERNANCE_ENABLED` /
`settings:p1_governance_enabled`（进程以显式 settings 覆盖启动时的唯一剩余路径）。
单一事实来源是 `app/p1_gate.py::activation_source()`。

## 2. 启用条件清单（全部满足才可启用）

1. **Schema**：`GET /api/v1/p1/status → p1_schema_installed=true`；JKG 表已安装
   （`GET /api/v1/jkg/status → state=ready` 或明确 `disabled`）。
2. **顺序**：所有 schema 安装（P1 / JKG / 遗忘相关）必须在激活门禁**之前**完成
   （见 §4 阻塞项 B-1）。
3. **备份**：按 Authority Spec §11 备份 `jme.db` / `-wal` / `-shm` 三件套，离线校验可恢复。
4. **Token 与密钥**：`JME_API_TOKEN`、`.p1_grant_key` 已配置且不入库、不入日志。
5. **成本**：至少配置一个预算维度（如 `JME_JMR_COST_DAILY_BUDGET_CNY`），
   否则 `enforcement=on` 只产生可见性、不产生上限（JMR-06 §19.2）。
6. **自动执行**：保持 `jmr.auto_execute.enabled=false`；如需开启，必须
   `acknowledge_risk=true` + 明确规则集，并接受审计中 `automation_policy` 标注。
7. **回归基线**：干净 worktree 全量后端 0 failed / 0 skipped、P0 门禁 67/67；
   前端 tsc 0 错误。
8. **观察窗口**：启用后先只读观察 `/p1/status`、`/jmr/status`、`/jkg/status`
   与 `P1:*` 审计 24 小时，不启用 worker 自动同步。

## 3. 迁移步骤（建议按顺序、可回滚）

| # | 步骤 | 验证 |
|---|---|---|
| 1 | 停止服务，备份三件套 | 备份文件非空、可离线打开 |
| 2 | 安装 P1 表（`install_p1_schema`） | `p1_schema_installed=true`，`memory_records` 行数不变 |
| 3 | 安装 JKG 表（`upgrade_to_jkg.py`） | `jkg/status → state=ready`（`jkg.enabled` 可仍为 0） |
| 4 | 运行 `reconcile_stale_nodes(dry_run=true)` | 报告仅预览，无写入 |
| 5 | 启动服务（**不设** `JME_P1_GOVERNANCE_ENABLED`） | `/p1/status` 显示 `runtime_active=false`、标记=1 |
| 6 | 设置 `JME_P1_GOVERNANCE_ENABLED=1` 并重启 | `activation_source=environment:...` |
| 7 | 冒烟：JME 写入 / JMR run / JKG tick | 三者 200，`P1:*` 审计可见 |
| 8 | 应用陈旧节点软失效（`dry_run=false`，按需分批） | `/overview` 的 active/invalid 计数符合预期 |

回滚：`JME_P1_GOVERNANCE_ENABLED` 置空并重启即恢复未启用态（表与数据保留）；
物理回滚仅用离线备份恢复，**禁止 DROP TABLE**。

## 4. 临时库兼容性测试结论

`jme/tests/test_governance_readiness.py`（4 例，全部临时库）：

| 场景 | 结果 |
|---|---|
| 表已装、门禁未激活 | 分层字段正确，`/p1/status` 与 `/jmr/status` 一致 |
| 门禁激活（settings 覆盖） | `activation_source=settings:p1_governance_enabled` |
| 激活态：JME 写入 → JMR run → JKG tick → 三端点状态一致 | **全部通过，无阻塞** |
| 激活态：绕过服务的裸 SQL 写 `memory_records` | 被 `UnauthorizedWriteError` 拒绝（符合预期） |
| 激活态：新建引用 `memory_records` 的表 | **被拒绝 —— 阻塞项 B-1** |

### 阻塞项与风险

- **B-1（阻塞，已用测试钉死）**：连接级门禁把“提及 `memory_records` 且非纯读”的
  语句一律视为写，因此 `CREATE TABLE ... REFERENCES memory_records(id)` 在门禁
  激活后被拒。任何“先启用治理、再装 schema”的顺序都会失败。
  缓解：严格执行 §3 顺序（先装表、后启用）。彻底修复（把纯 DDL 排除出门禁）
  需要安全专项审查，本次未改。
- **B-2（观察）**：JMR 自动执行一旦开启即 `automatic_execution_authorized=true`，
  `/jmr/status` 会如实反映；建议首个观察窗保持关闭。
- **B-3（既有）**：`JME_JMR_COST_GLOBAL_BUDGET_CNY` 在容器路径仍被
  `JME_LLM_BUDGET_CNY` 遮蔽（JMR-06 §19.1 已记录）。
- **B-4（既有）**：JKG worker 自动同步与 JEA `auto_merge/auto_expire` 的 A-1/C-1
  缺陷已在本轮修复并有回归，但生产启用仍建议独立观察一轮。

## 5. 本轮不改动

- 未修改 `jme/app/database/migrations.py`（Schema 仍 v6、零 DDL）。
- 未写入生产 `jme/data/jme.db`，未重启 8777 服务，未读取任何密钥文件。
- 未开启任何生产开关（`governance_active` 保持关闭）。