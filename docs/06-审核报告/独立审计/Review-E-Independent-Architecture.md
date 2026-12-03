# JarvisAI 2.0 · 独立架构审查报告（Agent E）

> 审查对象：`deliverables/reports/_research/Master-Architecture-Decisions.md`（主 Agent 架构决策台账）
> 立场：独立，只找问题，不替主 Agent 润色。
> 本次为只读研究：未修改任何生产代码、数据库、环境变量、Git 状态；仅新增本文件。
> 标签口径：`[源码证据]` 带 文件路径:行号；`[实测结果]` 本次真实读取输出；`[项目文档]` 仓库内既有文档；`[架构建议]` 台账设计提案、未实现；`[未验证]` 尚未取证；`[风险]` 需人工决策。
> 核实过的事实源：`jme/app/database/models.py`、`jme/app/services/reflection/engine.py`、`jme/app/services/approval_service.py`、`jme/app/core/security_gate.py`、`jme/app/config.py`、`jme/app/main.py`、`jme/app/api/routes/memories.py`、`jme/app/api/routes/lifecycle.py`、`jme/app/services/memory_service.py`、`jme/app/services/migration_service.py`、`jme/app/services/hybrid_search_service.py`、`jme/app/services/vector_store.py`、`jme/app/database/migrations.py`、`README.md`、`docs/spec/01-项目总体架构设计.md`。

---

## ① 总体裁决

**No-Go** —— 4 项 P0 级阻断（权威规格冲突、迁移系统全量阻断、写入口非唯一、授权层建立在未验证身份之上）闭合前，本台账不可作为 P1–P5 的实施基线；四项闭合后可转 Conditional-Go。`[风险]`

判定依据不是设计细节，而是前提不成立：台账 §2 起的全部架构建立在「JME 是唯一事实底座 + 唯一写入网关 + 追加迁移可执行 + 存在可验证授权」四个假设上，而这四条与当前仓库事实逐条冲突（见 ②③⑦⑧）。`[架构建议]`

---

## ② 逐项裁决（10 项）

### 1. 是否过度设计 → **有问题（严重度：高）**

**发现**：JKG 的 10 类实体 / 10 类关系 / 双时间 / 版本链 / 闭包表 / 递归 CTE / 7 张 `jkg_*` 表，相对「个人自用的 iPhone AI 助手」超出必要，且字面违反权威规格「不为复杂而复杂」。`[项目文档]` `README.md:3`「个人自用的 iPhone AI 助手」；`docs/spec/01-项目总体架构设计.md:11` 同口径。

- `[项目文档]` `docs/spec/01-项目总体架构设计.md:26`「不为复杂而复杂……12 张业务表」；`:92`「明确不引入：……向量数据库、大型 AI 框架」；`:13`「V1.0 不做：……向量检索、工具调用与智能体」；`:297` 把向量检索列为「V2 迁移，不实现」。
- `[架构建议]` 台账 `§3.1` 一口气引入 `jkg_nodes` / `jkg_node_aliases` / `jkg_facts` / `jkg_episodes` / `jkg_fact_sources` / `jkg_graph_versions` / `jkg_fact_conflicts` 7 张表，加 `§3.2:114` 闭包表/物化路径、`§4` 的 `jmr_proposals`/`jmr_runs`、`§5.2` 的 `jpa_tasks`/`jpa_events`/`jpa_execution_results`，合计 12+ 张新表。
- `[源码证据]` 现有 schema 已 v1–v6（`jme/app/database/migrations.py:47-490`），叠加后表数量翻倍。

**可以砍掉的最小集**：

| 砍掉 | 依据 |
|---|---|
| 实体类型 10 → 3（Person / Project / Preference）；谓词 10 → 4（RELATED_TO / HAS_PREFERENCE / PARTICIPATED_IN / LOCATED_IN） | `[架构建议]` 单人助手无需 Concept/Goal/Task/Experience 等本体分层 |
| `jkg_graph_versions`、历史事实链 `SUPERSEDED` + `replaced_by_fact_id`、`as_of` 时间切片接口 `GET /jkg/query?as_of=` | `[架构建议]` 台账 `§3.1:101`、`§3.2:109-110`、`§3.3:124`；个人助手无历史事实回溯需求 |
| 闭包表、物化路径 | `[架构建议]` 台账 `§3.1`、`§3.2:114`；百~千节点规模下深度 3 的 CTE 足够 |
| `jkg_fact_conflicts` | `[架构建议]` 台账 `§3.1:102` 自述「与现有 `memory_corrections` 对齐」→ 直接复用 `jme/app/database/models.py:181-198` |
| `jkg_episodes` 的 token/cost/model/extraction_engine 全字段 → 精简为 run 水位 | `[架构建议]` 台账 `§3.1:99`；成本字段由统一 CostGovernor 承接 |
| `embedding_ref` 指向 Qdrant、图谱 RRF 分支 | `[架构建议]` 台账 `§3.1:94`、`§3.2:113`；避免与现有 FTS5/Qdrant 一致性再叠一层耦合 |

**修正建议**：JKG 最小集 = `jkg_nodes`（简化）+ `jkg_facts`（去掉版本链）+ `jkg_fact_sources`（保留「必填 `memory_id`」约束）三张表；其余全部删除。多跳推理作为独立后续任务的扩展点，不在本方案建。`[架构建议]`

---

### 2. 是否重复建设 → **有问题（严重度：高）**

**发现**：台账的「复用」一半属实、一半是又造了一套，且自相矛盾。`[架构建议]`

**(a) 真复用（成立，可保留）** `[源码证据]`
- `ReflectionEngine.summarize` / `detect_conflicts` / `suggest_merge`（`jme/app/services/reflection/engine.py:103-152`、`:155-192`、`:195-238`）、预算门禁（`:83-100`）、local 兜底（`:141-152`）：纯函数式 Draft 产出、不落库，JMR 可直接承接。
- 内容指纹与授权声明：`jme/app/services/approval_service.py:62-69` `_decode_grants`、`:84-92` `_fingerprint`、`jme/app/database/models.py:139` `required_grants_json`。
- 审计与生命周期表：`jme/app/database/models.py:147-155` `MemoryAuditLog`、`:158-178` `MemorySummary`、`:181-198` `MemoryCorrection`（含 `before_state_json`/`after_state_json`/`chosen_memory_id`）、`:201-215` `MemoryMerge`。
- 混合检索：`jme/app/services/hybrid_search_service.py:50-245`、一致性比对 `:313-333`。

