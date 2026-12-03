# JarvisAI 2.0 权威架构规格（Authority Spec · Upgrade）

| 项 | 值 |
|---|---|
| 规格版本 | **V2.0 · P1-01**（本文件为升级后的唯一权威规格） |
| 生效日期 | 2026-11-12 |
| 升版基础 | `docs/spec/01-项目总体架构设计.md`（V1.0）及 `docs/spec/03..12`、`docs/ARCHITECTURE.md`、`docs/DATABASE.md`、`docs/API.md`、`docs/BUDGET.md` |
| 上游依据 | JarvisAI 2.0 · P1-01 正式开发任务书；5 份 `deliverables/reports/JarvisAI-2.0-*.md` 研究/设计文档 |
| 冲突裁决 | **本文件与任何旧规格、README、模块文档、研究报告冲突时，以本文件为准。** 旧文档全部保留为历史证据，不删除、不改写 |
| 状态标注 | `[冻结]` 不可改 / `[规格]` 本文件正式定义 / `[已实现·P1-01]` 本轮代码落地且有测试 / `[规格·未实现]` 后续批次 / `[现状]` 源码事实 / `[风险]` 未闭合 |

> 本文件严格区分「规格定义」与「已实现功能」。研究报告中的架构建议一律不得当作已实现功能；每条结论必须能对应到源码或真实测试输出。

---

## 0. 四项冻结架构基线 `[冻结]`

| 项目 | 冻结决策 | 本规格对应章节 |
|---|---|---|
| 记忆权威底座 | **JME 唯一记忆权威底座**；App 只负责交互、展示、配置、审批，不得建立第二套权威记忆数据库 | §1、§11 |
| JKG | **Minimal**：Person / Project / Event 三类实体、四种关系、三张表；事实保留原始 JME 记忆来源；不引入 Neo4j、不做复杂推理 / 闭包表 / 完整时序图数据库 | §6 |
| JPA | **首期只开放 L0 / L1 / L2**；L3–L5 不开放，不允许自主执行外部操作 | §7 |
| 权威规格 | **Upgrade**：以现有规格为基础升版，不废弃重建 | 本文件开头 |

任何开发批次不得擅自修改以上四项。四种关系的正式名称、方向、字段和约束**以本文件 §6.2 为准**；旧研究文档 `deliverables/reports/JarvisAI-2.0-Three-Modules-Architecture.md:425` 中的 `WORKS_AT / PARTICIPATED_IN / RELATED_TO / DERIVED_FROM` 版本属于 `[架构建议]`，**不再沿用**，不得从旧文档中自行挑选不同版本的关系定义。

### 0.1 与 V1.0 旧规格的冲突裁决表 `[规格]`

| 冲突点 | V1.0 旧规格 | V2.0 权威规格（生效） |
|---|---|---|
| 记忆底座 | App 本地 `expo-sqlite`，`memories` 表（`01:23,26`） | **JME SQLite（`jme/data/jme.db`）为唯一权威**；App 的 `expo-sqlite` 只作会话/UI 缓存 |
| 向量检索 | `01:13,92,297` 明确不引入向量库 | JME-4 已实现混合检索（FTS5 + 本地 Qdrant 嵌入式文件，加权 RRF k=60）；本规格承认该现状，不扩建成独立图数据库 |
| 智能体 | `01:13,295` 不实现智能体 / 工具调用 | JPA 只开放 **L0–L2**（被动响应 / 只读分析 / 建议卡片），仍不实现工具执行与自主执行 |
| 服务端 | `01:13` 不自建服务端 | JME 是本机 FastAPI 服务（默认 `127.0.0.1:8777`），已存在并保持默认回环绑定 |
| 长期记忆触发 | `01:220-240` 规则提取 → `memory_candidates` → 用户确认 | 保留该审批链路，并前置 **P1 统一写入治理**（§3）；服务端不再信任客户端身份声明 |

---

## 1. JME 唯一记忆权威底座 `[冻结]` `[规格]`

