# JarvisAI 2.0 · 主 Agent 架构决策台账（内部汇编素材）

> 本文件是主 Agent（项目总架构师）亲自核实与设计的中间产物，供五份最终报告与独立架构审查（Agent E）使用。
> 标签口径：`[源码证据]` 带 文件路径:行号；`[实测结果]` 为本次真实命令/读取输出；`[项目文档]` 为仓库内既有文档；`[架构建议]` 为设计提案、未实现；`[未验证]` 为尚未取证；`[风险]` 为需人工决策的问题。
> 本次为只读研究阶段，未修改任何生产代码、数据库、环境变量或 Git 状态。

---

## 1. 当前仓库核实（主 Agent 亲自执行，2026-11-12）

### 1.1 Git 与工作区

- `[实测结果]` `git branch --show-current` → `main`；`git log -8 --oneline` 最近四条：
  `bd3361b (HEAD -> main) feat(JME-5): memory reflection and lifecycle management`、
  `e549b3a chore(JME-4): checkpoint JME-4 baseline before JME-5 development`、
  `bb6c72a feat(T1.4): complete SQLite local persistence`、
  `2c221af T1.4: baseline before SQLite persistence`。
- `[实测结果]` `git status --short` 显示 40+ 个已修改/已删除条目，覆盖 `jme/app/**`、`src/**`、`app/**`、`scripts/**`，以及 `D  JarvisAI.zip`、`D  jme/data/jme-server.err`。HEAD 停在 JME-5，但工作区包含 JME-6 与安全治理批次的未提交改动。
- `[风险]` 研究基线不稳定：不能把 HEAD 提交当作当前系统状态，也不能把历史报告当作当前代码事实。任何后续开发必须先确定基线（提交或明确冻结工作区），该决策属于用户。

### 1.2 文档与代码不一致

- `[项目文档]` `README.md:30-32` 写「P0：文档完成……代码尚未开始」；`README.md:3` 写「无自建服务端」。
- `[项目文档]` `docs/spec/01-项目总体架构设计.md:13` 写「V1.0 不做：……向量检索、工具调用与智能体」；`docs/spec/01-项目总体架构设计.md:92` 写「明确不引入：……向量数据库、大型 AI 框架」；`docs/spec/01-项目总体架构设计.md:26` 写「12 张业务表」。
- `[源码证据]` `jme/app/config.py:69-70` 中 `host: str = "127.0.0.1"` / `port: int = 8777`；`jme/app/config.py:97-101` 中 `qdrant_collection`、`embedding_provider`、`embedding_dimension` 等向量配置。
- `[源码证据]` `jme/app/main.py:77-124` 挂载了 8 组 FastAPI 路由（`health`、`lan_test`、`memories`、`sources`、`extraction`、`lifecycle`、`hybrid`、`system`、`embedding`）。
- `[风险]` V1.0.1 权威规格与当前实现存在方向性冲突：规格禁止向量库/智能体，代码已有 Qdrant 与反思引擎。三大模块设计必须先由用户裁定「规格是否升版」，否则后续工作建立在互相矛盾的两份权威文件上。

### 1.3 双端并存（最重要的架构事实）

- `[源码证据]` App 侧：`src/features/jme/JmeSettingsSection.tsx:64` 默认地址 `http://127.0.0.1:8777`；`src/features/jme/JmeSettingsSection.tsx:46` 声明「JME 是本机独立记忆服务，Token 只写入 iOS Keychain」；`src/stores/chatStore.ts:472` 注释「JME-6：异步触发记忆提取，不阻塞 UI」；`src/stores/jmeStore.ts:14` 引用 `@/services/jme/jmeProvider`。
- `[源码证据]` JME 侧：`jme/app/services/vector_store.py:4` 写明使用 qdrant-client 的嵌入式文件存储（`data/qdrant`）或内存模式；`jme/app/services/vector_store.py:79-83` 分别 `QdrantClient(":memory:")` 与 `QdrantClient(path=...)`。
- `[实测结果]` `jme/app/database/migrations.py:104-106`、`:146-148` 分别创建 `memory_records_fts` 与 `memory_records_fts_zh` 两张 FTS5 虚表；`jme/app/config.py:102` `hybrid_rrf_k: int = 60` 表明混合检索用 RRF。
- `[源码证据]` `jme/app/services/hybrid_search_service.py:3` 说明并行/串行执行 FTS5 关键词与 Qdrant 语义检索；`:314-330` 实现 SQLite 与 Qdrant 索引一致性比对（missing / orphans）。
- `[风险]` **存在两套记忆相关持久化底座**：App 的 `expo-sqlite`（V1.0.1 规格 `docs/spec/01-项目总体架构设计.md:41`）与 JME 的独立 SQLite + FTS5 + Qdrant。任务书禁止「引入第二套完整记忆系统」，但第二套已客观存在。三大模块不能各自再选边，必须先由用户明确「哪一侧是记忆权威数据源」。本台账默认以 JME 为记忆权威底座（因任务书以 JME 为约束中心），并把 App 侧定位为客户端/展示层，此默认需用户确认。

### 1.4 JME 可直接复用的能力（避免重复建设）