**(b) 实际又造了一套** `[架构建议]` 台账 `§1.4:49` 明写「JMR proposal 直接落这些表，不新建第二套建议体系」，但：
- `§4.1:146` 又定义统一 `jmr_proposals`（含 before/after、src_memory_ids_json）——`before/after` 已被 `MemoryCorrection.before_state_json/after_state_json`（`models.py:196-197`）覆盖；
- `§4.4:165` 又开 `GET /jmr/proposals`、`POST /jmr/proposals/{id}/approve`、`.../reject` —— 与现有 `/candidates/{id}/approve`、`/summaries/{id}/review`、`/corrections/{id}/resolve`（台账 `§1.5:57`）构成**第二套审批链**；`§4.4:166` 辩解「新增统一 proposal 视图而非第二套审批链」与 `approve`/`reject` 端点自相矛盾；
- `§4.3:160` 建 `jmr_runs` 13 字段、`§5.2` 建 `jpa_tasks`/`jpa_events`/`jpa_execution_results`、`§3.1` 建 7 张 `jkg_*`。

**(c) 更严重的重复：放弃已预留的授权基础设施** `[源码证据]`
`jme/app/database/migrations.py:427` 注释明写「reserved for 003-C (Grant / device / key lifecycle)」，且已建：
- `grants`（`signature`/`nonce`/`device_id`/`key_version`/`expires_at`/`status`/`scope_json`/`policy_id`，`migrations.py:429-453`）
- `device_registry`（`public_key`/`fingerprint`/`status`/`revoked_at`，`:455-467`）、`pairing_codes`（`:468-474`）、`secret_key_versions`（`:481-487`）
- `approval_events.authentication_level`（`:409`）、`authorization_verification_result`（`:412`）

台账 `§2:70`、`§5.1:180`、`§6:233` 要另建 `AuthorizationGate`，**通篇不提这套预留体系**，等于放弃现成的签名授权基座，改用更弱的 `required_grants_json + server actor`。

**可以合并或删除的新表**：
- 删 `jmr_proposals`：直接落 `memory_summaries`/`memory_corrections`/`memory_merges`，仅追加一个 `jmr_run_id` 列（ALTER）关联 run。
- 删 `jmr_runs` 的「建议落地」职责，只保留 run 级审计；或并入 `memory_audit_logs.detail_json`（`models.py:154`）。
- 删 `jkg_fact_conflicts` → 复用 `memory_corrections`（`models.py:181-198`）。
- 删 `jkg_graph_versions` → 与第 1 项砍版本链一致。
- `jpa_events`/`jpa_execution_results` 推迟到 L4/L5 才建；L0–L2 阶段只留 `jpa_tasks`，事件水位放 `system_settings`（`models.py:52-57`）。

**修正建议**：把「复用」从口号变成**表级映射表**（新表 → 复用哪张现有表的哪些字段 / 只加哪些列），逐条消除 `§1.4` 与 `§4` 的矛盾；删除任何「新建第二套审批链」的端点与表述。`[架构建议]`

---

### 3. 是否破坏 JME → **有问题（严重度：高）**

**(1) `assert_writable` 语义被误读为访问控制门** `[源码证据]`
台账 `§1.4:44`「ORM 写入安全门……任何新调用者绕不过 flush 前检查」、`§2.1:84`「`assert_writable` 保留在 ORM 层作为最后一道门」、`§4.3:157`「作为 ORM 最后防线」。
核实：`assert_writable`（`jme/app/core/security_gate.py:198-224`）是**凭证/PII 内容扫描门**——扫描 content/summary/metadata 是否含 API key/token/密码，命中抛 `CredentialBlockedError`（`:49-63`）。它不检查调用者身份、不实现只读、不实现写入口唯一性、不区分谁能写。把它当「只读边界 / 唯一写入方」的保障，等于没有访问控制。
且它只注册在 `MemoryRecord` 与 `MemoryCandidate` 两个 ORM 类（`jme/app/database/models.py:249-250`），**新增 `jkg_*`/`jmr_*`/`jpa_*` 表根本不触发**；若这些表承载抽取文本（`jkg_facts.object_literal`、proposal 的 before/after、`jpa_execution_results.result_json`），是新的凭证泄漏面。`[风险]`

**(2) raw SQL 绕过 ORM 事件门** `[源码证据]`
`jme/app/database/models.py:246-248` 注释明确「Raw-SQL INSERTs ... are outside ORM events」；`jme/app/services/approval_service.py:301-318`、`:366-371` 即用 `session.execute(text("UPDATE ..."))`。故「任何新调用者绕不过 flush 前检查」不成立。

**(3) 迁移系统全量阻断，P1–P5 全部不可执行** `[源码证据]`
`jme/app/database/migrations.py:1-13` 文件头：「第一阶段：只读检视 + 全量阻断……本阶段不执行其中任何语句」；`apply_pending()`（`:728-740`）、`initialize()`（`:742-744`）、`rollback_v6()`（`:746-748`）、`initialize_database()`（`:751-753`）**一律抛 `MigrationBlocked`**；`jme/app/main.py:36-37`「启动阶段禁止数据库初始化、迁移与索引重建」。
因此台账 `§9:283`「新增派生表走追加迁移」、`§10:293` P1「只加派生表与只读视图」、`§10:294` P2 回滚「删除 jmr_* 派生表」、`§10:295` P3「派生表可整体作废重建」**当前既不能 CREATE TABLE，也不能 DROP 派生表**。`[风险]`