- 原始记忆唯一持久化位置：`memory_records`（JME SQLite）。候选、审批事件、审计日志、派生索引都在 JME 库内。
- App（Expo / React Native）通过 JME HTTP API 访问记忆；本地 `expo-sqlite` 只保存会话、UI 状态、Provider/Persona 配置，**不得当作记忆权威库**，不得与 `memory_records` 双向同步。
- JMR、JKG、JPA 一律是**派生模块**：只读取 JME 授权投影（§10），不持有原始记忆写权限。
- 历史数据兼容：v6 迁移只追加列与新表，35 条既有 `memory_records` 的 `(id, content)` 摘要在迁移前后逐字一致（证据见整合报告 §迁移）。

## 2. 原始记忆与派生数据的区别 `[规格]`

| 维度 | 原始记忆 | 派生数据 |
|---|---|---|
| 载体 | `memory_records`、`memory_sources`、`memory_audit_logs` | JKG 节点/边/来源、JMR 反思建议、JPA 建议卡片、`memory_summaries` / `memory_corrections` / `memory_merges` / `memory_candidates` |
| 权威性 | **唯一事实来源** | 可重建、可作废、可重放，永不反向覆盖原始记忆 |
| 写入路径 | 只能经 **P1 统一写入治理**（§3） | 派生模块生成，但任何要变成原始记忆的内容**必须进入现有审批体系**，再走 §3 |
| 追溯 | 自带 `id` / `source_id` / `source_candidate_id`（v6） | 必须携带 `source_memory_id` → `memory_records.id` |
| 删除 | 只允许 JME 既有软删除 / 归档语义 | 允许逻辑作废（`status=VOID`），禁止物理 DROP 表 |

**硬约束**：反思、图谱抽取、主动任务的分析结果不得自动覆盖 `memory_records.content`。原始记忆的内容变更必须由用户审批后，以一次新的、经签名授权的写入完成。

## 3. 统一写入治理层 `[规格]` `[已实现·P1-01]`

- 唯一写入门面：`app/governance/write_governor.py:GovernedMemoryGateway`。提供 `create_memory` / `update_memory` / `delete_memory` / `import_memories` / `approve_candidate`。
- 决策层：`WriteGovernor.authorize()` 顺序校验 ① 可信主体 MAC ② `MEMORY_WRITE` 能力 ③ 签名 grant（主体 / 操作 / 对象 / 能力绑定） ④ CostGovernor ⑤ AuditBus 记录。
- **运行时强制（三层门，P1 安全收口后修订）**：治理激活时，`memory_records` / `memory_candidates` 的写入由三层共同约束，任一无授权上下文即抛 `UnauthorizedWriteError` 或 `sqlite3.DatabaseError: not authorized`：① `app/database/models.py:_scan_persisted_text` 的 ORM `before_insert` / `before_update` 事件门（只覆盖 ORM 路径，且只注册在这两个模型上）；② `app/p1_gate.py:195-221` 的 Engine `before_cursor_execute` 连接级门（覆盖 raw SQL / Core / `Query.update()` / bulk / CTE 写）；③ `app/p1_gate.py:224-282` 的 DBAPI `sqlite3.Connection.set_authorizer`（覆盖触发器体内写、`raw_connection()` 直连写与受保护表 DDL）。**边界**：`memory_summaries` / `memory_corrections` / `memory_merges` / `p1_tasks` 等派生表**不在三层门保护范围内**，也不触发 `assert_writable`；派生模块必须自行做内容扫描、审计与成本记账。独立可执行任意 Python 的派生模块可在进程内绕过全部三层门，需独立查询进程 + OS 只读句柄（见 §13）。
- 幂等：Gateway 支持 `idempotency_key`（存于 `system_settings.p1.write.idem.*`）；签名 grant 一次性消费（`grants.status=CONSUMED`）。
- 开关：`build_governance(manager, settings, enforce=True/False)`，函数参数 `enforce` **默认为 True**；进程默认不激活治理，是因为 `Container.governance` 仅在 `JME_P1_GOVERNANCE_ENABLED=1` 时才构建并 `activate()`（`app/config.py:109`、`app/container.py:125-132`）。P1 安全收口批次已把启动即激活接入 `app/main.py:55-56`（零 HTTP 请求即 `is_active()=True`），并新增 `/api/v1/p1/*` 路由；生产是否默认启用仍由项目负责人裁定。
- 现有口径保留：`assert_writable` 仍是凭证 / PII 内容扫描，不是访问控制；访问控制由本节提供。

