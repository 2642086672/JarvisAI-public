# JarvisAI P1 · JME-5 记忆反思与生命周期管理 · 交付报告

- 项目：`D:\JarvisAI\jme`
- 阶段：JME-5（Memory Reflection & Lifecycle）
- 日期：2026-11-11
- 基线：JME-4（schema v4，196 tests passed）
- 结论：**达到验收标准**（详见第 12 节）

---

## 1. 实际修改文件清单

### 1.1 修改文件（11）

| 文件 | 修改内容 |
| --- | --- |
| `jme/app/api/routes/__init__.py` | 注册 `lifecycle_router` |
| `jme/app/api/routes/hybrid.py` | 新增 `POST /index/reconcile` |
| `jme/app/container.py` | 新增 `lifecycle_service`、`migration_service` 属性 |
| `jme/app/database/migrations.py` | 新增 migration v5 `memory_lifecycle` |
| `jme/app/database/models.py` | 新增 5 个 ORM 模型；`MemoryRecord` 增加 `forgotten_at`/`forget_reason`/`merged_into` |
| `jme/app/main.py` | 注册 lifecycle 路由（在 CRUD 记忆路由之前） |
| `jme/app/repositories/memory_repository.py` | `count_by_vector_status` 增加 `REMOVED` |
| `jme/app/schemas/memory.py` | `MemoryStatus` 增加 `MERGED`；`MemoryResponse` 增加 3 个生命周期字段 |
| `jme/app/services/hybrid_search_service.py` | 新增 `reconcile_vector_state()` |
| `jme/app/services/memory_service.py` | 修复问题 A：非 ACTIVE 状态删除向量后写入 `REMOVED`；禁止泛用接口设置 `MERGED` |
| `jme/tests/test_system_info.py` | 状态集合断言更新为 4 项 |

### 1.2 新增文件（9）

| 文件 | 作用 |
| --- | --- |
| `jme/app/api/routes/lifecycle.py` | JME-5 全部生命周期路由 |
| `jme/app/repositories/lifecycle_repository.py` | 生命周期表 Repository |
| `jme/app/schemas/lifecycle.py` | 生命周期请求/响应模型 |
| `jme/app/services/lifecycle_service.py` | 总结/纠错/合并/有效期/归档/遗忘业务逻辑 |
| `jme/app/services/migration_service.py` | 导入/导出、校验、去重、向量补齐 |
| `jme/app/services/reflection/__init__.py` | 反思引擎导出 |
| `jme/app/services/reflection/engine.py` | LLM 反思引擎 + 本地回退 |
| `jme/app/services/reflection/local.py` | 确定性总结/冲突/合并草稿 |
| `jme/app/services/reflection/prompt.py` | LLM prompt 与 JSON 解析 |
| `jme/tests/test_lifecycle.py` | 27 个生命周期测试 |
| `jme/tests/test_migration.py` | 7 个导入导出测试 |

---

## 2. 新增数据库迁移

`migration version=5, name=memory_lifecycle`，已应用于真实库（真实库启动日志：`1 migration(s) applied`，health `schema_version: 5`）。

新增表：

| 表 | 用途 |
| --- | --- |
| `memory_summaries` | 总结候选/已确认总结（PENDING/CONFIRMED/REJECTED） |
| `memory_corrections` | 冲突双方、判定结果、纠错前后状态 |
| `memory_merges` | 合并组、目标记忆、合并前后内容 |
| `memory_archive_records` | 归档事件流水（原因/时间/前状态/恢复） |
| `memory_lifecycle_reviews` | 有效期复核与延期记录 |

`memory_records` 新增列：`forgotten_at`、`forget_reason`、`merged_into`。

索引：`idx_memory_summaries_status/_type/_memory_type`、`idx_memory_corrections_status/_a/_b`、`idx_memory_merges_status`、`idx_memory_archive_records_memory/_archived_at`、`idx_memory_lifecycle_reviews_memory`。

迁移为纯增量（CREATE TABLE / ALTER TABLE ADD COLUMN），向后兼容 v1–v4，不破坏既有表与触发器。

---

## 3. 新增 API 接口清单

全部需要 API Token（401 未带 token 实测通过）。基础前缀 `/api/v1/memories`。