**(4)「只 ALTER 不 drop」红线冲突** `[项目文档]` `[架构建议]`
`README.md:49`「数据库只 `ALTER` 迁移，不 drop 重建」是产品红线，但：
- `migrations.py:496-516` `MIGRATION_V6_ROLLBACK_SQL` 本身含 8 个 `DROP TABLE` + 9 个 `DROP INDEX`，现有代码与红线已不一致；
- 台账 `§10:294/295` 的回滚「删除派生表 / 整体作废重建」本质是 DROP + CREATE，直接违反红线，而 `§9:283` 却声称「追加迁移符合此红线」——台账内部自相矛盾；
- `README.md:49` 是 V1.0 App `expo-sqlite` 语境（`docs/spec/01-项目总体架构设计.md:41`），是否适用于 JME 侧 Python/SQLAlchemy 迁移，台账未论证。

**修正建议**：
- 「只读连接」落实为 **DB 级** `mode=ro`（`migrations.py:608-618` 已有现成 `_readonly_uri` 可复用），在 `DatabaseManager` 层给 JKG/JMR/JPA 注入只读 session；`assert_writable` 只保留「内容扫描」本义，不再表述为访问控制门。
- 给所有承载记忆文本的派生表注册内容扫描，或明确「派生表只存 `memory_id` 引用、不存原文」。
- P0 增加硬前置：实现并解封 `apply_pending`（写 v7+ additive migration）；「删除派生表」回滚改为「停用开关 + 保留空表」以符合 `README.md:49`。
- 明确 `README.md:49` 对 JME 侧是否适用；若适用，须一并处理 `MIGRATION_V6_ROLLBACK_SQL` 的 DROP 语句。`[架构建议]`

---

### 4. 架构耦合 / 防循环 → **有问题（严重度：高）**

**发现**：台账 `§6:207-229` 的 mermaid 图是**明确的环**，且违反权威规格 `docs/spec/01-项目总体架构设计.md:154`「依赖方向（单向向下，违反即视为缺陷）」。`[项目文档]` `[架构建议]`

具体循环路径（台账 `§6` 图边）：
- `M(memory_records) → K(JKG) → R(JMR)`（`§6:211-213`）`→ G(网关)`（`§6:218` `R proposal → G`）`→ M`（`§6:220` `G 新候选→审核→M`）→ 回到 `K`/`R`（`§6:221-222`），即 **K→R→G→M→K** 环；
- 更短环：`M → R → G → M`、`M → K → G(add_fact 建议，§6:219) → M`、`P → G → M → P`（`§6:217` + `:220-222`）。

**「单向事件门 + generation 上限」是否真能防循环 → 只是声明**，逐条核实 `§6.1:236-241`：

| 规则 | 核实结果 | 标签 |
|---|---|---|
| 1 单向事件门（`§6.1:238`）：「只有用户审批通过新增 `memory_records` 才允许产生新一轮事件」 | `memory_records`（`models.py:71-100`）**无 `approved_at`/`event_id`/`origin`/`origin_run_id` 字段**；`source_candidate_id`（`:100`）仅审批流行非 NULL，但 `POST /memories` 与 `/import` 新建行同样 NULL，与「历史行」无法区分。JMR 增量判据是 `memory_records.created_at/id` watermark（台账 `§4.2:137`），**会把非审批路径新增的记忆也消化掉**。判定依据在数据模型上不存在 | `[源码证据]` `models.py:71-100`、`memories.py:111-116`、`migration_service.py:424-446` |
| 2 代数上限 `generation > 3`（`§6.1:239`） | `generation` 仅出现在 `jpa_tasks`（`§5.2:185`）；`jkg_facts`/`jkg_episodes`/`jmr_proposals`/`jmr_runs` 字段清单（`§3.1`、`§4.3:160`）**均无 `generation` 与 `origin_run_id`**。跨 K→R→P 传递无任何列承载代数，上限无从执行 | `[架构建议]` |
| 3 `run_id` 幂等 + `dedupe_key`（`§6.1:240`） | `dedupe_key` 仅在 `jpa_tasks`（`§5.2:185`）定义；`run_id` 幂等只防「同一 run 重跑」，不防「不同 run 因新事件再次触发」 | `[架构建议]` |
| 4 全局串行（`§6.1:241`） | 引用 `docs/spec/01-项目总体架构设计.md:103` 串行写队列，但那是 **App `expo-sqlite` `withExclusiveTransactionAsync`**（`:41`、`:103`），非 JME 侧；`jme/app/main.py` 为 FastAPI 同步 def 路由，`DatabaseManager` 未见全局写队列。属跨端误用 | `[项目文档]` `[源码证据]` |

**修正建议**：
- `memory_records` 增加 `origin` 枚举（APPROVAL / DIRECT_CREATE / IMPORT / DERIVED）与 `origin_run_id`，或改用 `approval_events` 左连接判定；事件门只认 `APPROVAL`。
- **所有**派生表统一加 `generation`/`origin_run_id` 并在写入路径强制校验，而非只写在 `jpa_tasks`。
- 把 `§6` 依赖图改为单向 DAG：JKG/JMR 只依赖 M，P 只依赖 K/R/M 的只读投影，G 是唯一回写点；删除或显式标注成环的边并给出拓扑序。
- JME 侧用 `BEGIN IMMEDIATE` / 单连接写队列实现串行，不再引用 App spec。`[架构建议]`

---

### 5. 安全漏洞 → **有问题（严重度：高）**

**(1) 存在 3 个写 `memory_records` 的入口，其中 2 个绕过审批/授权** `[源码证据]`

| 入口 | 路径 | 授权检查 |
|---|---|---|
| `ApprovalService.review` → `_commit_atomic` | `jme/app/services/approval_service.py:247-389` | 唯一走 `required_grants_json`（`:190-194`）、`content_fingerprint`（`:199-205`）、UNKNOWN 恢复（`:118-154`）的入口 |
| `POST /api/v1/memories` → `MemoryService.create` | `jme/app/api/routes/memories.py:111-116` → `jme/app/services/memory_service.py:138-193` | **只调 `assert_writable` 内容扫描（`:146-153`），无 candidate / approval / grants / 审批状态机**；`actor` 默认 `ACTOR_SYSTEM = "system"`（`:30`、`:139`）；直接 `repo.create(record)`（`:182`）。`PATCH`/`DELETE` 同理（`:228-342`） |
| `POST /api/v1/memories/import` → `MigrationService.import_document` | `jme/app/api/routes/lifecycle.py:392-402` → `jme/app/services/migration_service.py:311-676` | **批量写 `MemoryRecord`（`:424-446`），允许客户端指定 `id`/`status`/`created_at`/`importance`/`confidence`/`metadata`**；只做 `scan_import_row` 凭证扫描（`:399`）；`actor` 是 `payload.get("actor") or "user"`（`lifecycle.py:397`）客户端声明，直接写进 `memory_audit_logs.actor`（`migration_service.py:453`） |