## 4. 可信身份与签名授权 `[规格]` `[已实现·P1-01]`

### 4.1 003-C 预留结构现状复核 `[现状]`

| 位置 | 事实 |
|---|---|
| `app/database/migrations.py:432` | `grants` 表已预留 `signature` / `key_version` / `nonce` / `scope_json` / `status`，但 P1-01 之前无任何签发、验证、消费代码 |
| `app/core/security_gate.py:40` | `AUTH_PASSED` 注明「reserved for 003-C; never emitted by 003-B1 code」 |
| `app/core/fingerprint.py:14` | 明确声明内容指纹**不是** Grant 签名，003-C 必须定义独立密钥生命周期 |
| `app/services/approval_service.py:48,103,190-194` | `SERVER_ACTOR` 是固定标签、`actor_label` 是未验证客户端声明、`required_grants_json` 是 DB 文本；含 `SENSITIVE_PII` 的候选一律被拒 |
| `app/repositories/security_event_repository.py:241-247` | 拒绝把 `AUTH_PASSED` 写入审批事件，因为当时无真实验证 |

### 4.2 本规格正式定义 `[规格]`

- **不信任任何客户端身份声明**：`actor`、`actor_label`、`SERVER_ACTOR`、`required_grants_json` 一律是标签或数据，永不作为身份。审计 `actor` 恒为服务端派生的 `principal_id`。
- `TrustedPrincipal`（`app/governance/identity.py`）：服务端签发，字段 `subject_id / principal_type / grants / issued_at / key_version / mac`，`mac` 为 HMAC-SHA256。唯一构造路径是 `issue()` 或 `from_verified_api_token()`（**必须在 API token 校验通过后调用**）。
- `SignedGrant`：HMAC-SHA256 签名覆盖 `grant_id / subject_id / operation / object_ref / grants / task_id / run_id / nonce / issued_at / expires_at / key_version / scheme`；复用 v6 `grants` 表持久化，不建第二套授权账本。
- 密钥（P0-1 修复后修订）：**服务端独有密钥**，来自环境变量 `JME_P1_GRANT_KEY`（hex，≥32 字节）或 `<data_dir>/.p1_grant_key`（`secrets.token_bytes(32)`、临时文件 + `os.replace` 原子写、0600），由 `app/governance/key_material.py:load_grant_key()` 统一提供。**绝不由 `Settings.api_token` 或任何客户端可见值派生**；`app/core/fingerprint.py` 的 `content_fingerprint` 同样改用该服务端密钥（域分离上下文 `jme/content-fingerprint/v2`）。`jme/p1-signed-grant/v1` 现在是该服务端密钥的**子密钥域分离上下文**，不是从 token 派生主密钥。签名 scheme 为 `p1-hmac-sha256-v2`（`identity.py:55`），v1 签名全部失效。密钥缺失 / 过短 / 非 hex 一律 fail-closed 抛 `GrantKeyError`（继承 `ForbiddenError`）；`TrustedPrincipal.verify()` 另校验 `issued_at` 不得晚于当前时间 +30s 与 `max_age_seconds`（默认 3600）。
- 生命周期：`key_version` 轮换使旧 grant 全部失效；`nonce` 唯一；`expires_at` TTL（默认 300 秒，参数外置 `JME_P1_GRANT_TTL_SECONDS`）；一次性 `CONSUMED` 状态防重放。
- 验证失败（签名不符 / 过期 / key_version 不符 / 状态非 ISSUED / scope 不符 / subject 不匹配 / 操作或对象绑定不符）**一律拒绝**并写 DENIED 审计。未验证授权不得进入高权限执行流程。
- **接入边界** `[风险]`：`ApprovalService` 的 `SENSITIVE_PII` 双授权分支本轮**未收编**，仍保持原 fail-closed 拒绝；签名 grant 已在 P1 层实现并通过测试，但把 `AUTH_PASSED` 接入审批事件需要独立批次。

## 5. JMR 记忆整理与审批机制 `[规格·未实现]` `[现状]`