| 能力 | 证据 | JMR/JPA/JKG 可承接点 |
|---|---|---|
| 审核流（候选 → 批准 → 正式记忆） | `[源码证据]` `jme/app/services/approval_service.py:94-116` `ApprovalService.review`；`:48-55` 状态常量；`:1-17` 原子事务与 UNKNOWN 恢复说明 | 统一写入网关、建议与执行分离、L4 授权 |
| 崩溃恢复 | `[源码证据]` `jme/app/services/approval_service.py:118-130` `recover_unknown` | 后台任务失败恢复范式 |
| 内容指纹与授权声明 | `[源码证据]` `jme/app/services/approval_service.py:62-69` `_decode_grants`；`:84-92` HMAC `content_fingerprint`；`jme/app/database/models.py:139` `required_grants_json` | L4/L5 授权检查、幂等 |
| ORM 写入安全门 | `[源码证据]` `jme/app/database/models.py:20-49` `_scan_persisted_text` / `_register_write_gate`；`:249-250` 对 `MemoryRecord`、`MemoryCandidate` 注册 | 原始记忆保护：任何新调用者绕不过 flush 前检查 |
| 反思引擎 | `[源码证据]` `jme/app/services/reflection/engine.py:103-152` `summarize`、`:155-192` `detect_conflicts`、`:195-238` `suggest_merge`；`:83-100` 预算门禁与记账 | JMR 的总结/冲突/合并流程不必重写 |
| 脱敏与本地回退 | `[源码证据]` `jme/app/services/reflection/engine.py:1-6` 文档串、`:13` `redact`；`:141-152` local 兜底 | 数据不出本机的默认策略 |
| 预算 | `[源码证据]` `jme/app/config.py:85-87` `llm_budget_cny` / `llm_price_in` / `llm_price_out`；`jme/app/services/reflection/engine.py:83-100` | CostGovernor 基座 |
| 默认关闭自动写入 | `[源码证据]` `jme/app/config.py:89-92` `auto_save_enabled: bool = False`，注释明确「旧的置信度自动批准路径已完全移除」 | 后台反思/主动执行默认 OFF 的既有约定 |
| 生命周期与已有建议表 | `[源码证据]` `jme/app/database/models.py:158-198` `MemorySummary`（PENDING/confirmed/rejected）、`MemoryCorrection`（`chosen_memory_id` 可空）、`MemoryMerge`（PENDING）、`:218-244` 归档/复核 | JMR proposal 直接落这些表，不新建第二套建议体系 |
| 审计日志 | `[源码证据]` `jme/app/database/models.py:147-155` `MemoryAuditLog`；`jme/app/api/routes/memories.py:127` `/{memory_id}/audit-logs` | AuditBus 基座 |
| 混合检索与索引修复 | `[源码证据]` `jme/app/api/routes/hybrid.py:23-68` `/hybrid-search`、`/index/status`、`/index/rebuild`、`/index/consistency`、`/index/reconcile` | JKG 图谱分支的融合点与重建范式 |
| 导入导出 | `[源码证据]` `jme/app/api/routes/lifecycle.py:377-392` `/export`、`/import/preview`、`/import` | 图谱 rebuild 的 dry-run 范式 |

### 1.5 现有 API 清单（统一接口规范必须沿用其风格）

- `[实测结果]` `jme/app/api/routes/*.py` 使用 `APIRouter(tags=[...])` + `response_model=DataEnvelope[T] / ListEnvelope[T]`，路径前缀由 `jme/app/main.py:89-124` 统一挂载。
- `[实测结果]` 关键端点：`/extract`、`/candidates`、`/candidates/{id}/approve`、`/candidates/{id}/reject`、`/approval/recover`（extraction.py:39-209）；`/summaries`、`/corrections/detect`、`/corrections/{id}/resolve`、`/merges/preview`、`/merges/confirm`、`/expiring`、`/forget`、`/export`、`/import`（lifecycle.py:49-392）；`/hybrid-search`、`/index/rebuild`（hybrid.py）；`GET/POST/PATCH/DELETE /memories`、`/{id}/audit-logs`（memories.py:37-166）。
- `[架构建议]` JKG/JMR/JPA 新接口一律沿用 `DataEnvelope` / `ListEnvelope` 封装、只读 GET 与写操作 POST 分离、所有写操作带 `run_id` 幂等键；不再为凑示例接口清单新增无调用方的接口。

### 1.6 本地核查 Agent 复核补充（`_research/JME-Current-State.md`，355 行）

- `[实测结果]` 迁移为 v1..v6、`code_version=6`（`jme/app/database/migrations.py:47-490`、`:656`），共 **20 张正式表**（不是 12 张）：v1 `system_settings` / `memory_sources` / `memory_records` / `memory_audit_logs` / `schema_migrations`；v3 `memory_candidates`；v4 `vector_index_meta`；v5 `memory_summaries` / `memory_corrections` / `memory_merges` / `memory_archive_records` / `memory_lifecycle_reviews`；v6 `block_events` / `extraction_events` / `approval_events` / `grants` / `device_registry` / `pairing_codes` / `memory_rejections` / `secret_key_versions`。
- `[源码证据]` **迁移全量阻断**：`apply_pending` / `initialize` / `rollback_v6` / `initialize_database` 均抛 `MigrationBlocked`（`migrations.py:728-753`）；`jme/app/init_db.py:7-20` `sys.exit(2)`；`jme/app/main.py:30-53` `create_app` 不建连接。当前数据库服务处于 fail-closed，P0 未放行前不可用。生产库实际版本 `[未验证]`。
- `[源码证据]` 混合检索是**加权 RRF** `w_fts/(k+fts_rank)+w_vec/(k+vec_rank)`（`jme/app/services/hybrid_search_service.py:158-164`），`k=60`（`jme/app/config.py:102-105`）；Qdrant 为嵌入式本地文件（`jme/app/services/vector_store.py:76-98`、`jme/app/container.py:29-39`），向量命中须回查 SQLite（`hybrid_search_service.py:135-185`）。
- `[源码证据]` 提取绝不直接建正式记忆（`jme/app/services/extraction/engine.py:1-9`、`:624-632`）；唯一写入口 `ApprovalService.review`（`jme/app/services/approval_service.py:247-372`）；`uq_memory_records_candidate` + `source_candidate_id`（`migrations.py:340-343`）、`uq_approval_success`、HMAC `content_fingerprint` + `decision_version` 双重校验保证不覆盖；`authorization_verification_result` 恒为 `NOT_VERIFIED`。
- `[实测结果]` P0 未验收：003-C 未落地（`grants` / `device_registry` 表已建，但 `approval_service.py:190-194` 拒绝全部 `SENSITIVE_PII` 候选，`AUTH_PASSED` 永不发出）；`migrations.py:731` 阻断前仍有只读 Schema 检视；`initial_import.py:40-42,63-68` 的 `run_import(dry_run=True)` 仍写 `memory_sources`；`scratch_check.py` / `scratch_probe.py` 可直连生产库；`/health` 未认证连库；v5 副本独立验证、一致性备份、事务性 DDL 等硬前置未完成。
- `[实测结果]` `jme/.venv/Scripts/python.exe -m pytest --collect-only -q` → EXIT=0、29 个测试文件、**342 个用例（仅收集未执行）**；全局 `python` 同命令 EXIT=4、`ModuleNotFoundError: No module named 'fastapi'`、0 用例。主 Agent 另做纯内存 `ast.parse`：`jme/app` 74 个 Python 文件、语法错误 0。
- `[实测结果]` `git status --short` 复核为 185 行（44 ` M` + 139 `??` + 2 `D `），仓库仅 4 次提交；`jme/README.md` 是 JME-1 旧文档（「no vector database in this stage」），`deliverables/DELIVERY.md` 全文无 JME-1~6 字样，均不能当事实依据。
- `[风险]` **对架构的影响**：P1「统一基座」的任何测试在当前 fail-closed 状态下都跑不起来；必须把「P0 放行 + 授权解除 `MigrationBlocked`」写进 P0 阶段验收标准（已补入 `JarvisAI-2.0-Implementation-Roadmap.md`）。