→ 台账 `§2:69`「JME 统一写入层……是唯一能改 `memory_records` 的入口」、`§2.1:82`、`§6:231`「写原始记忆只有网关」**与现状不符**；`§10:293` P1 验收「写入口唯一性测试」在现状下必然失败，而台账未列「收编/封堵 `POST /memories` 与 `/import`」这个动作。**这就是可以绕过授权写 `memory_records` 的路径，且已存在。** `[风险]`

**(2) `actor_label` 是未验证客户端声明，会被误当身份** `[源码证据]`
- `jme/app/services/approval_service.py:103-106` 文档串明写「`actor_label` is an UNVERIFIED client claim, never an identity」；`_prepare_intent`（`:221-245`）把它存入 `approval_events.client_actor_claim`（`migrations.py:408`），`authentication_level` 默认 `'API_TOKEN_SHARED'`（`:409`），`authorization_verification_result` 默认 `'NOT_VERIFIED'`（`:412`）。
- `_confirm`（`approval_service.py:391-404`）明确「Authorization was never cryptographically verified in this phase, so it stays NOT_VERIFIED - a successful DB commit must never be reported as a verified human authorization」；`SERVER_ACTOR = "server:user-approval"`（`:48`）是**固定字符串标签**，不是身份。
- `jme/app/core/security_gate.py:35-40` 更明确 `AUTH_PASSED`「reserved for 003-C; never emitted by 003-B1 code」。

台账 `§2:70`「单一授权层 = AuthorizationGate（复用 `required_grants_json` + server actor + 审批状态机）」、`§5.1:180` L4 把这三样当授权依据，是**把未验证声明与固定标签当身份**：
- `required_grants_json`（`models.py:139`）是「**需要**哪些 grant」的**需求声明**（`required_grants_for` 返回 `["USER_APPROVAL","SENSITIVE_PII"]`，`security_gate.py:281-287`），不是「已授予」凭证；`approval_service.py:190-194` 对含 `SENSITIVE_PII` 的候选**直接抛 `PiiAuthorizationRequiredError`**（注释 `:192-193`「003-C will validate signed, server-issued grants. Until then no server-verified grant exists, so PII stays blocked」），即当前**不存在服务端验证通过的授权**。
- 审批状态机只记录 DB 事务结果（`transaction_result`/`operation_result`），`_confirm` 明确它不等于授权验证。
- 结论：L4/L5 若按台账实现，等于用「共享 API token + 客户端自报 actor + 需求声明 + 固定字符串」冒充「显式授权」，无身份、无签名、无不可否认性。`[风险]`

**(3) 忽略 v6 已预留的签名授权体系** `[源码证据]`
`migrations.py:429-487` 的 `grants`/`device_registry`/`pairing_codes`/`secret_key_versions`（注释 `:427`「reserved for 003-C」）已具备 `signature`/`nonce`/`public_key`/`expires_at`/`status`。正确做法是**启用并对接这套体系**，而非另建 `AuthorizationGate` 用 `required_grants_json` 替代。

**(4) 认证层只有共享 token** `[源码证据]`
`jme/app/main.py:75` `build_token_dependency(settings)` 基于 `settings.api_token`；所有 `/api/v1/*` 统一 `Depends(token_dependency)`（`:92`/`:97`/`:104`/`:109`/`:117`/`:122`/`:127`）。即只有「一个共享密钥」，无用户/设备/会话身份（`migrations.py:409` `API_TOKEN_SHARED` 印证）。`§5.3:197`「L4/L5 执行前展示『谁发起』」在当前认证层没有可信来源。

**(5) 9 项审计字段覆盖度** `[未验证]` `[架构建议]`
台账 `§4.3:160` 声称 `jmr_runs` 13 字段「任务书要求的 9 项全部覆盖」，但未列出 9 项分别是什么、逐项映射；任务书正文未随审查材料提供，**无法核实**。可核实的是：`jmr_runs` 表当前**不存在**（`migrations.py` v1–v6 无此表）；现有 `MemoryAuditLog`（`models.py:147-155`）只有 `action/actor/detail_json/created_at`，**无 `token_in`/`token_out`/`cost_cny`/`run_id`/`generation`/`input_range`/`output_hash`/`failure_reason`**；`approval_events`（`migrations.py:398-418`）亦无成本字段。故「9 项覆盖」既无表可实现，也无字段承接。

**(6) 外部执行幂等与补偿** `[架构建议]`
`§5.2:188`「有外部副作用的执行必须带幂等键与补偿记录」、`§5.3:196` 提 `max_retries`/UNKNOWN 恢复，但 `jpa_execution_results`（`§5.2:187`）字段清单**无幂等键、无补偿记录列、无补偿状态机**；`ApprovalService.recover_unknown`（`approval_service.py:118-154`）只做审批事件收敛，不做外部副作用补偿。L4「调用工具」执行后崩溃无补偿路径。仍是声明级。`[风险]`

**(7) `required_grants_json` 可伪造** `[源码证据]`
`_decode_grants`（`approval_service.py:62-69`）对解析失败一律回退 `["USER_APPROVAL"]`；该字段来自客户端可控的 `memory_candidates`，无法作为服务端授权判定依据。