- JMR 只允许读取 §10 授权投影，产出的建议必须落到现有表：`memory_summaries` / `memory_corrections` / `memory_merges` / `memory_candidates`。
- 审批**复用现有**接口，不建第二套 approve/reject 链、不建 `jmr_proposals` 表。职责归属（按源码修订）：`ApprovalService` 只管 `memory_candidates` 的 `/candidates/{id}/approve`；`/summaries/{id}/review`、`/corrections/{id}/resolve`、`/merges/*` 由 `LifecycleService` 承接（`app/api/routes/lifecycle.py:88,143,172`）。**注意**：`LifecycleService` 的 `review_summary` / `resolve_correction` / `confirm_merge` 会经 `MemoryService` 写回 `memory_records`（`lifecycle_service.py:323,469,628`），治理激活时需置于 `authorized_operation` 或 `GovernedMemoryGateway` 内；JMR 首期只产出 `PENDING` 建议，不调用任何确认链路。
- JMR 的后台运行必须走 §9 任务治理（创建 / 暂停 / 恢复 / 取消 / 失败记录）。
- 任何建议变成原始记忆，必须经 §3 统一写入治理 + 签名授权，禁止自动提交。
- 现状：上述表与审批接口在 JME-3 / JME-5 / 003-B 已存在；JMR 模块本体与调度本轮未实现。

## 6. JKG Minimal 数据结构与关系定义 `[冻结]` `[规格]`

### 6.1 三张表 `[规格·未实现]`

| 表 | 字段 | 约束 |
|---|---|---|
| `jkg_nodes` | `node_id` PK、`entity_type`、`name`、`normalized_key`、`source_memory_id`、`status`、`generation`、`created_at` | `entity_type ∈ {Person, Project, Event}`；`source_memory_id NOT NULL` 且指向 `memory_records.id`；`(entity_type, normalized_key)` 唯一 |
| `jkg_edges` | `edge_id` PK、`predicate`、`subject_id`、`object_id`、`recorded_at`、`status`、`generation`、`confidence` | `predicate ∈ §6.2`；`subject_id != object_id`；`(subject_id, predicate, object_id)` 唯一 |
| `jkg_edge_sources` | `source_id` PK、`edge_id` FK、`memory_id`、`created_at` | **每条边至少一行**，`memory_id NOT NULL` 指向 `memory_records.id`；保留原始 JME 记忆来源，不可回填为空 |

### 6.2 四种关系（正式名称 / 方向 / 字段 / 约束）`[规格]`

| 名称 | 方向 | subject 类型 | object 类型 | 字段与约束 |
|---|---|---|---|---|
| `WORKS_ON` | Person → Project | Person | Project | `jkg_edges.predicate='WORKS_ON'`；subject/object 必须为对应 `entity_type`；`(subject_id,predicate,object_id)` 唯一；`jkg_edge_sources` 至少 1 行 |
| `ATTENDS` | Person → Event | Person | Event | 同上 |
| `BELONGS_TO` | Event → Project | Event | Project | 同上 |
| `KNOWS` | Person → Person | Person | Person | 同上，且 `subject_id != object_id` 强制 |

**禁止**：不引入 Neo4j 或任何图数据库；不建闭包表、版本链、双时间（`valid_from/valid_to` + `as_of`）、递归 CTE 多跳推理、图谱 RRF 分支；遍历深度上限 1；不做事实冲突表（复用 `memory_corrections`）。单时间只保留 `recorded_at`。

旧研究文档的 `WORKS_AT / PARTICIPATED_IN / RELATED_TO / DERIVED_FROM` 四谓词版本**作废**，不得混用。

## 7. JPA L0–L2 能力边界 `[冻结]` `[规格]`

| 级别 | 名称 | 允许 | 禁止 |
|---|---|---|---|
| L0 | 被动响应 | 回答用户提问；只读投影 | 主动触发、后台任务、写原始记忆 |
| L1 | 主动分析 | 后台任务（§9）、只读投影、输出分析结果到草稿 | 写原始记忆、外部调用、自动执行 |
| L2 | 主动建议 | 生成建议卡片 → **进入现有审批体系** | 自主提交、绕过审批、外部操作 |
| L3–L5 | — | **不开放** | 自主执行外部操作、白名单执行、补偿事务 |

所有级别共享：默认只读投影、成本门禁（§8）、审计（§8）、用户可暂停/取消、派生数据可重放。