| 方法 | 路径 | 功能 |
| --- | --- | --- |
| POST | `/summaries` | 生成总结候选（PENDING） |
| GET | `/summaries` | 总结列表（status/type 过滤） |
| GET | `/summaries/{summary_id}` | 总结详情 |
| POST | `/summaries/{summary_id}/review` | 确认/拒绝总结 |
| POST | `/corrections/detect` | 冲突检测（可选 memory_ids/type） |
| GET | `/corrections` | 冲突列表 |
| GET | `/corrections/{correction_id}` | 冲突详情 |
| POST | `/corrections/{correction_id}/resolve` | 判定哪条正确 + 可选修正内容 |
| POST | `/corrections/{correction_id}/reject` | 拒绝冲突 |
| POST | `/merges/preview` | 合并预览（生成 PENDING 合并记录） |
| POST | `/merges/confirm` | 确认合并（可选 merge_id 校验） |
| GET | `/merges` | 合并列表 |
| GET | `/merges/{merge_id}` | 合并详情 |
| POST | `/merges/{merge_id}/reject` | 拒绝合并 |
| GET | `/expiring?days=7` | 即将过期记忆 |
| GET | `/expired` | 已过期记忆 |
| POST | `/{memory_id}/expiry-review` | 复核/延期/归档（REVIEWED/EXTENDED/ARCHIVED） |
| GET | `/{memory_id}/reviews` | 生命周期复核记录 |
| POST | `/{memory_id}/archive` | 归档（原因/来源） |
| POST | `/{memory_id}/restore` | 恢复 |
| GET | `/archive-records` | 归档流水查询 |
| GET | `/forget-preview/{memory_id}` | 遗忘影响范围 |
| GET | `/forget-candidates` | 待遗忘候选（type/query） |
| POST | `/forget` | 确认遗忘（`confirm=true` 强制） |
| GET | `/export` | 完整导出（v5 文档） |
| POST | `/import/preview` | 导入预览（去重/校验） |
| POST | `/import` | 事务导入 |
| POST | `/index/reconcile` | 修复非 ACTIVE 记录的向量状态 |

---

## 4. 各功能实现情况

### JME-5.1 记忆总结与反思
- 支持指定记忆集合、按类别（CATEGORY 需 memory_type）、PROJECT/PROFILE/REFLECTION 类型总结。
- 总结草稿由 ReflectionEngine 生成：配置了 LLM 时走模型（严格 JSON prompt），否则走确定性本地策略。
- 总结始终以 PENDING 落库，可预览、可审核；确认后**新增**一条 REFLECTION 记忆，绝不覆盖原始记忆。
- 原始记忆与来源关系（memory_ids、source_ids）保留在 `memory_summaries`。

### JME-5.2 记忆纠错
- 复用 `core.dedup.is_conflict` 的可解释规则（主题重叠 + 低相似度），LLM 模式可选。
- 记录冲突双方、检测时间、引擎、纠错前后状态（before/after JSON）。
- 用户确认哪一条正确；可选提供修正内容，仅更新被选中的记忆；**失败方记忆保留不删**。
- 未确认时不认定任何一方错误。

### JME-5.3 记忆合并
- 复用 `core.dedup.is_duplicate` 与并查集聚类识别重复/相关记忆。
- 预览生成草稿（PENDING 合并记录），用户确认后执行。
- 执行时**新建**一条合并记忆（ACTIVE、可检索），原记忆状态置为 `MERGED` 并记录 `merged_into`，原内容完整保留、永不删除。
- `merge_id` 与 `memory_ids` 不匹配时拒绝执行（防止半写入合并）。

### JME-5.4 记忆有效期管理
- 复用 `memory_records.expires_at`；提供 `/expiring`、`/expired` 查询（按类别过滤、剩余天数）。
- `expiry-review` 支持 REVIEWED / EXTENDED / ARCHIVED，记录 `memory_lifecycle_reviews`。
- 过期**不等于删除**：过期记忆保持 ACTIVE，不自动删除；PROFILE/PROJECT 等可手动延期。
- 复核与延期写审计（`EXPIRY_*`）。

### JME-5.5 归档管理
- 复用 JME-1 的 ACTIVE↔ARCHIVED 状态机，不新建第二套归档系统。
- 归档原因、时间、前状态、来源写入 `memory_archive_records`；恢复标记 `restored_at/by`。
- 归档/恢复与向量索引同步（归档移除向量并置 REMOVED；恢复重新索引并置 INDEXED）。

### JME-5.6 记忆遗忘
- 按 ID、按类别、按关键词三种方式选择；`forget-preview` 展示影响范围（关联总结/冲突/归档/复核数量、向量状态）。
- 强制 `confirm=true`，否则 422；未提供明确 ID 且选择覆盖全部 ACTIVE 记忆时拒绝（防批量清空）。
- 采用安全软删除：状态 DELETED + `forgotten_at` + `forget_reason`，保留审计（`FORGET`）。
- 同步删除 Qdrant 向量并置 `REMOVED`；检索（FTS/混合）默认只查 ACTIVE，被遗忘记忆不再出现。