**修正建议（可执行）**：
1. P0 做「写入口收敛」：把 `POST /memories`、`PATCH/DELETE /memories/{id}`、`POST /memories/import` 收编进统一网关（改为只写 `memory_candidates` 走审批流，或强制 `AuthorizationGate` + 写 `approval_events`）；给出「写入口唯一性测试」具体断言：枚举所有 `MemoryRecord(` 构造点，断言每条都经 `ApprovalService`。
2. 用 v6 预留表实现服务端签名授权，校验 `signature`/`nonce`/`expires_at`/`status`；**禁止**把 `actor_label`/`decided_by`/`SERVER_ACTOR`/`required_grants_json` 当身份或授权凭证。
3. 纠正 `assert_writable` 语义表述；访问控制由 DB 只读连接 + 网关承担。
4. 给 `jpa_execution_results` 增加 `idempotency_key`(UNIQUE)、`compensation_status`、`compensation_ref`、`attempt`，实现 L4 补偿事务；列出 9 项审计字段后逐项映射到具体列。
5. 承载记忆文本的派生表注册内容扫描，或只存 `memory_id` 引用。

---

### 6. 更低成本的实现方式 → **有问题（严重度：中；属降本机会）**

| 替代 | 做法 | 省掉什么 | 损失什么 | 适用条件 |
|---|---|---|---|---|
| **A 不建图，纯 FTS5 + 标签表** | 复用 `memory_records_fts`/`memory_records_fts_zh`（`migrations.py:104-133`、`:146-175`）与 `memory_records.metadata_json`（`models.py:88`），加一张 `jkg_tags(memory_id, tag, tag_type)`；关系用 FTS5/LIKE + 应用层二跳组装 | 7 张 `jkg_*`、递归 CTE、闭包表、双时间、`as_of` 切片、rebuild/consistency 接口、实体消歧流水线；**整个 P3 阶段**（台账自评 P3「高」，`§10:295`） | 无多跳推理、无时间切片、无结构化来源保证、消歧靠人工 | 单人、记忆 < 数千条、以「关键词找记忆」为主——正是 `README.md:3` 的场景 |
| **B 不做 sleep-time / 事件触发，只做定时批量或手动触发** | JMR 只保留 `POST /jmr/runs`（复用 `engine.py:103-238` 三函数），删除 `§4.2:152` 三类触发、`§6.1` 事件门与 generation、`jpa_events` 事件表与消费水位、heartbeat/event/prediction 触发类型 | 事件表、watermark 增量、单写队列、防循环四条规则（第 4 项环与代数上限问题一并消失）、后台常驻资源 | 无实时主动提醒、无需求预测/机会识别、整理延迟到手动或每日一次 | `auto_save_enabled=False`（`config.py:89-92`）已是既有约定、默认全 OFF；`§4.2:152` 自承 sleep-time「不是常驻自主 Agent」且标 `[未验证]`；`§5.3:195` 每日触达上限默认 3 |
| **C JPA 只做 L0–L2** | 只实现 `§5.1` L0 被动 / L1 只读分析 / L2 建议卡片（不执行写操作），删除 L3 状态机、L4 授权执行、L5 自动执行及 `jpa_execution_results`、`/jpa/tasks/{id}/authorize|execute`、`/jpa/executions/{id}/result` | **整个 P5 阶段**（台账自评「高」）、全部授权/签名/补偿/幂等工程、外部副作用风险面、第 5 项最重的安全漏洞 | 无自动执行能力 | 与 `docs/spec/01-项目总体架构设计.md:13`「不做工具调用与智能体」、`:295`「智能体 V1 不实现」完全一致，是**唯一不与权威规格冲突**的 JPA 范围 |
| **D（附加）不把图谱分支塞进 HybridSearchService** | 图谱结果走独立 `GET /jkg/query`，由调用方决定是否合并 | 融合层改动 + 2 个 pydantic schema 变更 + 回归面；默认权重 0 的分支属死代码 | 无统一 RRF 排序 | `§3.2:113`「权重默认 0」时必然成立；`hybrid_search_service.py:130-133` `max_rrf`、`:158-162` RRF 公式、`:217-231` `HybridSearchResultItem`、`:235-244` `HybridSearchMeta` 全部硬编码两分支，加第三分支不是「加个权重」 |

`[架构建议]` + `[源码证据]`（`migrations.py:104-175`、`config.py:89-92`、`hybrid_search_service.py:50-245`）+ `[项目文档]`（`docs/spec/01:13/:295`）

---

### 7. 双底座问题 → **有问题（严重度：高；台账判断不正确）**

**发现**：台账 `§1.3:35` 把它列为 `[风险]`、`§11` 第 1 项列为「必须由用户决策」，要求评估「是否正确 / 是否应在本方案内给出收敛路径而不是只上报」。裁决：**判断不正确，且台账已自相矛盾地做了默认**。`[项目文档]` `[架构建议]`

- 权威规格里**根本不存在 JME 服务端**：`README.md:3`「无自建服务端」、`docs/spec/01-项目总体架构设计.md:19`「本地优先，不依赖自建服务器」、`:41` 数据库是 `expo-sqlite`、`:113-152` 架构图只有 App 三层 + expo-sqlite/Keychain/文件系统 + 模型服务商 HTTPS，**无任何后端**。`:23`「独立的 `memories` 与 `memory_candidates` 表」、`:224` 写 `memory_candidates`、`:297`「`memories` 增加 `embedding` BLOB（V2 迁移）」表明记忆权威在 **App 侧**。`README.md:10` 明确 `docs/spec/README.md` 是「V1.0 技术规格（权威）」，`docs/spec/01:5`「与本文冲突时以产品红线为准」。
- 因此这不是「两套底座并存待收敛」，而是**一个规格外的后端（JME）已建成**（`jme/app/config.py:69-70` `host/port`、`jme/app/main.py:89-128` 挂载 `/api/v1/*`），且台账 `§1.3:35` 已「默认以 JME 为记忆权威底座……把 App 侧定位为客户端/展示层」——等于**推翻权威规格的架构分层**，却只在 `§11` 轻描淡写列为待决策。
- 矛盾点：`§1.3:35` 已默认 JME 为权威，`§11` 第 1 项又问「双底座如何收敛」——既已默认又上报待决，主 Agent 自己没定。
- 影响：`§2:67`「唯一事实底座 = JME 原始记忆」、`§6` 全图、P1–P5 全建立在这个未裁定且与权威文档冲突的默认上；若用户裁定以 App 为准，`§2` 起全部作废。