## 8. 审计机制 `[规格]` `[已实现·P1-01]`

- 唯一审计载体：`memory_audit_logs`（JME 既有表），由 `app/governance/audit_bus.py:AuditBus` 封装，**不建第二套审计表**。
- 条目格式：`action = P1:<operation>:<status>`、`actor` 由调用方以 `principal_id` 实参传入（调用约定为服务端派生主体）、`memory_id = 操作对象`、`detail_json` 固定包含：
  `p1_audit_version / principal_id / principal_type / operation / object_ref / trigger / executed_at / status / failure_reason / task_id / run_id / grant_id`。
- 任务书 9 项**字段齐备**（非完整性保证）：① 可信主体 ② 操作类型 ③ 操作对象 ④ 触发来源 ⑤ 执行时间 ⑥ 执行状态 ⑦ 失败原因 ⑧ 关联任务 ID ⑨ 关联运行 ID。`AuditBus.record()` 的 `principal_id` / `principal_type` / `status` 是**无密码学绑定的普通字符串实参**（`audit_bus.py:42-57`），进程内代码可写入任意 `actor` 或伪造 `ALLOWED` / `SUCCEEDED` 条目；审计完整性校验（HMAC 链 / 独立校验）列为后续强化项，不得把「字段齐备」写成「不可伪造」。
- 状态枚举：`ALLOWED` / `DENIED` / `SUCCEEDED` / `FAILED`。拒绝（含 ORM 门拒绝）用**独立 session** 写入，失败事务不会抹掉该行；但拒绝审计的写入异常在 `models.py:45-50` 被 `except Exception: pass` 静默吞掉，审计丢失时无告警，登记为后续项。

## 9. 成本预算与熔断机制 `[规格]` `[已实现·P1-01]`

- 唯一账本：`app/services/llm/budget.py:BudgetGuard` 的 `system_settings.llm.spent_cny` / `llm.period_start`（滚动 30 天）。**不得建立第二套独立成本账本。**
- `app/governance/cost_governor.py:CostGovernor` 在同一 `system_settings` 表下用 `p1.cost.*` 键扩展：任务级预算、批次上限、Token 上限、模型调用次数限制、执行频率（每分钟）限制、异常调用计数与熔断。
- 检查顺序：熔断 → 频率 → 任务预算 → Token → 批次 → 调用次数 → `BudgetGuard.check()`。任一超限抛 `CostBlockedError`；预算耗尽后强制阻断后台调用。
- 参数外置：`JME_P1_TASK_BUDGET_CNY` / `JME_P1_TASK_TOKEN_LIMIT` / `JME_P1_TASK_CALL_LIMIT` / `JME_P1_BATCH_CALL_LIMIT` / `JME_P1_RATE_LIMIT_PER_MINUTE` / `JME_P1_BREAKER_THRESHOLD`；`0` 表示该上限不启用。
- 熔断：`anomaly(reason)` 累计到阈值自动 `tripped=True`；`trip()` 手动熔断；`reset_breaker()` 复位。熔断期间所有 `enforce()` 拒绝。

## 10. 后台任务调度、暂停、恢复、取消 `[规格]` `[已实现·P1-01]`

- 载体：`p1_tasks` + `p1_task_events`（追加式表，`app/governance/task_registry.py:TaskRegistry`）。**首期不建复杂 Agent Runtime，不引入第二套调度守护进程。**
- 状态机：`CREATED → RUNNING → PAUSED → RUNNING`；`RUNNING → SUCCEEDED | FAILED | CANCELLED`；`PAUSED → RUNNING | CANCELLED`；`FAILED → CREATED`（`recover`，只重置状态、**不重放副作用**）；`SUCCEEDED / CANCELLED` 终态。
- 能力：创建、查询、暂停、恢复、取消、查询执行状态、查询执行记录、失败记录（`failure_reason`）、安全恢复（`replay_side_effects=False`）。
- 幂等：重复 `create(task_id)` 返回已有任务；重复 `pause` / `cancel` 返回 `noop=True` 且**不追加事件**。
- 独立版本线：`system_settings.p1.schema_version = 1`，不写进 `schema_migrations`（§11）。