---

## 2. 总体架构主张

**一底座、三侧车、一网关、一总线。** `[架构建议]`

```
唯一事实底座  = JME 原始记忆（SQLite memory_records + 审核流 + 审计），保持不变
三个侧车模块  = JKG / JMR / JPA，各自独立 schema 前缀 jkg_ / jmr_ / jpa_，可单独停用、单独重建
单一写入网关  = JME 统一写入层（扩展 ApprovalService / MemoryService），是唯一能改 memory_records 的入口
单一授权层    = AuthorizationGate（复用 required_grants_json + server actor + 审批状态机）
单一审计总线  = AuditBus（memory_audit_logs + 各模块 run 表）
单一成本治理  = CostGovernor（复用 services/llm/budget.py + 任务级预算、冷却、熔断）
```

### 2.1 硬边界

| 主体 | 读 | 产生建议 | 写派生表 | 写原始记忆 | 授权 | 审计 |
|---|---|---|---|---|---|---|
| JKG | JME 只读投影 | 实体/关系抽取结果 | `jkg_*` | 禁止 | 图谱重建需授权 | 每次 run 记 AuditBus |
| JMR | JME 原始记忆 + JKG 图谱（只读） | proposal（总结/冲突/合并/经验） | `jmr_*` + 现有 summaries/corrections/merges | 禁止 | 建议落地需走统一网关 | 每次 run 全字段记录 |
| JPA | JKG 图谱 + JMR 总结 + 任务状态（只读） | 建议/执行计划 | `jpa_*` | 禁止；执行结果只能进 `memory_candidates` | L4 显式、L5 白名单预授权 | 任务与执行双记录 |
| JME 网关 | 全部 | — | — | **唯一写入方** | 统一判定 | 统一落账 |

- `[架构建议]` 模块对 JME 原始表使用只读 DB 连接或只读视图；`assert_writable` 保留在 ORM 层作为最后一道门（`jme/app/database/models.py:20-49`）。
- `[架构建议]` 所有派生数据可丢弃重建；原始记忆不可变（append-only + 版本 + 归档）。这使 JKG 的 `rebuild_graph()` 与 JMR 的重跑不会破坏事实源。
- `[架构建议]` **不引入新数据库**：JKG 用 SQLite 关系表实现属性图，图遍历用递归 CTE 并限制最大深度（默认 3），热点路径用闭包表/物化路径；Neo4j/FalkorDB 等需独立服务，与「个人自用、本地优先」及任务书约束冲突。是否最终放弃图数据库，列为人工决策项。

---

## 3. JKG 知识图谱设计

### 3.1 数据模型（均为 `[架构建议]`）