**修正建议**：**不应只上报，必须在方案内给出收敛路径并作为 P0 硬前置**。`[架构建议]`
- 路径 1（升版）：用户裁定 V1.0.1 规格升版 → 修订 `docs/spec/README.md` 与 `01-项目总体架构设计.md`，正式纳入 JME 服务端 / Qdrant、expo-sqlite 降级为客户端缓存，同步修正 `README.md:3/:32`、`docs/spec/01:3/:13/:26/:92/:295/:297` 全部冲突表述，作为 P0 交付物。
- 路径 2（废止）：用户裁定维持 V1.0.1 → JME 为规格外产物，2.0 方案改为在 App expo-sqlite 上实现，`§2` 起重写。
- 裁定前 P1–P5 不得启动；删除 `§1.3:35`「本台账默认以 JME 为记忆权威底座」这句未授权默认，或明确标注为「待裁定假设」而非结论。

---

### 8. 文档一致性 → **有问题（严重度：高）**

**冲突矩阵**（`[项目文档]` ↔ `[源码证据]`）：

| 文档 | 现状 |
|---|---|
| `README.md:32`「代码尚未开始」、`docs/spec/01:3`「代码尚未开始」 | `jme/app/**` 数千行已实现代码；git log 已到 JME-5（台账 `§1.1:14`） |
| `README.md:3`「无自建服务端」 | `jme/app/config.py:69-70` `host/port`、`jme/app/main.py:89-128` 挂载 9 组 `/api/v1/*` 路由 |
| `docs/spec/01:13`「不做向量检索、工具调用与智能体」、`:92`「明确不引入向量数据库、大型 AI 框架」、`:26`「12 张业务表 / 不为复杂而复杂」、`:295`「智能体 V1 不实现」、`:297`「向量检索 V2 迁移，不实现」 | `jme/app/config.py:97-105` 向量配置、`jme/app/services/vector_store.py:79-83` Qdrant、`jme/app/services/hybrid_search_service.py:50-245` 混合检索、台账 JKG/JMR/JPA 三大模块 |
| `docs/spec/01:154`「依赖方向单向向下，违反即视为缺陷」 | 台账 `§6` 闭环图（第 4 项） |
| `README.md:49`「只 ALTER 不 drop 重建」 | `migrations.py:496-516` DROP 回滚脚本、台账 `§10:294/295`「删除派生表 / 整体作废重建」 |

**影响评估**：
1. **验收无依据**：`docs/spec/01:28`「每个功能有验收标准」、`README.md:10` 指定 spec 为权威。规格未升版前，JKG/JMR/JPA 在权威文件里是「明令不做」，`§10:293-297` 的验收标准没有合法依据，任何「验收通过」都可被规格推翻。`[项目文档]`
2. **基线混乱**：台账 `§1.1:18` 已实测 40+ 未提交改动、HEAD 停在 JME-5 但工作区含 JME-6 与安全治理批次；叠加「代码尚未开始」，后续开发者无法判断以文档 / HEAD / 工作区哪份为准。`[实测结果]`
3. **权威链断裂**：`docs/spec/01:5` 规定冲突以 `docs/PROJECT.md` 第 6 节产品红线为准，`README.md:11` 规定初稿与 spec 冲突以 spec 为准。台账 `§11` 把「规格是否升版」与「排期/预算/白名单边界」等配置项并列为 10 项人工决策之一，**弱化了其阻断性**——它不是可选项，是 P0 前置阻塞。`[架构建议]`
4. **既有正面约束被丢弃**：`docs/spec/01:154` 单向依赖、`:103` 串行写队列、`:41` expo-sqlite、`README.md:45-49` 产品红线（Key 只进 SecureStore、价格来自数据库表、预算不足不静默放行、路由只向低价降级、只 ALTER 不 drop）是可直接复用的工程约束；台账只引用了 `:47`/`:103`/`:49` 三条，未系统对齐。`[项目文档]`

**修正建议**：P0 增加「文档一致性批次」独立可验收交付物：产出冲突矩阵并逐条给出「改文档 / 改代码 / 标注废弃」处置，产出升版后的 spec 与 README；把 `§11` 第 2 项提升为 **P0 唯一硬门槛**，其余 9 项作为配置项并行；按 `§1.1:19` 由用户提交或明确冻结工作区，并在台账写明 2.0 基线（哪个 commit / 哪份文档）。`[架构建议]`

---

### 9. 成本与可运维性 → **有问题（严重度：中）**

- **单写队列跨端误用**：`§6.1:241` 引用 `docs/spec/01:103` 串行写队列，但那是 App `expo-sqlite` `withExclusiveTransactionAsync`（`:41`/`:103`）；JME 侧 `jme/app/main.py` 为 FastAPI 同步 def 路由，`DatabaseManager` 未见全局写队列。后台 run 与前台 API 并发写会触发 `database is locked`（`docs/spec/01:103` 自述该失败）。`[项目文档]` `[源码证据]` `[架构建议]`
- **Qdrant 嵌入式独占**：`jme/app/services/vector_store.py:4`、`:79-83` `QdrantClient(path=...)` 为本地文件模式（`:4`），对 `data/qdrant`（`config.py:116-119`）单进程独占；`§6.1:241` 只谈 SQLite 单写队列，**完全没提后台 run 与前台服务同时打开 Qdrant 路径的锁冲突**；`§8:267`「Qdrant 不可用 → FTS5 兜底」只覆盖「不可用」，不覆盖「锁冲突」。`[源码证据]` `[架构建议]`
- **embedding 资源未计入成本**：`config.py:99-101` `fastembed` + `BAAI/bge-small-zh-v1.5` + 512 维、`:122-123` `models_cache_dir=data/models`，首次运行需下载并常驻模型；`hybrid_search_service.py:247-311` `rebuild_index` 全量重 embedding（chunk 32）。`§7` 成本治理只谈 LLM token 预算（`config.py:85`），**未算 embedding 模型下载/内存常驻/全量 rebuild 的 CPU 与时间**，也未算 JKG 抽取 + JMR 反思 + JPA 预测叠加后的模型调用总量；`§7:257` 只把「账本统一口径」列为人工决策，无容量估算。`[源码证据]` `[架构建议]`
- **故障面叠加**：现有 SQLite + 2 张 FTS5 虚表（`migrations.py:104-175`）+ Qdrant 本地文件 + embedding 模型已是四套持久化/资源；再加 12+ 派生表 + 后台任务 + 事件表 + 3 类触发器 + rebuild/consistency，故障面（锁、孤儿点、版本残留、run 卡死、generation 溢出）显著扩大，而 `§8` 故障表仅 6 行且 4 行为 `[架构建议]`（未实现）。`[架构建议]`
- **递归 CTE 深度与扇出**：`§3.2:114` 复杂度标注 O(平均度^k) + 限深度 3 + 高度数节点扇出上限**判断正确**（可保留），但闭包表/物化路径对百~千节点属过度。`[架构建议]`

