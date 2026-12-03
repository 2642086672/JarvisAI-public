# JKG-INT-05 · 生产部署与历史建图执行报告

- 日期：2026-11-21
- 范围：把 `9e1520a`（JKG-INT-05 代码）部署到生产 JME `8777`，并用生产历史记忆执行一次完整建图
- 结论：部署完成；171 条可建图记忆已扫描，新增 12 节点 / 6 关系 / 6 来源；权威记忆未变

## 1. 部署前状态

| 项目 | 值 |
|---|---|
| 生产 JME 监听 | `0.0.0.0:8777`，PID 20664（父 12760） |
| 数据库 | `D:\JarvisAI\jme\data\jme.db`，schema v6 |
| 权威记忆 | 183 条 |
| 审计记录 | 468 条 |
| JKG | `enabled=true`、`state=ready`，0 节点 / 0 关系 / 0 来源 |
| JMR | `governance_active=false`，PENDING 0 |
| 旧代码 | `99b4143`（JKG-INT-04 完成后的提交） |

## 2. 备份

- 目录：`D:\JarvisAI\jme-backups\jkg-prod-int05-20261121`
- 文件：`jme-before-int05.db`
- 方式：停止 JME 后使用 `scripts/backup_db.py`（SQLite 一致性备份）
- SHA-256：`644427263F693122A00BF97E01AB1922C2EB276A37D584FEA0F923C9EEBCD180`
- 备份校验：`integrity=ok`，schema v6，183 条记忆 / 468 条审计
- 回滚：停止当前 JME，恢复该备份到 `jme\data\jme.db`，再启动旧提交 `99b4143` 对应的代码

## 3. 部署

1. 停止监听 8777 的旧进程（20664）及其父进程（12760）。
2. 使用新代码启动 `python -m app`，监听 `0.0.0.0:8777`。
3. 环境：`JME_DATA_DIR=D:\JarvisAI\jme\data`、`JME_ALLOW_REMOTE=1`、
   `JME_PORT=8777`、`JME_CORS_ORIGINS=*`、`FASTEMBED_CACHE_PATH=D:\JarvisAI\jme\data\models`。
   未启用 `JME_LAN_TEST`，因此没有暴露 `/api-test`。
4. 新进程：父 21320，监听子进程 17252；日志
   `jme\data\jme-prod-int05.out.log` / `jme-prod-int05.err.log`。
5. 健康检查：`/health` 返回 ok，`schema_version=6`；JKG status `ready`；preview
   `eligible_memories=171`、`p1_available=true`、图仍为 0。

## 4. 生产历史建图

任务：

- `task_id`：`jkg-init-554c1a7bb33f4f53a11a613bfd69de0f`
- `mode=full`，`batch_size=20`
- 创建：`2026-11-21T06:49:57.479372+00:00`
- 开始：`2026-11-21T06:49:57.593964+00:00`
- 完成：`2026-11-21T06:49:58.670130+00:00`

结果：

| 计数 | 值 |
|---|---|
| `total` / `scanned` | 171 / 171 |
| `processed` | 6 |
| `skipped` | 165 |
| `governance_rejected` | 11 |
| `failed` | 0 |
| `nodes_added` | 12 |
| `edges_added` | 6 |
| `sources_added` | 6 |
| `nodes_matched` | 0 |
| `percent` / `phase` | 100 / `completed` |
| 状态 | `COMPLETED` |
| `failures` | `[]` |

建图后：

- `GET /api/v1/jkg/overview`：**12 节点 / 6 关系 / 6 来源**，
  `valid_edges=6`、`invalid_edges=0`、无孤立关系。
- 图内容来自真实生产记忆；实体名包含“用户”“省区客服质管、仲裁、理赔……”等，
  部分名字偏句子化，属于当前窄规则的质量边界。
- 任务收尾执行了 `reconcile` + 游标回退到 `snapshot_at` + tick；没有遗漏窗口。
- 随后一次 `POST /sync/tick`：`entries_read=0`、`wrote=true`、四个 ingest 计数均为 0。

## 5. 数据安全复核

| 项目 | 部署前 | 部署后 |
|---|---|---|
| `memory_records` | 183 | **183** |
| `memory_audit_logs` | 468 | **468** |
| `jkg_nodes` | 0 | **12** |
| `jkg_edges` | 0 | **6** |
| `jkg_edge_sources` | 0 | **6** |
| `JKG_INIT` 任务 | 0 | **1**（COMPLETED） |
| JMR `governance_active` | false | **false** |
| JMR PENDING | 0 | **0** |

结论：生产权威记忆和审计记录未变；只新增了 JKG 派生图和一条初始化任务记录。
JMR 治理没有开启，也没有产生或关闭任何 proposal。

## 6. 前端

- Metro 仍在 `8081` 运行（PID 18652）。
- 手机端 Expo Go 刷新后即可看到“从历史记忆建图”区块；当前生产已有图，
  预览会显示 12 节点 / 6 关系 / 6 来源。
- 后续新增/修改/遗忘记忆由 `POST /sync/tick` 增量抽取；目前没有后台定时器，
  需要现有同步触发链路或手动 tick。
- 前端未在本轮真机上点按验证；代码已通过 `tsc`、856 个 Jest 用例和 iOS bundle 导出。

## 7. 回滚

1. 停止当前 8777 进程（父 21320 / 子 17252）。
2. 将 `jme-backups\jkg-prod-int05-20261121\jme-before-int05.db` 复制回
   `jme\data\jme.db`（同时清理 `-wal` / `-shm`）。
3. 检出旧提交 `99b4143`（或在旧代码目录启动），用原生产环境变量启动 `python -m app`。
4. 健康检查通过后恢复手机访问。

## 8. 风险与后续

- **规则覆盖率**：171 条中只有 6 条产出事实；生产图只有 12 个节点。若需要更丰富的图，
  应单独立项扩展规则并做质量评估，不应放宽治理过滤。
- **进程管理**：本次是手动 `Start-Process` 启动，没有注册 Windows 服务/计划任务；
  机器重启后需要重新启动。
- **无后台 tick**：JKG 增量依赖调用 `POST /sync/tick` 的现有链路；没有常驻 worker。
- **无租约**：如果初始化进程崩溃，任务会停在 RUNNING，需要人工 pause/cancel/retry。
- **沙箱副本**：`jme-backups\jkg-device-test-20261121` 仍是测试数据副本，8778 已停止；
  可另行清理。

## 9. 证据文件

- 备份：`D:\JarvisAI\jme-backups\jkg-prod-int05-20261121\jme-before-int05.db`
- 任务 id：同目录 `init-task-id.txt`
- 任务最终 payload：同目录 `init-task-final.json`
- 生产日志：`D:\JarvisAI\jme\data\jme-prod-int05.out.log` / `.err.log`