## 11. 数据库迁移与兼容策略 `[规格]` `[现状]`

| 项 | 规定 |
|---|---|
| 核心迁移 | `app/database/migrations.py:MIGRATIONS` 保持 **v1..v6**，不新增 v7。P0-03A 的 `apply_pending` / `initialize` / `rollback_v6` / `initialize_database` 四个入口**继续抛 `MigrationBlocked`**，本轮不解除、不绕过 |
| v5→v6 升级 | 用户 2026-11-12 授权后，由独立显式入口 `jme/scripts/upgrade_to_v6.py` 执行；只读 MIGRATIONS 的 v6 SQL，静态白名单限定 `ALTER TABLE ... ADD COLUMN` / `CREATE TABLE IF NOT EXISTS` / `CREATE ... INDEX IF NOT EXISTS`，单事务、失败全回滚、幂等 |
| 追加原则 | 只用 `CREATE TABLE` / `ALTER TABLE ADD COLUMN` / `CREATE INDEX`；禁止 `DROP TABLE` 作为回滚，禁止重建数据库，禁止删除或改写历史记忆行 |
| P1 表 | `p1_tasks` / `p1_task_events` 由 `app/governance/schema.py:install_p1_schema` 显式安装，独立版本线 `p1.schema_version`；不接入应用启动路径 |
| 每项迁移必备 | 迁移前状态检查、迁移后结构检查、数据兼容测试、失败路径测试、幂等性测试、回滚或停用策略（`--rollback-plan` / `deactivate_p1_schema`） |
| 动态测试 | 一律使用隔离临时数据库（`manager` fixture / `tmp_path`），不连生产库 |
| 回滚 | 文件级恢复升级前的 `jme.db` / `jme.db-wal` / `jme.db-shm` 三件套；逻辑停用用 `p1.governance_enabled=0`，保留全部表与行 |

## 12. 模块间依赖与单向数据流 `[规格]`

```
App / 客户端
   │  (HTTP, X-API-Token)
   ▼
JME API ──► [P1 统一写入治理 + AuditBus + CostGovernor] ──► memory_records（唯一权威）
                                                              │
                                                              │ 只读投影（ReadOnlyProjection）
                                                              ▼
                                              JMR / JKG / JPA（派生，L0–L2）
                                                              │
                                                              │ 建议 / 候选（不直接写）
                                                              ▼
                                              现有审批体系（ApprovalService）
                                                              │
                                                              └──► 回到 [P1 统一写入治理] ──► memory_records
```

- 单向依赖：App → JME → 派生模块；派生模块 → 审批 → JME 治理 → 原始记忆。**不存在派生模块 → 原始记忆的直连写路径**。
- 依赖禁止：JME 不得 import JMR/JKG/JPA；派生模块不得 import `MemoryRepository` 的写方法；App 不得建第二套权威记忆库。
- 治理基座自身：`app/p1_gate.py`（零应用依赖，供 ORM 层使用）→ `app/governance/*`（依赖 JME 的 models / repositories / services）→ `GovernedMemoryGateway`（复用 `MemoryService`）。无环。

## 13. 数据来源追溯与防循环机制 `[规格]`

- 每条原始记忆有 `id` / `source_id` / `source_candidate_id`（v6 追加列）。
- 每条派生事实必须显式携带 `source_memory_id → memory_records.id`；JKG 用 `jkg_edge_sources.memory_id` 强制非空（§6.1）。
- 只读投影每条记录携带 `lineage = {authority:'JME', table:'memory_records', memory_id, source_candidate_id}`（`app/governance/projection.py`）。
- 防循环：派生输出（图谱节点/边、反思结果、建议卡片）**不得作为新的原始记忆事件源**，不得触发 `memory_records` 自动写入，不得反向覆盖 `content`。建议只能进入 `memory_candidates` / 现有审批表，经用户审批 + 签名授权后由 §3 显式写入。
- `generation` 字段预留于 JKG 表定义，用于标记派生代数；首期不做多代推理。
- 不可变投影：`MappingProxyType`，赋值即 `TypeError`；`ModuleProjection` 实例 `__slots__ = ("module", "_token")` 只持两个字符串，不持有 `DatabaseManager` / engine / session / 路径 / 父对象，批准读接口全部走 `mode=ro` 连接。**但这不是进程级隔离**：bound method 的 `.__func__.__globals__` 仍指向 `projection.py` 模块全局（含 `sqlite3` / `_TOKEN_REGISTRY` / `_path_for`），可执行任意 Python 的派生模块能解析 token→db_path 并另开可写连接；`assert_read_only()` 只在自身只读连接上做写探针，属自证式断言，**不得当作只读隔离的安全证据**。彻底隔离需独立只读查询进程 + IPC 授权 + OS 级只读句柄（项目负责人方案 A 的生产部署硬前置）。