**修正建议**：JME 侧实现真正写串行化（`BEGIN IMMEDIATE` / 单连接队列）并给后台 run 独立连接与超时；明确 Qdrant 本地模式单进程约束（前后台共用同一 `VectorStore` 实例，或 `:memory:` 仅用于离线 rebuild，`vector_store.py:79`），把「锁冲突」加入 `§8` 故障表；`§7` 增加非 LLM 成本口径（模型体积/内存、rebuild 耗时上界、三模块并发调用上限）并给出单机资源预算数值，而非只标「相对复杂度」（`§10:300`）；采纳替代 B/C 后多数故障面自然消失。`[架构建议]`

---

### 10. 验收可执行性 → **有问题（严重度：中；若作放行依据则为高）**

**发现**：台账 `§10:290-297` 的验收标准多数是**不可测的空话 / 全称否定命题**。`[架构建议]`

| 阶段 | 验收标准 | 可测性 | 问题 |
|---|---|---|---|
| P0 | 「决策台账签署、基线 commit 明确」 | 部分 | 「签署」无主体/格式/产物；「基线 commit 明确」可测，但 `§1.1:18` 显示 40+ 未提交改动未冻结 |
| P1 | 「原有 JME 测试全绿；写入口唯一性测试；预算不足不放行」 | 部分 | 「测试全绿」未指明套件路径/命令/基线数；「写入口唯一性测试」在现状下必然失败（第 5 项 3 个写入口）；「预算不足不放行」无断言（哪个接口/预算值/期望状态码） |
| P2 | 「12 步流程可跑通；原始记忆零覆盖；审计字段齐全；成本有上限」 | 弱 | 「12 步」是 `§4.1` 设计稿，当前无 `jmr_runs` 表；「审计字段齐全」未列清单（第 5 项）；「成本有上限」无数值 |
| P3 | 「每条 ACTIVE fact 可 trace 到 memory_id；冲突不自动裁决；深度上限生效」 | **中等（§10 里最好）** | 三条相对可测，但需给出具体 SQL 断言与 CTE 深度参数 |
| P4 | 「用户可查看/暂停/取消；冷却与去重生效；L2 零副作用」 | 弱 | 「冷却与去重生效」无参数（冷却时长、dedupe_key 生成规则）；「零副作用」未定义检查面 |
| P5 | 「授权检查不可绕过；执行全审计；失败可终止」 | 弱/不可测 | 「不可绕过」是**全称否定命题**，有限测试无法证明，只能靠「写入口枚举 + 代码审计」（第 5 项已给可测替代）；「执行全审计」无字段清单；「失败可终止」无超时/重试数值 |

核心问题：
1. `§10:300` 诚实承认「不得编造人日或费用数字」，但同理**验收标准也没给任何可判定的数值/命令/断言**。`[架构建议]`
2. 与权威规格 `docs/spec/01:28`「每个功能有验收标准」、`:301-313` 非功能目标（60fps / 100ms / 2s / 50ms / 30ms / 200ms / 15s **都带数值 + 测量方法**）相比，台账 `§10` 的验收标准明显退化，**一条数值都没继承**。`[项目文档]`
3. 多数验收标准依赖尚未实现且当前不可迁移的表（第 3 项 `MigrationBlocked`），即使想测也无对象。`[源码证据]` `migrations.py:728-753`

**修正建议**：每条改写为「命令 / 断言 / 期望值」三元组。示例：「写入口唯一性」→ 枚举所有 `MemoryRecord(` 构造点，断言每条位于 `ApprovalService._commit_atomic` 内且 `POST /memories` 改走 candidate；「P3 trace」→ `SELECT COUNT(*) FROM jkg_facts f LEFT JOIN jkg_fact_sources s ON s.fact_id=f.fact_id WHERE f.status='ACTIVE' AND s.memory_id IS NULL` 期望 0；「深度上限」→ 构造深度 4 链，断言 `GET /jkg/query?depth=4` 被拒。继承 `docs/spec/01:301-313` 的数值化风格，P1–P5 各给至少 1 个可测指标；P5 去掉「不可绕过」这类不可证伪表述，改为「列全写入口 + 每个入口的授权前置」。`[架构建议]`

---

## ③ 必须修改清单（按优先级，最多 8 条）