- 节点 `jkg_nodes`：`node_id` PK、`entity_type` 枚举、`canonical_name`、`canonical_key`（`normalize(type, name, scope)`，UNIQUE）、`aliases_json`、`attributes_json`、`confidence`、`status`、`created_at`、`updated_at`、`graph_version`、`embedding_ref`（可选，指向已有 Qdrant point，不新建向量库）。
- 别名 `jkg_node_aliases`：`alias`、`alias_norm`、`node_id`、`source_memory_id`、`confirmed_by`（NULL 表示机器候选，不自动合并）。
- 事实即带时间属性的边 `jkg_facts`：`fact_id` PK、`subject_id`、`predicate`、`object_id` / `object_literal`、`valid_from` / `valid_to`（**事实有效时间**）、`recorded_at` / `recorded_by`（**系统记录时间，写入后不可变**）、`invalidated_at` / `invalidated_by` / `replaced_by_fact_id`（历史事实保留，不物理删除）、`status`（ACTIVE / SUPERSEDED / CONFLICT / REJECTED）、`confidence`、`graph_version`。
- 关系谓词枚举：WORKS_AT、KNOWS、LOCATED_IN、PARTICIPATED_IN、RELATED_TO、HAS_PREFERENCE、HAS_GOAL、CAUSED_BY、REPLACED_BY、DERIVED_FROM。
- 实体类型枚举：Person、Organization、Location、Event、Project、Concept、Preference、Goal、Task、Experience。
- Episode `jkg_episodes`：`episode_id`、`source_memory_id` / `conversation_id`、`occurred_at`、`ingested_at`、`content_hash`、`extraction_engine`、`model`、`token_in` / `token_out` / `cost_cny`、`run_id`。
- 来源关联 `jkg_fact_sources`：`fact_id`、`memory_id`（**指向原始 JME 记忆，必填**）、`episode_id`、``char_span`、`extraction_run_id`、`confidence`。
- 版本 `jkg_graph_versions`：`version`、`from_version`、`created_at`、`reason`、`fact_count`、`rebuild_from`、`checksum`。
- 冲突 `jkg_fact_conflicts`：与现有 `memory_corrections`（`chosen_memory_id` 可空）对齐，只标记不自动裁决。

### 3.2 十条重点问题的解法

1. 实体唯一性：`canonical_key` UNIQUE + 事务化 upsert。
2. 同名消歧：别名表 + 类型 + 属性向量相似度 + 上下文窗口 + `confirmed_by` 人工确认；低于阈值只生成候选，不自动合并。
3. 时间关系：`valid_from/valid_to` 与 `recorded_at` 双轨；任何查询可带 `as_of` 时间切片。
4. 历史事实保留：更新 = 旧事实 `SUPERSEDED` + `replaced_by_fact_id` 指向新事实，禁止 UPDATE 覆盖原行。
5. 新旧事实冲突：同 subject+predicate 且时间区间重叠且值不同 → 两条并存并写 `CONFLICT`，等待 JMR/JME 审核，不自动删除。
6. 来源追溯：每条 ACTIVE fact 至少一条 `jkg_fact_sources.memory_id`；`trace_source()` 返回原始记忆 ID + 片段 + episode + run。
7. 增量更新：以 `jkg_episodes.source_memory_id` watermark 增量抽取，`run_id` 幂等；不扫描全库。
8. 与向量检索融合：在现有 `HybridSearchService` 的 RRF 融合层（`jme/app/config.py:102` `hybrid_rrf_k=60`）增加可选 graph 分支，权重默认 0（关闭），可配置；不改动 FTS5/Qdrant 本体。
9. 查询性能：递归 CTE 深度上限 3 + `predicate`/`valid_from`/`status` 复合索引 + 热点闭包表；复杂度标注：k 跳遍历约 O(平均度^k)，故必须限深度并对高度数节点设扇出上限。
10. 一致性：单事务写 facts/sources/versions；定时校验「ACTIVE fact 必有源」「无孤儿节点」「fact 数与 episode 覆盖」，提供 `/jkg/consistency` 与 `rebuild` dry-run。

### 3.3 接口（`[架构建议]`，沿用现有 DataEnvelope 风格，不为示例清单硬凑）

| 任务书示例 | 建议落点 | 说明 |
|---|---|---|
| extract_entities / extract_relations | `POST /jkg/extract`（一次 run 同时产出实体与关系，带 `run_id` 幂等） | 合并为一个接口，减少两次 LLM 调用 |
| resolve_entity | `POST /jkg/resolve` | 返回候选 + `needs_confirmation` |
| add_fact / update_fact / invalidate_fact | `POST /jkg/facts`、`POST /jkg/facts/{id}/supersede`、`POST /jkg/facts/{id}/invalidate` | update 语义改为「新增替代事实」，保留历史 |
| query_graph | `GET /jkg/query?as_of=&depth=&type=&predicate=` | 深度上限可配置 |
| trace_source | `GET /jkg/facts/{id}/trace` | 必须能回到 `memory_records.id` |
| rebuild_graph | `POST /jkg/rebuild/preview`（dry-run 差异报告）→ `POST /jkg/rebuild`（需授权） | 复用 `/index/rebuild` 与 `/import/preview` 的既有范式 |
| — | `GET /jkg/consistency` | 一致性体检 |

---

## 4. JMR 自主反思与记忆整理设计

### 4.1 十二步流程映射（`[架构建议]`）

| # | 流程 | 落点 / 现有能力 |
|---|---|---|
| 1 | 发现新增记忆 | `jmr_runs.watermark` + 只读查询 `memory_records.created_at/id` 增量 |
| 2 | 判断重要性 | 复用 `importance` / `confidence` 字段（`models.py:78-79`）+ 衰减函数 |
| 3 | 聚合相关记忆 | FTS5 + Qdrant 混合检索（现有 `/hybrid-search`） |
| 4 | 识别重复 | 复用 `core/dedup.py` 与 `content_fingerprint` |
| 5 | 发现事实冲突 | `ReflectionEngine.detect_conflicts`（`engine.py:155-192`）→ `memory_corrections` |
| 6 | 提取稳定事实 | 新增：跨时间一致且高置信的事实 → JKG `add_fact` 建议 |
| 7 | 提炼阶段性经验 | `ReflectionEngine.summarize`（`engine.py:103-152`）→ `memory_summaries` |
| 8 | 更新知识图谱 | **只经 JKG 接口产生建议，不直接写 `jkg_*`** |
| 9 | 生成阶段总结 | `memory_summaries`，status=PENDING |
| 10 | 形成记忆更新建议 | 统一 `jmr_proposals`（含 before/after、src_memory_ids_json） |
| 11 | 进入审核授权 | 复用 `ApprovalService` 与 `required_grants_json` |
| 12 | 记录执行结果 | `jmr_runs` + `memory_audit_logs` |

### 4.2 触发与增量

- `[架构建议]` 三类触发：① 事件触发（新增正式记忆 / 候选审批完成）② 定时（默认关闭，可配每日一次空闲窗口）③ sleep-time 语义落地为「空闲窗口 + 预算门禁 + 串行批次」，**不是常驻自主 Agent**；是否在开源项目里存在可直接复用的 sleep-time 实现，以 Agent B 源码核查结论为准，未取证前写 `[未验证]`。
- `[架构建议]` 增量：watermark + 批次上限（默认 50 条/批）+ 单次 token 上限（复用 `llm_max_tokens=800`，`config.py:84`）+ 幂等 `run_id`；禁止全量扫描。

### 4.3 四道安全机制

1. **原始记忆保护**：JMR 连接对 `memory_records` 只有 SELECT；`assert_writable` 作为 ORM 最后防线；任何 proposal 不携带 UPDATE 语句。
2. **建议与执行分离**：状态机 `PENDING → APPROVED → APPLIED / REJECTED / EXPIRED`，`APPLIED` 只由 JME 网关在单事务内完成并记 before/after（对齐 `approval_service.py:1-17`）。
3. **冲突保护**：`memory_corrections.chosen_memory_id` 为空时禁止自动解决（`models.py:189` 可空）；JKG `CONFLICT` 事实禁止下游据此执行。
4. **审计保护**：`jmr_runs` 字段固定为 `run_id`、`model`、`engine`、`input_range_json`（min/max id、时间窗、条数）、`output_hash`、`proposal_count`、`result`、`created_at`、`finished_at`、`token_in`、`token_out`、`cost_cny`、`failure_reason`；任务书要求的 9 项全部覆盖。
5. **成本保护**：频率上限、批次上限、token 上限、模型白名单（默认 local）、日/月预算（复用 `llm_budget_cny`）、熔断后降级到 local 引擎（`engine.py:138-152` 已有 LLM 失败回退）。

### 4.4 接口（`[架构建议]`）

`POST /jmr/collect`（collect_pending_memories，返回 watermark 与条数）、`POST /jmr/runs`（reflect_memories，触发一次 run）、`GET /jmr/runs/{id}`、`POST /jmr/duplicates/detect`、`POST /jmr/conflicts/detect`、`POST /jmr/experience/summarize`、`GET /jmr/proposals`、`POST /jmr/proposals/{id}/approve`、`POST /jmr/proposals/{id}/reject`。
> 任务书示例里的 `generate_memory_proposals` 由 `POST /jmr/runs` 内部产出，不单独开接口；`approve/reject` 复用现有 `/candidates/{id}/approve`、`/summaries/{id}/review`、`/corrections/{id}/resolve` 的语义，新增统一 proposal 视图而非第二套审批链。

---

## 5. JPA 主动智能设计

### 5.1 L0–L5 权限矩阵（`[架构建议]`）

| 级别 | 行为 | 允许的数据与动作 | 授权要求 |
|---|---|---|---|
| L0 | 被动响应 | 正常对话 | 无 |
| L1 | 主动分析 | 只读授权信息（记忆、图谱、任务状态） | 默认关闭，需用户开启；只读连接 |
| L2 | 主动建议 | 生成建议卡片，不执行任何写操作 | 冷却 + 每日上限 |
| L3 | 主动准备 | 生成任务草稿与执行计划，落 `jpa_tasks` DRAFT | 不触发外部副作用 |
| L4 | 授权后执行 | 单次、逐任务显式授权后才调用工具 | `AuthorizationGate` + `required_grants_json` + `server actor` |
| L5 | 受限自动执行 | 仅限用户预先登记的白名单低风险任务（本地提醒、本地查询、本地草稿） | 白名单 + 预算 + 可随时取消；禁止外部写入/发消息/删除/付款 |

### 5.2 任务模型

- `[架构建议]` `jpa_tasks`：`task_id`、`level`、`trigger_type`（heartbeat / cron / event / prediction）、`trigger_spec_json`、`dedupe_key`（UNIQUE）、`priority`、`status`、`cooldown_until`、`paused_at` / `resume_at` / `cancelled_at`、`authorized_by` / `authorized_at`、`max_retries` / `retry_count`、`last_error`、`generation`、`origin_run_id`、`created_at`。
- `[架构建议]` `jpa_events`：`event_id`、`type`、`payload_json`、`occurred_at`、`consumed_at`；不引入消息队列，事件表 + 串行消费即可。
- `[架构建议]` `jpa_execution_results`：`execution_id`、`task_id`、`status`、`result_json`、`side_effect_ref`、`memory_candidate_id`、`token/cost`、`error`、`finished_at`。
- 状态机：`DRAFT → SCHEDULED → PREPARED → AWAITING_AUTHORIZATION → EXECUTING → SUCCEEDED / FAILED / CANCELLED`，任意状态可 `PAUSED`（恢复回原状态），取消在下一个安全点生效；有外部副作用的执行必须带幂等键与补偿记录。

### 5.3 十条机制的落点

Heartbeat（低频串行轮询，默认间隔可配且默认关闭）、定时任务（cron 表达式白名单）、事件驱动（事件表 + 消费水位）、任务状态监控（状态机 + 超时）、未完成任务识别（查询 SCHEDULED/EXECUTING 超时记录）、需求预测与机会识别（读 JKG 图谱 + JMR 总结，只产出 L2 建议）、主动提醒（冷却 + 每日上限 + dedupe_key）、主动建议（L2）、工具执行（仅 L4/L5，经统一网关）、结果跟踪与闭环（执行结果 → `memory_candidates` → 审核 → `memory_records` → 新事件）。

- `[架构建议]` 优先级：P0 用户显式请求 > P1 未完成任务 > P2 到期提醒 > P3 需求预测 > P4 机会识别；同优先级按 `cooldown_until` 与创建时间排序。
- `[架构建议]` 防重复打扰：`dedupe_key` UNIQUE + `cooldown_until` + 每日主动触达上限（默认 3）+ 用户静默时段。
- `[架构建议]` 失败重试：指数退避、`max_retries`（默认 3）、终止条件（连续失败 / 预算耗尽 / 用户取消 / 授权过期）；与 `ApprovalService.recover_unknown` 的 UNKNOWN 恢复范式一致。
- `[架构建议]` 用户可查看/暂停/取消/审计：`GET /jpa/tasks`、`POST /jpa/tasks/{id}/pause|resume|cancel`、`GET /jpa/tasks/{id}/executions`；L4/L5 执行前必须能展示「谁发起、读什么、改什么、花多少钱」。

### 5.4 接口（`[架构建议]`）

`POST /jpa/events`（register_event）、`POST /jpa/evaluate`（evaluate_proactive_action，纯计算、不写外部）、`POST /jpa/tasks`（create_task）、`POST /jpa/tasks/{id}/schedule`、`/pause`、`/resume`、`/cancel`、`POST /jpa/tasks/{id}/authorize`、`POST /jpa/tasks/{id}/execute`（execute_authorized_task）、`POST /jpa/executions/{id}/result`（record_execution_result）、`GET /jpa/tasks`、`GET /jpa/tasks/{id}/executions`。

---

## 6. 统一认知闭环与防传播

```mermaid
flowchart LR
  U[用户 / App] -->|对话、审批、授权| G[JME 统一写入网关]
  G -->|审核通过| M[(JME 原始记忆<br/>memory_records)]
  M -->|只读投影| K[JKG 知识图谱<br/>jkg_*]
  M -->|只读投影| R[JMR 反思<br/>jmr_*]
  K -->|结构化事实| R
  K -->|事实与关系| P[JPA 主动智能<br/>jpa_*]
  R -->|总结 / 冲突 / 建议| P
  P -->|L2 建议| U
  P -->|L4/L5 授权后执行| G
  R -->|proposal| G
  K -->|add_fact 建议| G
  G -->|新候选 → 审核| M
  M -.->|新事件（仅审批通过）| R
  M -.->|新事件（仅审批通过）| P
  A[AuditBus] -.记录.-> K
  A -.记录.-> R
  A -.记录.-> P
  C[CostGovernor] -.门禁.-> K
  C -.门禁.-> R
  C -.门禁.-> P