## 14. 安全边界及明确禁止事项 `[冻结]` `[规格]`

1. 禁止 App 或任何模块建立第二套权威记忆数据库。
2. 禁止 JMR / JKG / JPA 直接 INSERT / UPDATE / DELETE `memory_records` 或 `memory_candidates`。
3. 禁止把 `actor` / `actor_label` / `SERVER_ACTOR` / `required_grants_json` / 任何客户端字符串当作可信身份。
4. 禁止未经密码学验证的授权进入高权限执行流程；签名 grant 验证失败必须拒绝并记录审计。
5. 禁止绕过 P1 统一写入治理的任何写入口（治理激活时由 ORM 事件门强制）。
6. 禁止 JKG 引入 Neo4j / 图数据库 / 闭包表 / 多跳推理 / 双时间链。
7. 禁止开放 JPA L3–L5，禁止自主执行外部操作。
8. 禁止 `DROP TABLE` 作为回滚、禁止物理删除历史记忆、禁止擅自重建数据库。
9. 禁止把研究报告中的架构建议写成已实现功能；禁止把普通测试通过等同于安全验收通过。
10. 禁止宣称 RK-01（`--noconftest` 门禁全绕过）已修复；该问题保留独立状态与复验证据。

### 14.1 本轮未完成事项与风险 `[风险]` `[未完成]`

| ID | 内容 | 状态 |
|---|---|---|
| U-01 | 治理默认开关关闭；全量强制收编到应用启动路径（需改 `app/main.py`，属 P0 批次 C 禁区） | 下一批，需单独授权 |
| U-02 | `ApprovalService` 的 `SENSITIVE_PII` 双授权与 `AUTH_PASSED` 接入签名 grant | 下一批；当前保持原 fail-closed 拒绝 |
| U-03 | JMR / JKG / JPA 模块本体、JKG 三表落地、JPA 建议卡片与 HTTP 路由 | 规格已定义，代码未实现 |
| U-04 | **RK-01**：`--noconftest` 使整套 conftest 防线失效，EXIT=0 / 门禁 0 行 / 382 collected | **未修复，P0 阻塞，最终验收不通过** |
| U-05 | P0-03A 整改最终验收结论不变：整改部分完成，最终验收不通过 | 固定口径 |

---

## 附录 A · 本规格与代码/证据的对应

| 规格条目 | 源码位置 | 测试证据 |
|---|---|---|
| §3 统一写入治理 | `jme/app/governance/write_governor.py`、`jme/app/database/models.py:20` | `jme/tests/test_p1_governance.py::test_all_original_write_entry_points_are_covered_by_orm_gate` |
| §4 签名授权 | `jme/app/governance/identity.py`（复用 `migrations.py:432` 的 `grants` 表） | `test_invalid_grant_signature_is_refused` / `test_grant_replay_expiry_and_operation_binding_are_refused` |
| §8 审计 | `jme/app/governance/audit_bus.py` | `test_audit_records_carry_all_nine_fields` |
| §9 成本 | `jme/app/governance/cost_governor.py` | `test_task_budget_exhaustion_blocks_background_call` / `test_anomaly_trips_the_circuit_breaker` |
| §10 任务 | `jme/app/governance/task_registry.py` | `test_task_pause_resume_cancel_and_failure_recovery` |
| §13 投影 | `jme/app/governance/projection.py` | `test_derived_modules_cannot_modify_original_memory` / `test_original_memory_never_overwritten_by_derived_flow` |
| §11 迁移 | `jme/scripts/upgrade_to_v6.py`、`jme/app/governance/schema.py` | 整合报告 §迁移（隔离副本 7 项 + 主库实测） |