### JME-5.7 审计增强
- 新增动作：`SUMMARY_CREATE`、`SUMMARY_CONFIRM`、`SUMMARY_REJECT`、`CORRECTION_DETECT`、`CORRECTION_RESOLVE`、`CORRECTION_REJECT`、`MERGE_PREVIEW`、`MERGE_SOURCE`、`MERGE_CONFIRM`、`EXPIRY_REVIEWED/EXTENDED/ARCHIVED`、`ARCHIVE`、`RESTORE`、`FORGET`、`IMPORT`。
- 每条审计含动作、目标记忆、时间、操作来源（actor）、关联记录（detail_json）。
- 审计不记录 token/密钥（测试断言 `token`、`select ` 不出现）。

### JME-5.8 导入与导出
- 导出 v5 文档：`format`、`schema_version`、`exported_at`、`counts`、`memories`、`sources`、`summaries`、`corrections`、`merges`、`archive_records`、`lifecycle_reviews`。
- 不导出 token、密钥、运行时秘密（实测 `X-API-Token` 不出现）。
- 导入前校验格式/版本/字段；按 ID 与内容相似度识别重复；默认安全跳过。
- 单一事务写入，出错整体回滚，不破坏现有库；不覆盖现有数据库（仅新增/跳过）。
- 导入后对仍为 PENDING 的 ACTIVE 记录补齐向量索引。

---

## 5. 数据安全和事务处理说明

- SQLite 为唯一权威源；Qdrant 为可重建索引。
- 生命周期写操作遵循“单事务提交 + 提交后再同步向量”的既有模式，避免嵌套事务导致 SQLite `database is locked`。
- 归档/遗忘/合并：先事务改 SQLite，再删 Qdrant 点并写 `REMOVED`；恢复：先改 SQLite，再重建向量。
- 导入：所有写入在一个事务内，异常整体回滚；向量补齐在提交后 best-effort 执行。
- 纠错修正内容通过 `MemoryService.update` 走既有审计与 FTS/向量同步路径。
- 密钥处理：ReflectionEngine 在发送外部模型前对 API token / LLM key 做脱敏；导出与审计不含密钥。
- 默认 localhost-only：真实服务监听 `127.0.0.1:8777`（netstat 实测），未开启 LAN/公网。

---

## 6. SQLite/Qdrant 一致性验证结果

### 真实库（在线）
- 迁移后 health：`schema_version: 5`。
- 一致性：`is_consistent=true`，SQLite ACTIVE 32 / Qdrant 32，missing 0，orphans 0。
- 索引状态：32 INDEXED / 0 PENDING / 0 FAILED / 0 REMOVED（ACTIVE 口径）。
- 问题 A 修复：真实库原有 1 条 DELETED 记录 `vector_status=INDEXED`（Qdrant 点已删），执行 `POST /index/reconcile` 后全部非 ACTIVE 记录为 REMOVED（`checked=2, marked_removed=2, deleted_points=0`）。

### 隔离数据副本（HTTP 全流程后）
- 一致性：`is_consistent=true`，SQLite ACTIVE 38 / Qdrant 38，missing 0，orphans 0。
- 索引状态：38 INDEXED / 0 PENDING / 0 FAILED / 0 REMOVED。
- 结论：软删除、归档、恢复、纠错、合并、遗忘后向量状态与检索结果均正确。

---

## 7. 自动化测试结果

- 全量：**230 passed**（基线 196 + 新增 34），0 failed。
- 新增：`tests/test_lifecycle.py` 27 个，`tests/test_migration.py` 7 个。
- 覆盖：总结、纠错、合并、有效期、归档、遗忘、审计、鉴权、问题 A 修复、reconcile、导入导出/去重/孤儿来源/事务拒绝。
- 说明：测试使用临时 SQLite + `:memory:` Qdrant + 确定性 Embedding（项目既有测试基线一致），属于**真实执行**的自动化测试，非 Mock 断言。

---

## 8. 真实 HTTP 验证结果

真实服务（隔离数据副本，端口 8778，deterministic embedding）执行 32 项 HTTP 检查，**32 PASS / 0 FAIL**：