```

- `[架构建议]` 读：三个模块都只读 JME 原始记忆；写派生表各自独立；写原始记忆只有网关。
- `[架构建议]` 建议：JMR 与 JPA 产生；JKG 产生实体/事实建议。
- `[架构建议]` 授权：统一 `AuthorizationGate`（L4 显式、L5 白名单；图谱重建、导入、外部执行全部纳入）。
- `[架构建议]` 审计：统一 `AuditBus`；成本管理：统一 `CostGovernor`。

### 6.1 防循环触发（四条硬规则）

1. **单向事件门**：只有「用户审批通过新增 `memory_records`」才允许产生新一轮 JMR/JPA 事件；proposal、图谱事实、JPA 本地草稿、执行日志一律不触发新一轮反思或主动评估。
2. **代数上限**：所有派生记录带 `generation` 与 `origin_run_id`，`generation > 3` 直接丢弃并告警。
3. **幂等与去重**：`run_id` 幂等 + `dedupe_key` UNIQUE + 冷却窗口；同一 `source_memory_id` 在同一 run 内只处理一次。
4. **全局串行**：后台任务单写队列（与 `docs/spec/01-项目总体架构设计.md:103` 的串行写队列约束一致），禁止并发写 SQLite；L5 自动执行有全局并发上限 1。

### 6.2 防错误事实在三个模块间传播

- `[架构建议]` 每个 ACTIVE fact 必须 ≥1 个 `memory_id` 来源；无源 fact 不进入检索与决策。
- `[架构建议]` 置信度跨模块衰减（每经过一个模块乘折扣系数，默认 0.8，可配），低于阈值（默认 0.5）只展示、不参与 L4/L5 决策。
- `[架构建议]` `CONFLICT` / `UNRESOLVED` 状态向下游显式传播，下游禁止据此执行或写入；JMR 只能标记冲突，不能裁决。
- `[架构建议]` 所有派生数据可由 `jkg_episodes` / `jmr_runs` / `jpa_events` 重放重建；错误版本可回滚到指定 `graph_version`，原始记忆不受影响。
- `[架构建议]` 重建前必须 dry-run 出差异报告并授权（复用 `/index/rebuild`、`/import/preview` 范式）。

---

## 7. 成本治理

- `[架构建议]` `CostGovernor` 统一持有：模块级开关（默认全 OFF，与 `auto_save_enabled=False` 一致）、频率上限、批次上限、单次/单日 token 上限、模型白名单、日/月预算（`llm_budget_cny`）、超时、熔断与降级（LLM 不可用 → local 引擎）。
- `[架构建议]` 每次 run/任务/图谱抽取都记 `token_in/token_out/cost_cny`；预算不足不静默放行（沿用 `README.md:47` 产品红线「预算不足不静默放行」）。
- `[风险]` 三大模块都会新增模型调用，而 App 侧规格 `docs/spec/06-成本控制系统设计.md` 的成本账本与 JME 侧 `llm_budget_cny` 是两套账；统一成本口径属于人工决策项。

---

## 8. 故障处理与降级

| 故障 | 处理 | 依据 |
|---|---|---|
| LLM 超时/失败 | 降级 local 引擎，run 记 `failure_reason`，不写半成品 | `[源码证据]` `reflection/engine.py:138-152` |
| 事务中断 | UNKNOWN 状态保留，重读 DB 收敛，绝不凭异常声称已回滚 | `[源码证据]` `approval_service.py:1-17`、`:118-130` |
| Qdrant 不可用 | FTS5 兜底，图谱分支权重置 0 | `[架构建议]` |
| 图谱数据损坏 | 从 `jkg_episodes` 重放，dry-run 差异 → 授权 → 重建 → 一致性校验 | `[架构建议]` |
| 后台任务卡死 | 超时 + `max_retries` + 终止 + 可取消；用户随时暂停 | `[架构建议]` |
| 派生表与原始记忆不一致 | 以原始记忆为准，派生表整体作废重建 | `[架构建议]` |

---

## 9. 初步技术选型（待 Agent A/B/C/D 源码结论校准）

| 模块 | 首选参考 | 候选 | 倾向 | 理由 |
|---|---|---|---|---|
| JKG | Graphiti（双时间、Episode 来源追溯、消歧流程） | Cognee（ECL 流水线） | 借鉴算法与数据结构，自主实现 SQLite 属性图 | 默认图数据库依赖与「不引入新数据库」冲突；以 Agent A 取证为准 |
| JMR | LangMem（记忆更新策略） | Letta（Memory Blocks / sleep-time 概念） | 复用 JME `ReflectionEngine`，借鉴更新策略，自主实现增量/审计/预算 | 不新建第二套记忆系统；sleep-time 是否在源码中以 Agent B 结论为准 |
| JPA | Nod（执行前确认、人机协作） | OpenClaw（Heartbeat / 定时任务） | 借鉴调度与确认机制，自主实现授权与审计层 | 外部执行必须经统一授权层；以 Agent C 结论为准 |
| 许可证 | 以 Agent D 对照表为准 | — | 区分「借鉴思想 / 引用接口 / 复用源码 / 商业分发修改版」 | 未完成前不得建议复制源码 |

- `[架构建议]` 推荐技术栈：沿用现有 Python FastAPI + SQLAlchemy（JME 侧）与 TypeScript/Expo（App 侧），新增派生表走追加迁移（与 `README.md:49`「只 ALTER 迁移，不 drop 重建」一致），不引入新语言、新数据库、新消息队列。
- `[未验证]` 各开源项目的实际源码证据、许可证条款、维护风险，等待 A/B/C/D 回传后填入最终报告；在此之前本表仅为方向性判断。

---

## 10. 实施路线（阶段草案）

| 阶段 | 内容 | 前置条件 | 验收标准 | 回滚 |
|---|---|---|---|---|
| P0 | 人工审批本方案 + P0 数据安全治理最终验收 + 冻结研究基线 | 用户与 ChatGPT 审核 | 决策台账签署、基线 commit 明确 | 文档级，无需回滚 |
| P1 | 统一网关 / AuthorizationGate / AuditBus / CostGovernor（只加派生表与只读视图） | P0 | 原有 JME 测试全绿；写入口唯一性测试；预算不足不放行 | 追加迁移可逆，关闭开关即回退 |
| P2 | JMR 最小闭环（增量 + 复盘 + 建议审核，默认 OFF） | P1 | 12 步流程可跑通；原始记忆零覆盖；审计字段齐全；成本有上限 | 停用开关 + 删除 jmr_* 派生表 |
| P3 | JKG（SQLite 属性图、双时间、来源追溯、rebuild dry-run） | P1 | 每条 ACTIVE fact 可 trace 到 memory_id；冲突不自动裁决；深度上限生效 | 派生表可整体作废重建 |
| P4 | JPA L0–L2（只读分析、建议、任务草稿，不执行外部操作） | P2 + P3 | 用户可查看/暂停/取消；冷却与去重生效；L2 零副作用 | 停用开关 |
| P5 | JPA L4/L5 + 独立架构审查 + 商业化许可证复核 | P4 + 用户专项授权 | 授权检查不可绕过；执行全审计；失败可终止 | 白名单清空即降级到 L2 |

- `[架构建议]` 与 JME-1~6 的关系：P1 只加接口与派生表，不改 JME-1（引擎）、JME-2（检索）、JME-3（提取）、JME-4（混合检索）、JME-5（生命周期）、JME-6（App 集成）的既有行为；P2 复用 JME-5 的 reflection，P3 复用 JME-4 的检索融合点，P4 复用 JME-6 的异步触发范式。
- `[风险]` 工作量与资源消耗目前只能给相对复杂度（P1 低 / P2 中 / P3 高 / P4 中 / P5 高），**不得编造人日或费用数字**；需用户确认排期与预算量级后才可量化。

---

## 11. 必须由用户与 ChatGPT 决策的事项（不得由本任务代替）

1. 记忆权威数据源：JME 独立服务 vs App 本地 expo-sqlite（双底座如何收敛）。
2. V1.0.1 规格是否升版（规格当前禁止向量库与智能体，实现已有）。
3. 是否允许引入图数据库（本台账默认不引入，用 SQLite 属性图）。
4. 研究基线冻结方式（当前 40+ 未提交改动）。
5. P0 数据安全治理最终验收结论与放行时间。
6. 后台反思/主动行为的默认开关、频率、预算上限与模型白名单。
7. L4/L5 授权白名单边界，以及是否允许任何外部副作用。
8. 成本账本统一口径（App 侧 vs JME 侧）。
9. 商业化路径与各开源项目许可证的接受度（以 Agent D 对照表为准）。
10. 是否进入下一阶段开发（本任务结束即停，不自动开始）。

---

## 12. 本任务明确未做的事

`[实测结果]` 未修改生产代码、未连接或修改任何生产数据库、未运行生产迁移、未启动生产服务、未安装生产依赖、未执行 git commit/push/reset/clean、未开始 JKG/JMR/JPA 正式编码、未对任何现有记忆数据做写入。仅新增研究报告与中间证据文件。

---

## 13. 独立架构审查裁决（Agent E）与本台账的修正

`[架构建议]` **No-Go**。独立审查报告：`_research/Review-E-Independent-Architecture.md`。审查认定本台账 §2 起的设计建立在四条与仓库事实冲突的假设上：JME 是唯一事实底座 / 存在唯一写入网关 / 追加迁移可执行 / 存在可验证授权。4 项 P0 阻断闭合后可转 Conditional-Go。

**四项阻断（审查给出的源码证据）**：
1. B1 `migrations.py:1-13`、`:728-753` 全量 `MigrationBlocked`，`main.py:36-37` 禁止迁移 → P1–P5 不可执行。
2. B2 三个写 `memory_records` 的入口，两个绕过审批：`memories.py:111-116` → `memory_service.py:138-193`（actor `system`）、`lifecycle.py:392-402` → `migration_service.py:424-446`（客户端可指定 id/status/created_at、actor 取自 payload）；只有 `approval_service.py:247-389` 走 `required_grants_json`。
3. B3 `approval_service.py:103-106` `actor_label` 是 UNVERIFIED claim、`:391-404` 授权 `NOT_VERIFIED`、`:48` `SERVER_ACTOR` 固定串；`models.py:139` `required_grants_json` 是需求声明；`migrations.py:427-487` 已预留签名 grant 体系（003-C 未落地）；认证仅共享 `api_token`（`main.py:75`/`:92`）。
4. B4 `core/security_gate.py:198-224` `assert_writable` 是凭证/PII 内容扫描，不查身份、不覆盖 raw SQL 与新增派生表。

**本台账因此作废的初版表述**：§2.1「唯一写入方现状成立」、§4.3「`assert_writable` 作为最后一道门」、§5.1「复用 `required_grants_json` / `SERVER_ACTOR` 作 L4/L5 授权」、§6.1「防循环四条规则」中缺 `origin` / `generation` 字段支撑的部分、§8 与 §10「删除派生表 / 整体作废重建」的回滚（违反 `README.md:49`）、§1.3「默认以 JME 为唯一权威底座」（与 §11 列为人工决策自相矛盾）。

**已落到最终报告的修正**：`JarvisAI-2.0-Three-Modules-Architecture.md` 新增 §A（审查裁决）与 §B（收敛最小方案：JKG 方案 1 零新表 / 方案 2 三表三实体四谓词、JMR 删 `jmr_proposals` 与第二套审批链、JPA 只做 L0–L2、写入口收编、`origin`/`generation` 前置字段、单向 DAG、可证伪验收、审计 9 项字段清单）；`JarvisAI-2.0-Implementation-Roadmap.md` 把 P0 扩为 4 项阻断闭合、P3 改可选、原 P5 移出路线图、回滚改逻辑作废、风险新增 R12–R14。

`[风险]` 审查另指出：JKG 本体是最该砍掉的部分（砍掉后 JMR 复用 `ReflectionEngine`、JPA L0–L2、统一网关仍完整成立）；任务书要求的 9 项审计字段清单初版未列出，已在架构报告 §B.4 补齐。

---

## 14. 七仓库元信息快照（主 Agent 认证 API 实测，2026-11-12 17:04 GMT+8）

`[实测结果]` 命令：`gh api "repos/<r>"` + `gh api "repos/<r>/releases/latest"` + `gh api "repos/<r>/commits/main"`（本机 gh 已登录，认证额度 5000/h）。以下为真实回显，非推测。

| 仓库 | 默认分支 | stars / forks | 仓库体积 | 最新 release | HEAD SHA(12) / 提交时间 | SPDX |
|---|---|---|---|---|---|---|
| getzep/graphiti | main | 32771 / 3366 | 16570 KB | v0.31.2 · 2026-10-20 | `ebef986a0b23` · 2026-11-11 | Apache-2.0 |
| topoteretes/cognee | main | 33263 / 3504 | 292621 KB | v1.6.7 · 2026-11-06 | `8853378eae53` · 2026-11-06 | Apache-2.0 |
| letta-ai/letta | main | 25421 / 2669 | 293683 KB | 0.16.8 · 2026-05-14 | `8816d3a85168` · 2026-10-18 | Apache-2.0 |
| langchain-ai/langmem | main | 1763 / 206 | 3698 KB | 无 release（API 404） | `8620b986af5b` · 2026-11-03 | MIT |
| openclaw/openclaw | main | 394377 / 82876 | 14169841 KB ≈ 13.5 GB | v2026.11.3 · 2026-11-10 | `4eb318d5eea7` · 2026-11-12 | MIT |
| n8n-io/nod | main | 604 / 78 | 69718 KB | nod-v0.6.2 · 2026-11-11 | `f4fe0e317425` · 2026-11-12 | Apache-2.0 |
| LowEntropyAI/awesome-proactive-agent | main | 82 / 6 | 47738 KB | 无 release（API 404） | `915ef8bd70d0` · 2026-11-06 | **NONE（无 LICENSE）** |

- `[实测结果]` 取证通道全过程：匿名 `api.github.com` 60 次额度耗尽 → 切 jsdelivr（`cdn.jsdelivr.net/gh/...` 单文件 200、`data.jsdelivr.com/v1/package/gh/...` 文件树 200）→ 发现本机 `gh` 已登录，切认证 API（`limit 5000 / remaining 4999`）。`git clone --depth 1` 仅 Graphiti 成功，其余报 CONNECT tunnel 502 / schannel SSL 握手失败 / 300s 超时；`codeload.github.com` 整包对大仓库 120s 超时；`raw.githubusercontent.com` 超时；`github.com/.../blob/...` HTML 返回空响应。
- `[实测结果]` `letta-ai/letta` 的 main 分支 codeload tarball 仅 21 KB、解压后只有 12 个根文件（LICENSE / README / TERMS / PRIVACY / AGENTS.md / AI_POLICY.md 等元信息与政策文档），**无 Python 包目录**；但仓库 `size` 为 293683 KB、最新 release 为 0.16.8。说明 main 分支内容与历史 release 严重不一致，源码取证必须锁定 tag，`[未验证]` 该仓库 main 的具体用途。
- `[实测结果]` **主 Agent 拼写笔误纠正（Agent A 复核）**：多条命令把 Cognee owner 误写为 `topotertetes`，正确为 **`topoteretes`**。此前记录的「`/repos/topotertetes/cognee` 404 / 递归树返回空 / contents 404 / jsdelivr 404」全部是**路径不存在**，不是通道故障或仓库异常。用正确 owner 复核：`/repos/topotertetes/cognee` HTTP 200、认证递归树 6152 个条目（`truncated=false`）、contents 根目录 24 项均正常。真实通道问题仅为 `git clone` 502 与 codeload 整包慢（最终完成 72 MB / 5175 文件）。按「真实输出」纪律登记，避免把自身笔误误记为网络异常。
- `[风险]` `openclaw/openclaw` 仓库约 13.5 GB，禁止整包下载；其 HEAD 在本次研究期间从 Agent C 早前取到的 `7ad0c95ab6c3` 变为 `4eb318d5eea7`（仓库高频更新），所有引用必须带取证时间与 SHA。
- `[风险]` `LowEntropyAI/awesome-proactive-agent` 无 LICENSE 字段、无 release；默认「保留所有权利」，其内容不可复制进商业项目，详见 Agent D 许可证对照表。

### 14.1 阶段二认证 API 复核（Agent D，最终权威结论）

`[实测结果]` `License-Audit.md` 已更新为 354 行 / 76.6 KB，新增 §10「阶段二 · gh 认证 API 复核与增补」，第 1–9 节保留为阶段一记录，15 处更正就位。认证额度 `limit 5000 / used 50 / remaining 4950`；复核了 7 仓库 `/repos`、`/license`、递归树、`/contents/<path>?ref=main`（18 个关键文件 base64 解码）、`/commits/main`、`/releases/latest`、`/tags`。

**最终 main HEAD SHA**（多来源差异如实标注为不同时刻快照，不硬写单一值）：graphiti `ebef986a0b236`、cognee `8853378eae53`、letta `8816d3a85168`、langmem `8620b986af5b`、openclaw `e333f7e3b845`、nod `f4fe0e317425`、awesome `915ef8bd70d0`。langmem 与 awesome 均无 release、无 tags。

**六处更正**：① `Zep-CLA.md` 是贡献者 CLA，**不改变 Apache-2.0 对下游授权、也不给复用源码/商业分发修改版增加义务**，仅回贡献上游时需签署；② Graphiti 遥测 `telemetry.py:35-36` 默认启用（`:19` POSTHOG_HOST、`:22` `GRAPHITI_TELEMETRY_ENABLED`、`:92-114` `capture_event` 发匿名 UUID），私有化分发须设 `false` 或移除并披露；③ Cognee `licenses/README.md` **有正文**（229 字节，指向 NOTICE.md），此前「空模板」是 CDN 快照滞后误判，但目录内无实际清单、NOTICE 第三方栏仍空；Cognee 自带 `scripts/check_license_compatibility.py`（341 行、`STRONG_COPYLEFT={"GPL","AGPL"}`、`REVIEWED` 为空）；④ OpenClaw `THIRD_PARTY_NOTICES.md` 确实在 main 根目录（认证非递归树 100 条目确认），此前「文件树不一致」判断撤销；⑤ Letta `main` 仅 15 路径 / 10 根条目、无 pyproject、无 `letta/` 源码（`@main` 取 pyproject 404 不是缓存问题），`AI_POLICY.md` 明示归档；新查 `letta-ai/letta-code` = Apache-2.0 但依赖/NOTICE/TERMS `[未验证]`；⑥ jsDelivr 递归文件树快照普遍滞后（graphiti 30 / cognee 47 / openclaw 59 根条目 vs 认证 API 30 / 55 / 100），**结构判断一律以认证 API 为准**。

`[实测结果]` Awesome 全量 677 路径（`truncated=False`）确认无 LICENSE，唯一许可证文件 `assets/LUCIDE-LICENSE.txt`（ISC，仅第三方图标）。最终商业化结论不变：可安全复用源码 = LangMem(MIT) + Graphiti(Apache-2.0，新增遥测处置项)；有条件 = Cognee / Letta / OpenClaw；Nod 须剥离 GPL 语音组件并清权；Awesome 禁止。最高风险仍为 Nod GPL-3.0-or-later 与 Awesome 无许可证；新增风险：Graphiti 遥测、letta-code 未审、Cognee 依赖 GPL 候选。
