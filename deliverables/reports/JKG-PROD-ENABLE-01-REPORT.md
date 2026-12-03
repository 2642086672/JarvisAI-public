# 生产 JKG 安装与开启记录（JKG-PROD-ENABLE-01）

> **日期**：2026-11-21（GMT+8）
> **项目**：`D:\JarvisAI`
> **授权**：负责人在对话中确认“只安装并开启生产 JKG（推荐）”，不包含记忆回填。
> **结论**：生产库已安装 JKG Schema（3 张表，12 条 DDL），`jkg.enabled=1`，JME 已重启；`/api/v1/jkg/status` 为 `ready`。生产图当前为空（0 节点 / 0 关系），因为“记忆 → JKG”的抽取/回填 worker 尚未实现，按设计属于后续 JKG-EXTRACTION-01 范围。

---

## 1. 操作前状态（只读核对）

| 项 | 值 |
|---|---|
| `schema_migrations` | `1,2,3,4,5,6` |
| `memory_records` | 183 |
| `jkg_*` 表 | 不存在 |
| `system_settings['jkg.*']` | 不存在 |
| `p1_tasks` / `p1_task_events` | 2 / 6 |
| JMR PENDING | 0 |
| JMR `governance_active` | false |
| 生产 JME | `8777`，运行中 |

核对通过后才执行写入；未发现与预期不符的状态。

## 2. 停机与备份

- 先停止生产 JME（PID 15756 / 6336），只保留沙箱 `8778`；确认 `8777` 释放。
- 安装器自动创建一致性备份：

```text
D:\JarvisAI\jme-backups\jkg-prod-install-20261121\jme-pre-jkg-20261121T040152506273Z.db
SHA-256: e8f5d4898e52ab0119c120ab40f9ea841a93ab0566ddd7bb33a32e0dd7d6144b
```

同时生成 manifest JSON。

## 3. 安装命令与结果

```powershell
D:\JarvisAI\jme\.venv\Scripts\python.exe `
  D:\JarvisAI\jme\scripts\upgrade_to_jkg.py `
  --db D:\JarvisAI\jme\data\jme.db `
  --mode install `
  --backup-dir D:\JarvisAI\jme-backups\jkg-prod-install-20261121 `
  --allow-real-database `
  --approval-ref "owner-chat-2026-11-21-jkg-prod-install"
```

| 结果字段 | 值 |
|---|---|
| `status` | `INSTALLED` |
| `state_before` | `ABSENT` |
| `state_after` | `INSTALLED` |
| `statements_executed` | `12` |
| `jkg_schema_version` | `1` |
| `error_code` | `null` |
| 事务 | 单事务提交；失败回滚 |
| 安装后 JME 指纹 | 与安装前完全一致（`memory_records` 183 行，SHA-256 `37534d61…bf63`；外键违规 0） |

安装器写入的三张表：

- `jkg_nodes`
- `jkg_edges`
- `jkg_edge_sources`

以及 9 个显式索引和 `system_settings['jkg.schema_version']='1'`。

## 4. 开启开关

通过 `SystemRepository`（非直接 SQL）写入：

```text
system_settings['jkg.enabled'] = '1'
```

操作前该 key 不存在；没有覆盖任何已有值。

## 5. 重启与验证

生产 JME 以 `JME_ALLOW_REMOTE=1`、`JME_HOST=0.0.0.0`、`JME_PORT=8777` 重启（未设置 `JME_JKG_ENABLED`，由数据库开关行决定）。

| 检查 | 结果 |
|---|---|
| `GET /health` | 200，`schema_version=6` |
| `GET /api/v1/jkg/status` | 200，`enabled=true`、`enabled_source=setting`、`state=ready`、`usable=true` |
| `GET /api/v1/jkg/overview` | 200，`counts={nodes:0,edges:0,sources:0,invalidated_sources:0}` |
| `GET /api/v1/jkg/nodes` | 200，`data=[]`、`total=0` |
| `GET /api/v1/jmr/status` | 200，`governance_active=false`、`p1_schema_installed=true` |
| `GET /api/v1/jmr/proposals?status=PENDING` | 200，`total=0` |
| `memory_records` | 183（未变） |
| 无 Token 访问 JKG | 401（鉴权仍开启） |

## 6. 当前生产 JKG 的实际表现

生产 UI 现在会从“知识图谱未启用”变为 **“暂无知识节点”**：

- Overview 节点 0、关系 0、来源 0；
- 节点/关系列表为空；
- 页面文案会提示“知识节点会在记忆同步后出现”。

需要特别说明：**目前没有“记忆 → JKG 图”的自动抽取/回填 worker**。`JKG-INT-04` 的 `sync/tick` 与 `sync/reconcile` 只维护已存在来源的有效性，不会为新记忆创建节点或关系。设计文档把抽取/回填列为后续 **JKG-EXTRACTION-01**，且“生产回填需另行授权”。

因此本次严格按授权范围执行：

- 未向生产图写入任何合成节点/关系；
- 未运行生产回填；
- 未修改任何 `memory_records`、候选、提案或审计记录。

## 7. 回滚与停用

不需要恢复备份即可停用：

1. 通过 `SystemRepository` 把 `jkg.enabled` 设为 `0`；
2. 重启 JME。

JKG 路由会回到 `state=disabled`，三张表保留但不会被读取。只有在结构异常等极端情况下才建议从第 2 节备份恢复；不要直接 DROP 表。

## 8. 后续建议

1. 生产先保持“已安装、已开启、空图”状态，验证 App 显示“暂无知识节点”是否符合预期；
2. 如需真实图数据，单独立项 **JKG-EXTRACTION-01**，先做干跑报告，由负责人审核抽取范围、实体/关系类型与名称质量，再授权生产回填；
3. 现有规则实测只覆盖 171 条记忆中的 6 条（约 12 个节点、6 条关系），且部分名称偏长/偏句子化，回填前应评估是否需要改进规则；
4. 沙箱 `8778` 继续保留合成数据，可用于 UI 演示与回归，不影响生产。

## 9. 变更清单

| 项 | 变更 |
|---|---|
| 生产库结构 | 新增 `jkg_nodes` / `jkg_edges` / `jkg_edge_sources` 及索引；`schema_migrations` 仍为 1..6 |
| 生产库配置 | 新增 `jkg.enabled=1`、`jkg.schema_version=1` |
| 权威记忆/候选/提案 | **未修改** |
| 代码 | **未修改** |
| Git | 未 commit / push |
| 备份 | `jme-backups/jkg-prod-install-20261121/`（含 SHA-256 manifest） |
| 服务 | 生产 JME 已重启并监听 `0.0.0.0:8777` |