1. **[P0 阻断] 解决权威规格冲突**：升版 `docs/spec/README.md`、`01-项目总体架构设计.md`、`README.md`（或废止 JME 方案重写），删除 `§1.3:35` 未授权的「默认 JME 为权威底座」，双底座收敛路径写入方案正文而非只上报；裁定前 P1–P5 不得启动。对应第 7、8 项。
2. **[P0 阻断] 解封迁移系统**：实现 `MigrationRunner.apply_pending` 与 v7+ additive migration，明确「删除派生表」回滚改为停用开关（符合 `README.md:49`）；此前 P1–P5 全部不可执行。对应第 3 项。
3. **[P0 阻断 / 安全] 收敛写入口**：收编 `POST /memories`、`PATCH/DELETE /memories/{id}`、`POST /memories/import` 进统一网关，给出「写入口唯一性」可测断言。对应第 5 项。
4. **[P0 阻断 / 安全] 重建授权层**：启用 v6 预留的 `grants`/`device_registry`/`secret_key_versions`（`migrations.py:429-487`）做签名授权，禁止把 `actor_label`（`approval_service.py:103-106`）、`SERVER_ACTOR`（`:48`）、`required_grants_json`（`models.py:139`）当身份/授权凭证；纠正 `assert_writable` 语义表述。对应第 3、5 项。
5. **[P1] 砍掉过度设计**：JKG 最小集 3 张表 + 3 类实体/4 类谓词，删闭包表、版本表、冲突表、双时间历史链、`as_of` 接口、图谱 RRF 分支。对应第 1、6 项。
6. **[P1] 消除重复建设**：删 `jmr_proposals`（落 `memory_summaries`/`corrections`/`merges`）、删第二套 `/jmr/proposals/{id}/approve` 审批链、删 `jkg_fact_conflicts`，产出「新表 → 复用现有表字段」映射表。对应第 2 项。
7. **[P1] 修防循环**：`memory_records` 加 `origin`/`origin_run_id`，所有派生表统一加 `generation`/`origin_run_id`，`§6` 依赖图改单向 DAG（符合 `docs/spec/01:154`），JME 侧实现真正写串行化。对应第 4、9 项。
8. **[P1] 验收标准数值化**：`§10` 每条改写为「命令/断言/期望值」，继承 `docs/spec/01:301-313` 可测量风格；P5 去掉「不可绕过」等不可证伪表述。对应第 10 项。

---

## ④ 可以保留的设计

- `[源码证据]` **复用 `ReflectionEngine` 三函数 + 预算门禁 + local 兜底**（`engine.py:103-238`、`:83-100`、`:141-152`、`:138-152`）：台账里最扎实、真能复用的部分，纯函数式、不落库，JMR 直接承接无需改引擎。
- `[源码证据]` **沿用 `DataEnvelope`/`ListEnvelope` + `APIRouter(tags=...)` 风格**（`memories.py:37/:63/:111/:116`、`lifecycle.py:382/:387`、`main.py:89-128` 统一前缀与 token 依赖）：`§1.5:58` 的接口规范成立，「不为示例清单硬凑接口」是对的。
- `[源码证据]` **dry-run 差异报告范式**（`lifecycle.py:382-389` `preview_import` 纯计算不写库、`hybrid_search_service.py:247-311` rebuild）：作为 rebuild 前置的「先预览再授权」思路成立——注意只能借用 `/import/preview`，`/import` 本身是全量写入端点（`migration_service.py:424-446`），台账 `§3.3:126`/`§1.4:52` 把它当「dry-run 范式」是引用误读。
- `[源码证据]` **`ApprovalService` 的 UNKNOWN 恢复与原子事务范式**（`approval_service.py:1-17`、`:118-154`、「绝不凭异常声称已回滚」）：作为后台任务失败恢复范式成立（仅适用于审批事件，不能直接当外部副作用补偿，见第 5 项）。
- `[源码证据]` **默认全 OFF 的既有约定**（`config.py:89-92` `auto_save_enabled=False`，注释「旧的置信度自动批准路径已完全移除」）：`§7:255`「模块级开关默认全 OFF」与现状一致，保留。
- `[架构建议]` **「派生数据可丢弃重建、原始记忆不可变」总体原则**（`§2.1:85`）：方向正确，与 `docs/spec/01:24`「流水仅支持作废」、`:25`「只允许追加迁移」精神一致，保留（须先解决第 3 项迁移不可执行）。
- `[架构建议]` **来源追溯硬约束**（`§3.2:111` 每条 ACTIVE fact ≥1 个 `memory_id` 来源、`§6.2:245` 无源 fact 不进入检索与决策）：整套设计里最有价值且可测的一条，保留并作为 P3 验收核心。
- `[架构建议]` **递归 CTE 深度上限 3 + 复杂度标注 O(平均度^k) + 扇出上限**（`§3.2:114`）：技术判断正确，保留（闭包表可砍）。
- `[源码证据]` **LLM 失败降级 local、Qdrant 不可用降级 FTS5**（`engine.py:138-152`、`hybrid_search_service.py:87-88/:94-113`）：现有代码已实现，`§8:265/:267` 沿用成立。
- `[架构建议]` **`§10:300`「不编造人日/费用数字」、`§12`「未修改任何生产代码/数据库/Git 状态」的诚实口径**：保留。

---

## ⑤ 仍属人工决策、审查无法代替的事项

- `[风险]` 记忆权威数据源最终裁定（JME 服务端 vs App expo-sqlite）与 V1.0.1 规格是否升版——产品/契约决策，审查只能指出冲突与收敛路径，不能代用户改权威文档。
- `[风险]` 研究基线冻结方式（`§1.1:18` 的 40+ 未提交改动、JME-6 与安全治理批次如何提交/丢弃）。
- `[风险]` P0 数据安全治理最终验收结论与放行时间（涉及外部验收主体）。
- `[风险]` L4/L5 白名单边界与「是否允许任何外部副作用」——安全策略取舍；审查只能给出「当前认证层无身份基础」的技术结论。
- `[风险]` 成本账本统一口径（App 侧 `docs/spec/06` vs JME `llm_budget_cny`，`§7:257`）与排期/预算量级。
- `[风险]` 商业化路径与各开源项目许可证接受度（依赖 Agent D / kg-researcher 等源码取证，属 `[未验证]`）。
- `[未验证]` 是否引入图数据库 / sleep-time 是否有可复用开源实现（`§9:284`、`§4.2:152` 均标 `[未验证]`，待 Agent A/B/C 回传）。
- `[风险]` 是否进入下一阶段开发（`§11` 第 10 项，本任务结束即停）。
- `[未验证]` **「任务书要求的 9 项审计字段」具体清单**——任务书正文未随审查材料提供，无法逐项核对 `§4.3:160`「全部覆盖」结论；需提供任务书原文后复核。