| 项 | 结果 |
| --- | --- |
| 未带 token → 401 | PASS |
| health schema_version=5 | PASS |
| FTS5 检索 | PASS（total=2） |
| 混合检索 | PASS（total=32） |
| 总结创建/列表/拒绝 | PASS（PENDING→REJECTED） |
| 冲突检测/判定 | PASS（RESOLVED） |
| 合并预览/确认 | PASS（CONFIRMED，原记忆 MERGED 且内容保留，合并记忆 ACTIVE） |
| 过期列表/延期 | PASS（EXPIRING→EXTENDED） |
| 归档/归档流水/恢复 | PASS |
| 遗忘预览/未确认 422/确认遗忘 | PASS（DELETED，向量 REMOVED） |
| 导出 v5/无 token | PASS |
| 导入预览/重复跳过/非法拒绝 | PASS（43 条全部跳过） |
| 全流程后一致性 | PASS（38/38，0 missing/orphans） |
| reconcile | PASS（checked=5） |

真实主服务（127.0.0.1:8777）已恢复运行，schema v5，一致性 32/32。

---

## 9. 失败和已知问题

- **无失败测试**。
- 未实现 B（全量索引原子重建）：按任务要求暂不实现；现有 `POST /index/rebuild` 仍为清空重建，存在短暂检索空窗。
- 本地总结器为确定性分组去重，质量弱于 LLM；LLM 路径已实现但**未使用真实付费模型调用验证**（默认不发起外部请求）。
- 生产 FastEmbed（bge-small-zh）下的生命周期向量同步与确定性 Provider 走同一代码路径，未单独跑真实模型验证。
- 无删除总结接口：总结作为审计历史保留（PENDING/REJECTED 不产生额外记忆）。
- 导入对重复 ID 采取跳过，不重映射新 ID。
- `sqlite_status_counts` 仅统计 ACTIVE 记录，REMOVED 计入非 ACTIVE 记录。

---

## 10. 备份路径

- 备份目录：`D:\JarvisAI\jme-backups\JME-5-pre-dev-20261111-112845`
- 内容：源码 tar（107 文件校验和）、一致化 SQLite 备份、Qdrant 向量库、API token、`MANIFEST.json`。
- 完整性验证：107/107 SHA256 校验通过；tar 解压比对 0 差异；备份库 `PRAGMA integrity_check=ok`，schema v4，34 条记忆、40 条审计。
- 备注：JME-5 开发期间仅操作该备份与隔离副本；真实库仅执行了迁移 v5 与 `index/reconcile` 修复。

---

## 11. Git 状态及提交信息

- 检查点提交（JME-4 基线）：`e549b3a chore(JME-4): checkpoint JME-4 baseline before JME-5 development`
- 备份与向量库/模型缓存未纳入版本控制（`jme/.gitignore` 已补充 `data/qdrant/`、`data/models/`）。
- 未执行 `git reset --hard`、`git clean`、`git add .`；仅 `git add jme/`。
- 父仓库其它未提交修改（`app/`、`src/` 等）未触碰。
- 待提交：JME-5 修改与新增文件 + 本报告。

---

## 12. JME-5 是否达到验收标准

| 验收项 | 状态 |
| --- | --- |
| JME-1～JME-4 原有功能保持 | 达到（196 项回归全通过，接口/检索/鉴权未破坏） |
| 新增数据库迁移通过 | 达到（v5 应用于真实库与全新库） |
| 总结功能真实可用 | 达到（HTTP + 27 项测试） |
| 纠错功能真实可用 | 达到 |
| 合并功能真实可用 | 达到 |
| 有效期管理真实可用 | 达到 |
| 归档与恢复正常 | 达到 |
| 遗忘安全可控 | 达到（confirm 强制、软删除、向量同步） |
| 审计信息完整 | 达到（15 类生命周期动作） |
| JSON 导入导出正常 | 达到（校验/预览/去重/事务/向量补齐） |
| SQLite/Qdrant 一致性 | 达到（真实库 32/32；隔离副本 38/38） |
| 软删除/归档/恢复/纠错/合并后向量状态正确 | 达到（REMOVED/INDEXED 实测） |
| FTS5 检索正常 | 达到 |
| 混合检索正常 | 达到 |
| Embedding 降级正常 | 达到（既有测试 + 确定性 Provider） |
| Token 鉴权正常 | 达到（401 实测） |
| 默认 localhost-only | 达到（127.0.0.1:8777 实测） |
| 无密钥泄露 | 达到（导出/审计断言） |
| 自动化测试全部通过 | 达到（230 passed / 0 failed） |

**结论：JME-5 达到验收标准。**

### 区分说明
- 真实运行结果：230 项自动化测试、真实 HTTP 32 项、真实库迁移与一致性、备份完整性校验。
- 确定性/隔离测试：HTTP 全流程在真实数据副本 + deterministic Embedding 上执行（避免污染真实库）。
- 未验证：真实付费 LLM 提供方的总结/冲突/合并质量；生产 FastEmbed 下的生命周期向量同步（同代码路径，未单独跑真实模型）。