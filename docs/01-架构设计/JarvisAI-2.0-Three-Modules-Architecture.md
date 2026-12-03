# JarvisAI 2.0 · 三大模块架构设计（JKG / JMR / JPA）

> 文档性质：**只读研究阶段产出的架构设计提案，未实现、未落地、未修改任何生产代码或数据库。**
> 标签：`[源码证据]` 当前仓库源码 文件路径:行号；`[实测结果]` 本次真实命令/读取输出；`[项目文档]` 仓库内既有文档；`[架构建议]` 设计提案；`[未验证]` 未取证；`[风险]` 需人工决策。
> 证据台账：`deliverables/reports/_research/Master-Architecture-Decisions.md`。开源项目源码证据见 `JarvisAI-2.0-OpenSource-Research.md` 与 `_research/Research-A/B/C-*.md`。

---

## A. 独立架构审查裁决（Agent E，已并入本文）

`[架构建议]` **裁决：No-Go**。`_research/Review-E-Independent-Architecture.md`（独立审查，只读）认定：本文初版 §1 之后的设计建立在四条与当前仓库事实冲突的假设上——「JME 是唯一事实底座」「存在唯一写入网关」「追加迁移可执行」「存在可验证授权」。前提不成立，属结构性缺陷而非细节缺陷；**4 项 P0 阻断闭合后可转 Conditional-Go**。

### A.1 四项 P0 阻断（`[源码证据]` 均由审查 Agent 核实）

| # | 阻断 | 证据 |
|---|---|---|
| B1 | 迁移系统全量阻断，P1–P5 均不可执行 | `jme/app/database/migrations.py:1-13` 文件头写明「第一阶段只读检视 + 全量阻断」；`:728-740` `apply_pending`、`:742-744` `initialize`、`:746-748` `rollback_v6`、`:751-753` `initialize_database` 全抛 `MigrationBlocked`；`jme/app/main.py:36-37` 启动禁止迁移 |
| B2 | 「唯一写入网关」在现状下不成立 | 实际有 3 个写 `memory_records` 的入口：`approval_service.py:247-389` `_commit_atomic`（唯一走 `required_grants_json`）、`jme/app/api/routes/memories.py:111-116` → `jme/app/services/memory_service.py:138-193` `MemoryService.create`（无 candidate/approval/grants，actor 默认 `system`，`:30`/`:139`）、`jme/app/api/routes/lifecycle.py:392-402` → `jme/app/services/migration_service.py:424-446` `import_document`（批量写且允许客户端指定 `id/status/created_at/metadata`，actor 取自 payload） |
| B3 | 授权层无可信身份，且放弃了已预留的签名授权体系 | `approval_service.py:103-106` 明写 `actor_label` 是「UNVERIFIED client claim, never an identity」；`:391-404` `_confirm` 明确授权从未密码学验证、保持 `NOT_VERIFIED`；`:48` `SERVER_ACTOR` 是固定字符串；`models.py:139` `required_grants_json` 是「需要哪些 grant」的需求声明（`core/security_gate.py:281-287`）；`migrations.py:427-487` 已预留 `grants(signature/nonce/expires_at/status)`、`device_registry(public_key)`、`secret_key_versions`，注明 reserved for 003-C；认证只有共享 `api_token`（`main.py:75`/`:92`） |
| B4 | `assert_writable` 不是访问控制 | `core/security_gate.py:198-224` 是凭证/PII 内容扫描，不查身份、不实现只读、不实现写入口唯一性；只注册在 `MemoryRecord` / `MemoryCandidate`（`models.py:249-250`），新增 `jkg_*` / `jmr_*` / `jpa_*` 表不触发；`models.py:246-248` 注释承认 raw SQL 绕过 ORM 事件，`approval_service.py:301-318` 即为实例 |

### A.2 其他必须修正的问题

- `[架构建议]` **回滚策略违反产品红线**：`README.md:49`「只 ALTER 迁移，不 drop 重建」，而初版 §8/§10 写「删除 `jmr_*` 派生表」「`jkg_*` 整体作废重建」；`migrations.py:496-516` 已含 8 个 `DROP TABLE`。本文已改为「停用开关 + 保留表 + 逻辑作废」，不做物理删除。
- `[架构建议]` **防循环规则缺数据模型支撑**：`memory_records`（`models.py:71-100`）无字段区分「审批通过 / 直接创建 / 导入」，watermark 会消化非审批新增；`generation` 初版只写在 `jpa_tasks`；初版引用的串行写队列来自 App 侧 `docs/spec/01-项目总体架构设计.md:103`，不是 JME 侧。本文已改为先补 `origin` / `origin_run_id` / `generation` 字段再谈防循环。
- `[架构建议]` **双底座被悄悄默认**：初版 §0.1「默认以 JME 为记忆权威底座」与 §9「列为人工决策」自相矛盾；`README.md:10` 指定 `docs/spec` 为权威，而 `docs/spec/01-项目总体架构设计.md:13`、`:92`、`:154`、`:295` 明确不做向量检索/智能体、不引入向量数据库、单向依赖、V1 不实现智能体。本文不再默认，改为 P0 必须先二选一（规格升版或废止规格），并把收敛路径写进正文。
- `[架构建议]` **过度设计**：JKG 的 10 类实体 / 10 类关系 / 双时间 / 版本链 / 闭包表 / 递归 CTE / 7 张表 / 图谱 RRF 分支同时命中过度设计、重复建设（`jkg_fact_conflicts` 与 `memory_corrections` 重复）与规格冲突。审查建议砍到 3 张表 / 3 类实体 / 4 谓词，或直接以「FTS5 + 标签表」替代，P3 阶段可整体消失；JPA 砍到 L0–L2。本文 §B 给出收敛后的最小方案。

### A.3 本文按审查修正的位置

§1 权限矩阵新增「现状与目标态」区分；§2 JKG 标注为「可选阶段，先按最小集」；§4.3 修正 `assert_writable` 表述；§5.1、§6.1 修正授权依据与防循环前提；§6.2 审计补充可信身份要求；§8 回滚改为逻辑作废；§B 新增收敛方案与可证伪验收。独立审查的完整 8 条必改清单、4 条降本替代与 10 条可保留设计见 `_research/Review-E-Independent-Architecture.md`。

---

## 0. 设计边界与现状核对

### 0.1 现状（已核实，不是历史报告转述）

- `[实测结果]` 仓库 `main` 分支 HEAD 为 `bd3361b feat(JME-5): memory reflection and lifecycle management`，全程仅 4 次提交；`git status --short` 共 185 行（44 项已修改 + 139 项未跟踪 + 2 项删除），JME-6 集成、003-B/003-B1 安全改造与 P0 全系列成果均未提交。`README.md:30-32` 的「代码尚未开始」与 `docs/spec/01-项目总体架构设计.md:13` 的「V1.0 不做向量检索、工具调用与智能体」均已过时；`jme/README.md` 是 JME-1 旧文档（写「no vector database in this stage」），与当前代码脱节，不可作为事实依据。
- `[源码证据]` JME 是本机 FastAPI 服务（`jme/app/config.py:69-70`，`127.0.0.1:8777`），路由挂载见 `jme/app/main.py:77-124`；数据库迁移为 v1..v6、`code_version=6`，共 **20 张正式表**（`jme/app/database/migrations.py:47-490`、`:656`）。向量层为 qdrant-client 嵌入式本地文件模式、非独立服务（`jme/app/services/vector_store.py:4`、`:76-98`；`jme/app/container.py:29-39`；`jme/app/config.py` 无 host/port/api-key 字段）；FTS5 有两张虚表 `memory_records_fts`（v1）与 `memory_records_fts_zh`（v2，unicode61）及 8 个触发器（`migrations.py:104-175`）。混合检索是**加权 RRF**：`w_fts/(k+fts_rank) + w_vec/(k+vec_rank)`，`k=60`、双权重 1.0（`jme/app/services/hybrid_search_service.py:158-164`、`jme/app/config.py:102-105`），embedding 不可用时降级纯 FTS5；向量命中仍须回查 SQLite 取权威数据（`hybrid_search_service.py:135-185`）。
- `[源码证据]` **当前迁移处于全量阻断（fail-closed）状态**：`apply_pending` / `initialize` / `rollback_v6` / `initialize_database` 一律抛 `MigrationBlocked`（`jme/app/database/migrations.py:728-753`），`jme/app/init_db.py:7-20` 直接 `sys.exit(2)`，`create_app` 不建立数据库连接（`jme/app/main.py:30-53`）。即当前代码在 P0 安全验收放行前不提供可用的数据库服务。生产库实际版本本次未连接核实，`[未验证]`（历史报告基线称 v5）。
- `[源码证据]` 已有反思引擎 `jme/app/services/reflection/engine.py:103-238`（`summarize` / `detect_conflicts` / `suggest_merge`，LLM 与 local 双路，带预算门禁 `:83-100`）；已有原子审批 `jme/app/services/approval_service.py:94-130`；已有建议类表 `MemorySummary` / `MemoryCorrection` / `MemoryMerge` / `MemoryArchiveRecord` / `MemoryLifecycleReview`（`jme/app/database/models.py:158-244`）；已有 ORM 写入安全门（`models.py:20-49`）。
- `[源码证据]` App 侧已有 JME 客户端与聊天后异步提取（`src/services/jme/jmeProvider.ts`、`src/stores/chatStore.ts:472`、`src/features/jme/JmeSettingsSection.tsx:46`、`:64`）。
- `[实测结果]` **P0 数据安全治理未最终验收**：P0-01/02/02A/03/03A/03B 系列报告均写明「到此停止、不宣布验收通过、待用户与 ChatGPT 审批」；003-C 未落地——`grants` / `device_registry` 等 v6 表已建，但含 `SENSITIVE_PII` 的候选一律被 `jme/app/services/approval_service.py:190-194` 拒绝，`AUTH_PASSED` 永不发出，PII 双授权与设备签名链路存在缺口。代码里仍有报告已发现但未授权修复的问题：`migrations.py:731` 抛阻断前仍做只读 Schema 检视、`jme/app/services/initial_import.py:40-42,63-68` 的 `run_import(dry_run=True)` 仍写 `memory_sources`、`scratch_check.py` / `scratch_probe.py` 可直连生产库、`/health` 未认证连库。硬前置（v5 副本独立验证、一致性备份、事务性 DDL、SQL 事件钩子与副本 integrity_check）未完成。详见 `_research/JME-Current-State.md`。
- `[实测结果]` 静态检查：对 `jme/app` 全部 74 个 Python 文件做纯内存 `ast.parse`，语法错误 0；`jme/.venv/Scripts/python.exe -m pytest --collect-only -q` 退出码 0、仅收集到 342 个用例（未执行）；全局 `python -m pytest --collect-only -q` 退出码 4、`ModuleNotFoundError: No module named 'fastapi'`，收集到 0 个用例。全量用例执行结果 `[未验证]`。
- `[风险]` **双底座并存**：App 的 `expo-sqlite`（`docs/spec/01-项目总体架构设计.md:41`）与 JME 的独立 SQLite+FTS5+Qdrant。本设计默认以 **JME 为记忆权威底座**，App 为客户端/展示层；该默认必须经用户确认。

### 0.2 不可违反的约束

`[项目文档]` 任务书第三条：不替换 JME、不引入第二套完整记忆系统、不替换 SQLite/FTS5/Qdrant、不迁移现有生产记忆数据、不擅自引入 Neo4j 等数据库、JKG 不绕过 JME 改原始记忆、JMR 不覆盖原始记忆、JPA 不绕过授权层执行外部操作、本次不实施迁移或生产代码修改。
`[架构建议]` 落地原则：**复用成熟算法与设计思想 + 保留 JME 数据底座 + 建立独立模块 + 通过稳定接口融合**。

---

## 1. 总体架构：一底座、三侧车、一网关、一总线

```mermaid
flowchart TB
  subgraph Client["App · Expo / React Native（客户端层）"]
    UI[聊天 / 设置 / 审批界面]
    RT[Runtime · src/services/jme/jmeProvider.ts]
    UI --> RT
  end

  subgraph Core["JME · 唯一事实底座（保持不变）"]
    GW["统一写入网关<br/>ApprovalService / MemoryService"]
    DB[("SQLite 原始记忆<br/>memory_records 等")]
    IDX["FTS5 两张虚表 + Qdrant 嵌入式"]
    AUD["AuditBus<br/>memory_audit_logs + 运行记录"]
    AUTH["AuthorizationGate<br/>required_grants_json / server actor"]
    COST["CostGovernor<br/>llm/budget.py + 任务级预算"]
    GW --> DB
    DB --> IDX
    GW --> AUD
    AUTH --> GW
    COST --> GW
  end

  subgraph Side["派生模块（独立 schema 前缀，可单独停用/重建）"]
    K["JKG 知识图谱<br/>jkg_*"]
    R["JMR 自主反思<br/>jmr_*"]
    P["JPA 主动智能<br/>jpa_*"]
  end

  RT -->|HTTP + Token| GW
  DB -->|只读投影| K
  DB -->|只读投影| R
  K -->|结构化事实| R
  K -->|事实 / 关系| P
  R -->|总结 / 冲突 / 建议| P
  K -->|add_fact 建议| GW
  R -->|proposal| GW
  P -->|L2 建议| UI
  P -->|L4/L5 授权后执行| GW
  GW -->|审核通过新增记忆| DB
  DB -.->|仅「审批通过」事件| R
  DB -.->|仅「审批通过」事件| P
  AUD -.记录.-> K
  AUD -.记录.-> R
  AUD -.记录.-> P
  COST -.门禁.-> K
  COST -.门禁.-> R
  COST -.门禁.-> P
```

**职责与权限矩阵** `[架构建议]`

| 主体 | 读原始记忆 | 产生建议 | 写派生表 | 写原始记忆 | 授权判定 | 记审计 | 成本门禁 |
|---|---|---|---|---|---|---|---|
| JKG | 只读 | 实体/关系/事实 | `jkg_*` | 禁止 | 重建需授权 | 是 | 是 |
| JMR | 只读 | 总结/冲突/合并/经验 | `jmr_*` + 现有建议表 | 禁止 | 建议落地经网关 | 是 | 是 |
| JPA | 只读 | 建议/执行计划/任务 | `jpa_*` | 禁止；执行结果只进 `memory_candidates` | L4 显式、L5 白名单 | 是 | 是 |
| JME 网关 | 读写 | — | — | **唯一写入方** | 统一判定 | 统一落账 | 统一扣账 |
| App | 经 API | 用户操作 | 无 | 无 | 用户本人 | 无 | 沿用 App 账本 |

- `[架构建议]` 三个模块对 `memory_records` 使用只读连接/只读视图。**但审查 B2 表明现状没有「唯一写入方」**：必须先收编 `POST /api/v1/memories`（`memories.py:111-116`）与 `POST /api/v1/memories/import`（`lifecycle.py:392-402`）到统一网关——禁用直写或强制其走审批与授权，目标态才成立。收编前不得启动 P1–P5。
- `[源码证据]` `assert_writable`（`models.py:20-49` → `core/security_gate.py:198-224`）是凭证/PII **内容扫描**，不查身份、不实现只读、不覆盖 raw SQL（`models.py:246-248` 注释承认，`approval_service.py:301-318` 为实例），也不覆盖新增派生表。原始记忆保护只能靠「写入口收编 + 数据库角色只读 + 全量审计」，**不能**把它当访问控制门。
- `[架构建议]` 派生数据以「逻辑作废 + 从 episode/run/event 重放」重建，不做物理 `DROP`（遵守 `README.md:49`）；原始记忆只追加不覆盖。
- `[架构建议]` **不引入新数据库**：JKG 用 SQLite 关系表实现属性图、递归 CTE 限深遍历；不引入消息队列（事件表 + 串行消费）；不引入新语言。是否最终放弃图数据库列为人工决策项。

---

## 2. JKG：知识图谱

### 2.1 目标与边界

`[架构建议]` 让 JarvisAI 从「记忆检索」升级到能理解人物、事件、事实、关系、时间与上下文；**图谱是派生索引，不是第二套事实数据库**。每个重要事实和关系必须能追溯到原始 JME 记忆。

### 2.2 数据模型（表名前缀 `jkg_`，均为 `[架构建议]`）

| 表 | 关键字段 | 约束 |
|---|---|---|
| `jkg_nodes` | `node_id` PK、`entity_type`、`canonical_name`、`canonical_key`、`aliases_json`、`attributes_json`、`confidence`、`status`、`created_at`、`updated_at`、`graph_version`、`embedding_ref` | `canonical_key = normalize(type, name, scope)` UNIQUE；`embedding_ref` 复用已有 Qdrant point，不新建向量库 |
| `jkg_node_aliases` | `alias`、`alias_norm`、`node_id`、`source_memory_id`、`confirmed_by` | `confirmed_by IS NULL` = 机器候选，禁止自动合并 |
| `jkg_facts` | `fact_id` PK、`subject_id`、`predicate`、`object_id` / `object_literal`、`value_json`、`valid_from`、`valid_to`、`recorded_at`、`recorded_by`、`invalidated_at`、`invalidated_by`、`replaced_by_fact_id`、`status`、`confidence`、`graph_version` | 事实即带时间属性的边；`recorded_at` 写入后不可变；旧事实不物理删除 |
| `jkg_episodes` | `episode_id`、`source_memory_id` / `conversation_id`、`occurred_at`、`ingested_at`、`content_hash`、`extraction_engine`、`model`、`token_in`、`token_out`、`cost_cny`、`run_id` | 增量 watermark 与重放依据 |
| `jkg_fact_sources` | `fact_id`、`memory_id`、`episode_id`、`char_span`、`extraction_run_id`、`confidence` | `memory_id` **必填**，指向 `memory_records.id` |
| `jkg_graph_versions` | `version`、`from_version`、`created_at`、`reason`、`fact_count`、`rebuild_from`、`checksum` | 支持回滚到指定版本 |
| `jkg_fact_conflicts` | `fact_id_a`、`fact_id_b`、`reason`、`status`、`chosen_fact_id` | `chosen_fact_id` 可空 = 未裁决，禁止自动解决 |

**枚举**：实体 `Person / Organization / Location / Event / Project / Concept / Preference / Goal / Task / Experience`；关系 `WORKS_AT / KNOWS / LOCATED_IN / PARTICIPATED_IN / RELATED_TO / HAS_PREFERENCE / HAS_GOAL / CAUSED_BY / REPLACED_BY / DERIVED_FROM`。

### 2.3 十项重点问题的解法 `[架构建议]`

1. **实体唯一性**：`canonical_key` UNIQUE + 事务化 upsert，冲突走候选而非覆盖。
2. **同名消歧**：别名表 + 实体类型 + 属性向量相似度 + 上下文窗口 + 人工确认 `confirmed_by`；低于阈值只产出候选。
3. **时间关系**：`valid_from/valid_to`（事实有效时间）与 `recorded_at`（系统记录时间）双轨；查询支持 `as_of` 时间切片。
4. **历史事实保留**：更新语义 = 旧行置 `SUPERSEDED` 并写 `replaced_by_fact_id`，新增新事实；禁止 UPDATE 覆盖原行。
5. **新旧事实冲突**：同 subject+predicate、时间区间重叠、值不同 → 两条并存 + `CONFLICT`，交由 JMR/JME 审核，不自动删除。
6. **来源追溯**：每条 ACTIVE fact 至少一条 `jkg_fact_sources.memory_id`；`trace` 返回原始记忆 ID、原文片段、episode、run。
7. **增量更新**：以 `jkg_episodes.source_memory_id` 水位增量抽取，`run_id` 幂等，不全量扫描。
8. **与向量检索融合**：在现有 `HybridSearchService` 的 RRF 融合层（`jme/app/config.py:102` `hybrid_rrf_k=60`）增加可选 graph 分支，权重默认 0（关闭）、可配置；不改 FTS5/Qdrant 本体。
9. **查询性能**：递归 CTE 深度上限 3；`(predicate, status, valid_from)`、`(subject_id, predicate)`、`(object_id, predicate)` 复合索引；热点路径用闭包表。复杂度提示：k 跳遍历约 O(平均出度^k)，必须限深并对高度数节点设扇出上限。
10. **一致性**：facts/sources/versions 单事务写入；定时体检「ACTIVE fact 必有源」「无孤儿节点」「fact 数与 episode 覆盖一致」，输出差异报告。

### 2.4 接口规范 `[架构建议]`

沿用现有 `APIRouter(tags=[...])` + `DataEnvelope[T] / ListEnvelope[T]` 风格（`jme/app/api/routes/memories.py:34-166`），写操作一律带 `run_id` 幂等键。

| 任务书示例 | 建议端点 | 说明 |
|---|---|---|
| `extract_entities()` + `extract_relations()` | `POST /jkg/extract` | 合并为一次 run，避免两次模型调用；返回实体/关系候选与 token 消耗 |
| `resolve_entity()` | `POST /jkg/resolve` | 返回候选节点 + `needs_confirmation` |
| `add_fact()` | `POST /jkg/facts` | 必须携带 ≥1 个 `source_memory_id` |
| `update_fact()` | `POST /jkg/facts/{id}/supersede` | 语义改为产生替代事实，保留历史 |
| `invalidate_fact()` | `POST /jkg/facts/{id}/invalidate` | 标记失效，不删除 |
| `query_graph()` | `GET /jkg/query?as_of=&depth=&type=&predicate=` | `depth ≤ 3`；返回节点、事实、来源摘要 |
| `trace_source()` | `GET /jkg/facts/{id}/trace` | 必须能回到 `memory_records.id` |
| `rebuild_graph()` | `POST /jkg/rebuild/preview` → `POST /jkg/rebuild` | dry-run 差异报告 → 授权 → 重放 → 校验；复用 `/index/rebuild`、`/import/preview` 范式 |
| — | `GET /jkg/consistency` | 一致性体检 |

> `[架构建议]` 不为凑齐示例接口清单新增无调用方的端点；`extract_entities` 与 `extract_relations` 合并、`update_fact` 改为 `supersede` 是有意的接口重设计。

### 2.5 重建与修复 `[架构建议]`

`jkg_episodes` 是唯一重放源 → preview 生成「新增/失效/冲突」差异清单 → 用户授权 → 在新 `graph_version` 上重建 → 一致性校验 → 旧版本保留可回滚。任何情况下不写 `memory_records`。

---

## 3. JMR：自主反思与记忆整理

### 3.1 十二步流程与现有能力映射 `[架构建议]`

| # | 流程 | 落点 / 复用 |
|---|---|---|
| 1 | 发现新增记忆 | `jmr_runs.watermark` + 只读增量查询（`created_at` / `id`） |
| 2 | 判断重要性 | 复用 `importance` / `confidence`（`models.py:78-79`）+ 衰减函数 |
| 3 | 聚合相关记忆 | 现有 `/hybrid-search`（FTS5 + Qdrant） |
| 4 | 识别重复 | `jme/app/core/dedup.py` + `content_fingerprint` |
| 5 | 发现事实冲突 | `ReflectionEngine.detect_conflicts`（`engine.py:155-192`）→ `memory_corrections` |
| 6 | 提取稳定事实 | 新增：跨时间一致且高置信 → 经 JKG `add_fact` 建议 |
| 7 | 提炼阶段性经验 | `ReflectionEngine.summarize`（`engine.py:103-152`）→ `memory_summaries` |
| 8 | 更新知识图谱 | **只经 JKG 接口产生建议，不直接写 `jkg_*`** |
| 9 | 生成阶段总结 | `memory_summaries`（status=PENDING） |
| 10 | 形成更新建议 | 统一 `jmr_proposals`（before/after、`src_memory_ids_json`） |
| 11 | 进入审核授权 | 复用 `ApprovalService` 与 `required_grants_json` |
| 12 | 记录执行结果 | `jmr_runs` + `memory_audit_logs` |

### 3.2 触发、增量与衰减 `[架构建议]`

- 三类触发：事件触发（新增正式记忆 / 候选审批完成）、定时（默认关闭，可配每日一次空闲窗口）、sleep-time 语义落地为「空闲窗口 + 预算门禁 + 串行批次」，**不是常驻自主 Agent**。开源项目里是否存在可直接复用的 sleep-time 实现以 `JarvisAI-2.0-OpenSource-Research.md` 的源码核查结论为准；未取证部分标 `[未验证]`。
- 增量：watermark + 批次上限（默认 50 条）+ 单次 token 上限（复用 `llm_max_tokens=800`，`jme/app/config.py:84`）+ 幂等 `run_id`。
- 重要性衰减：时间衰减 × 访问热度（`accessed_at`，`models.py:86`）× 置信度，低于阈值不进入批次，避免反复反思同一批旧记忆。

### 3.3 五道安全机制 `[架构建议]`

1. **原始记忆保护**：JMR 连接对 `memory_records` 只有 SELECT；proposal 不携带 UPDATE 语句；写入口唯一性由网关收编 + 数据库角色保证（`[源码证据]` `assert_writable` 只做内容扫描，不能作为兜底，见 A.1 B4）。新增派生表若存抽取文本，须单独纳入凭证/PII 扫描，否则是新的泄漏面。
2. **建议与执行分离**：`PENDING → APPROVED → APPLIED / REJECTED / EXPIRED`；`APPLIED` 只由 JME 网关在单事务内完成并记 before/after（对齐 `approval_service.py:1-17`）。
3. **冲突保护**：`MemoryCorrection.chosen_memory_id` 可空（`models.py:189`），为空时禁止自动解决；JKG `CONFLICT` 禁止下游据此执行。
4. **审计保护**：`jmr_runs` 固定字段覆盖任务书 9 项——`run_id`、`model`、`engine`、`input_range_json`（min/max id、时间窗、条数）、`output_hash`、`proposal_count`、`result`、`created_at` / `finished_at`、`token_in` / `token_out` / `cost_cny`、`failure_reason`。
5. **成本保护**：频率上限、批次上限、token 上限、模型白名单（默认 local 引擎）、日/月预算（`llm_budget_cny`，`config.py:85`）、熔断降级（`engine.py:138-152` 已有 LLM 失败回退 local）。

### 3.4 接口规范 `[架构建议]`

`POST /jmr/collect` → `POST /jmr/runs` → `GET /jmr/runs/{id}`；`POST /jmr/duplicates/detect`、`POST /jmr/conflicts/detect`、`POST /jmr/experience/summarize`；`GET /jmr/proposals`、`POST /jmr/proposals/{id}/approve|reject`。
> `generate_memory_proposals()` 由 run 内部产出，不单独开接口；审批语义复用现有 `/candidates/{id}/approve`、`/summaries/{id}/review`、`/corrections/{id}/resolve`（`jme/app/api/routes/extraction.py:77-97`、`lifecycle.py:88`、`:143`），新增统一 proposal 视图，**不新建第二套审批链**。

### 3.5 与现有版本管理的关系 `[架构建议]`

不新增记忆版本表；沿用 `memory_audit_logs`（`models.py:147-155`）、`memory_archive_records`（`:218-230`）、`memory_lifecycle_reviews`（`:232-244`）与 `MemoryMerge` 的 PENDING 状态。反思产物一律是「新行 + 状态」，不是「改旧行」。

---

## 4. JPA：主动智能

### 4.1 L0–L5 分级 `[架构建议]`

| 级别 | 行为 | 允许动作 | 授权要求 |
|---|---|---|---|
| L0 | 被动响应 | 正常对话 | 无 |
| L1 | 主动分析 | 只读授权信息（记忆、图谱、任务状态） | 默认关闭，需用户开启；只读连接 |
| L2 | 主动建议 | 生成建议卡片，零写操作 | 冷却 + 每日上限 |
| L3 | 主动准备 | 任务草稿与执行计划（`jpa_tasks` DRAFT） | 不触发外部副作用 |
| L4 | 授权后执行 | 单次、逐任务显式授权后调用工具 | `AuthorizationGate` + `required_grants_json` + server actor |
| L5 | 受限自动执行 | 用户预先登记的白名单低风险任务（本地提醒/本地查询/本地草稿） | 白名单 + 预算 + 可随时取消；禁止外部写入、发消息、删除、付款 |

### 4.2 任务与状态模型 `[架构建议]`

- `jpa_tasks`：`task_id`、`level`、`trigger_type`（heartbeat / cron / event / prediction）、`trigger_spec_json`、`dedupe_key` UNIQUE、`priority`、`status`、`cooldown_until`、`paused_at` / `resume_at` / `cancelled_at`、`authorized_by` / `authorized_at`、`max_retries` / `retry_count`、`last_error`、`generation`、`origin_run_id`、`created_at`。
- `jpa_events`：`event_id`、`type`、`payload_json`、`occurred_at`、`consumed_at`（事件表 + 水位消费，不引入消息队列）。
- `jpa_execution_results`：`execution_id`、`task_id`、`status`、`result_json`、`idempotency_key`、`side_effect_ref`、`memory_candidate_id`、`token_in/out`、`cost_cny`、`error`、`finished_at`。

```mermaid
stateDiagram-v2
  [*] --> DRAFT
  DRAFT --> SCHEDULED: schedule_task
  SCHEDULED --> PREPARED: 任务准备完成
  PREPARED --> AWAITING_AUTHORIZATION: L4
  PREPARED --> EXECUTING: L5 白名单命中
  AWAITING_AUTHORIZATION --> EXECUTING: 用户显式授权
  AWAITING_AUTHORIZATION --> CANCELLED: 拒绝 / 超时
  EXECUTING --> SUCCEEDED: 成功
  EXECUTING --> FAILED: 失败
  FAILED --> SCHEDULED: 重试（≤ max_retries）
  FAILED --> CANCELLED: 达到终止条件
  SCHEDULED --> PAUSED: pause_task
  PREPARED --> PAUSED: pause_task
  EXECUTING --> PAUSED: 安全点暂停
  PAUSED --> SCHEDULED: resume_task
  PAUSED --> CANCELLED: cancel_task
  SUCCEEDED --> [*]
  CANCELLED --> [*]
```

### 4.3 十二项机制落点 `[架构建议]`

| 机制 | 实现 |
|---|---|
| Heartbeat | 低频串行轮询，间隔可配且默认关闭；只做状态扫描，不触发模型调用 |
| 定时任务 | cron 表达式白名单，落 `jpa_tasks.trigger_spec_json` |
| 事件驱动 | `jpa_events` 水位消费，串行、单写队列 |
| 任务状态监控 | 状态机 + 超时检测（`EXECUTING` 超时转 FAILED） |
| 未完成任务识别 | 查询 SCHEDULED/EXECUTING 超时记录，生成 L2 提醒 |
| 需求预测 / 机会识别 | 读 JKG 图谱 + JMR 总结，只产出 L2 建议，不自动升到 L4 |
| 主动提醒 | `dedupe_key` + `cooldown_until` + 每日上限（默认 3）+ 静默时段 |
| 主动建议 | L2 卡片，含「依据哪些记忆/事实」可追溯 |
| 工具执行 | 仅 L4/L5，经统一网关，带幂等键与补偿记录 |
| 结果跟踪 | `jpa_execution_results` + `memory_audit_logs` |
| 任务闭环 | 执行结果 → `memory_candidates` → 审核 → `memory_records` → 新事件 |
| 优先级 | P0 用户显式 > P1 未完成任务 > P2 到期提醒 > P3 需求预测 > P4 机会识别；同级按 `cooldown_until` 与创建时间 |

`[项目文档]` / `[架构建议]` **防重复打扰参数默认值**（借自 WakeGate `MIAOMIAO-owo/wake-gate` README §3.4/§3.5/§5，MIT；与 proactivity-sdk `governance.maxActionsPerWake=10` 合并）：`cooldown_minutes=30`、`max_per_hour=3`、`max_per_day=20`、`backoff_on_ignored=true`、`retry=4×6s`、`quiet_hours=23:30–08:00`、`silence_minutes=15`、`active_window_minutes=10`、`wake_bonus_after_hours=8`、`may_stay_silent=true`、`state_max_bytes=4096`、单次 wake 动作上限 10。例外通道（`exception_argue/angry/promise/force_by_human`）可覆盖全部限制但**必须落审计**。`shouldWake` 只作成本前置闸门、不参与授权判定；单次 wake 是否 acted 由审计轨迹推导，不采信模型自述；副作用之前先申领幂等键。以上为借鉴的默认值，非已实现配置。

- `[风险]` `ApprovalService.review` 的 `actor_label` 是**未验证的客户端声明**（`jme/app/services/approval_service.py:103-106`），服务端自己写 `decided_by`；`:391-404` 明确授权从未密码学验证、保持 `NOT_VERIFIED`，`required_grants_json`（`models.py:139`）只是「需要哪些 grant」的需求声明。**JPA 授权判定必须以服务端可验证的签名 grant（003-C，`migrations.py:427-487`）为准**，禁止把客户端传来的 actor、`SERVER_ACTOR` 或 `required_grants_json` 当作授权主体（与 §6.1 一致）。
- `[架构建议]` 失败重试：指数退避、`max_retries` 默认 3；终止条件为连续失败 / 预算耗尽 / 用户取消 / 授权过期；崩溃恢复沿用 `recover_unknown`（`approval_service.py:118-130`）的「重读 DB 收敛，不凭异常声称回滚」范式。
- `[架构建议]` 用户可查看、暂停、取消、审计：`GET /jpa/tasks`、`GET /jpa/tasks/{id}/executions`、`POST /jpa/tasks/{id}/pause|resume|cancel`；L4/L5 执行前必须展示「谁发起、读什么、改什么、花多少钱」。

### 4.4 接口规范 `[架构建议]`

`POST /jpa/events`（register_event）、`POST /jpa/evaluate`（evaluate_proactive_action，纯计算、零外部副作用）、`POST /jpa/tasks`（create_task）、`POST /jpa/tasks/{id}/schedule|pause|resume|cancel|authorize|execute`、`POST /jpa/executions/{id}/result`（record_execution_result）、`GET /jpa/tasks`、`GET /jpa/tasks/{id}/executions`。

---

## 5. 三大模块协作：统一认知闭环

```mermaid
sequenceDiagram
  autonumber
  participant U as 用户 / App
  participant G as JME 统一写入网关
  participant M as JME 原始记忆
  participant K as JKG
  participant R as JMR
  participant P as JPA
  participant A as AuditBus / CostGovernor

  U->>G: 对话 / 审批 / 授权
  G->>M: 审核通过 → 新增 memory_records
  A->>A: 记录写入事件、扣成本
  M->>K: 只读投影（新记忆事件）
  K->>K: 抽取实体/关系 → 消歧 → add_fact（带 source_memory_id）
  K->>A: 记录 run、token、cost
  M->>R: 只读投影（新记忆事件）
  K->>R: 结构化事实 / 冲突视图
  R->>R: 聚合 → 去重 → 冲突 → 经验 → 总结
  R->>G: 提交 proposals（PENDING，不写原始记忆）
  G->>U: 审批界面
  U->>G: approve / reject
  G->>M: 单事务落地，记 before/after
  K->>P: 事实与关系
  R->>P: 总结、冲突、建议
  P->>P: 机会识别 → 定级 L0–L5 → 冷却/去重
  P->>U: L2 建议卡片（零副作用）
  U->>P: L4 显式授权（可选）
  P->>G: 授权后执行，带幂等键
  G->>M: 执行结果进 memory_candidates（待审核）
  M-->>R: 仅「审批通过」的新记忆触发下一轮
  M-->>P: 仅「审批通过」的新记忆触发下一轮
  Note over K,R,P: proposal / 图谱事实 / 本地草稿 / 执行日志 一律不触发新一轮
```

**写入权限归属** `[架构建议]`：读 = 三模块只读投影；建议 = JMR/JPA/JKG 产生；写原始记忆 = 仅 JME 网关；写派生表 = 各模块独立；授权 = `AuthorizationGate`；审计 = `AuditBus`；成本 = `CostGovernor`。

### 5.1 防循环触发（四条硬规则） `[架构建议]`

> `[架构建议]` **前置改造（审查 B2 / B4 与「防循环无数据模型支撑」问题）**：`memory_records`（`models.py:71-100`）当前没有字段区分新增来源，watermark 会把「直接创建」与「导入」也当成审批通过的新记忆消化掉。因此必须先给 `memory_records` 加 `origin`（APPROVED / DIRECT / IMPORT）与 `origin_run_id`，并给**所有**派生表统一加 `generation`（初版只写在 `jpa_tasks`），否则下面四条规则只是声明，无法在代码里判定。

1. **单向事件门**：只有 `origin = APPROVED` 的新增 `memory_records` 才产生新一轮 JMR/JPA 事件；`DIRECT` / `IMPORT` 只记录不触发；proposal、图谱事实、JPA 草稿、执行日志一律不触发。单向 DAG，不允许 §5 时序图中出现 `M → K/R → G → M` 的闭合回边（`docs/spec/01-项目总体架构设计.md:154` 单向依赖约束）。
2. **代数上限**：所有派生记录带 `generation` 与 `origin_run_id`，`generation > 3` 丢弃并告警。
3. **幂等与去重**：`run_id` 幂等 + `dedupe_key` UNIQUE + 冷却窗口；同一 `source_memory_id` 在同一 run 内只处理一次。
4. **全局串行**：**JME 侧**实现真正的单写队列/写串行化（初版引用 `docs/spec/01-项目总体架构设计.md:103` 是 App `expo-sqlite` 的约束，不适用），禁止并发写 SQLite；L5 自动执行全局并发上限 1（且 L5 在 003-C 完成前不开放）。

### 5.2 防错误事实传播 `[架构建议]`

- 每个 ACTIVE fact 必须 ≥1 个 `memory_id` 来源；无源 fact 不进入检索与决策。
- 置信度跨模块衰减（每经过一个模块乘折扣，默认 0.8，可配），低于阈值（默认 0.5）只展示、不参与 L4/L5 决策。
- `CONFLICT` / `UNRESOLVED` 状态显式向下游传播，下游禁止据此执行或写入；JMR 只能标记冲突，不能裁决。
- 所有派生数据可由 `jkg_episodes` / `jmr_runs` / `jpa_events` 重放重建；错误版本可回滚到指定 `graph_version`，原始记忆不受影响。
- 重建前必须 dry-run 差异报告并授权（复用 `/index/rebuild`、`/import/preview` 范式）。

---

## 6. 权限、审计与成本

### 6.1 授权 `[架构建议]`

- `[架构建议]` **不复用** `actor_label` / `SERVER_ACTOR` / `required_grants_json` 作为身份或授权判定：`approval_service.py:103-106` 明写 `actor_label` 是未验证客户端声明，`:391-404` 写明授权从未密码学验证（`NOT_VERIFIED`），`required_grants_json` 只是「需要哪些 grant」的需求声明。初版把这些当 L4/L5 依据，属审查 B3 指出的错误。
- `[架构建议]` 授权层应基于 `migrations.py:427-487` 已预留但 003-C 未落地的签名体系：`grants(signature / nonce / expires_at / status)`、`device_registry(public_key)`、`secret_key_versions`。在 003-C 完成、签名授权可验证之前，**L4/L5 一律不允许上线**，JPA 只保留 L0–L2。
- `[架构建议]` `content_fingerprint`（`approval_service.py:84-92`）只用于幂等与防重放校验，不作为身份。
- `[架构建议]` L4 逐任务授权、一次性有效、带过期时间与服务端可验证签名；L5 只允许白名单，白名单为空即降级到 L2。图谱重建、记忆导入、外部执行、预算上调全部纳入同一授权层。
- `[风险]` 现状认证只有共享 `api_token`（`main.py:75`、`:92`），「谁发起」没有可信来源；这是 L4/L5 的硬阻断，不是可以靠界面提示补上的细节。

### 6.2 审计 `[架构建议]`

| 对象 | 必记字段 |
|---|---|
| JKG run | `run_id`、模型、输入记忆范围、产出实体/事实数、token、cost、失败原因、`graph_version` |
| JMR run | 任务 ID、模型、输入记忆范围、输出 hash、建议数、处理结果、时间、token、cost、失败原因（任务书 9 项全覆盖） |
| JPA task / execution | 任务 ID、级别、触发源、授权人/时间、读范围、执行结果、幂等键、副作用引用、token、cost、失败原因 |
| 网关写入 | before/after、审批者、原因、事务结果（沿用 `memory_audit_logs` + `approval_events`） |

### 6.3 成本 `[架构建议]`

`CostGovernor` 统一持有：模块开关（默认全 OFF，与 `auto_save_enabled=False`，`jme/app/config.py:89-92` 一致）、频率上限、批次上限、单次/单日 token 上限、模型白名单、日/月预算（`llm_budget_cny`）、超时、熔断与降级（LLM 不可用 → local 引擎）。
`[项目文档]` `README.md:47` 产品红线「预算不足不静默放行」继续生效。
`[风险]` App 侧 `docs/spec/06-成本控制系统设计.md` 的成本账本与 JME 侧 `llm_budget_cny` 是两套账，统一口径需人工决策。

---

## 7. 故障处理与降级

| 故障 | 处理 | 依据 |
|---|---|---|
| LLM 超时/失败 | 降级 local 引擎，run 记 `failure_reason`，不写半成品 | `[源码证据]` `jme/app/services/reflection/engine.py:138-152` |
| 事务中断 | 保留 UNKNOWN，重读 DB 收敛，不凭异常声称已回滚 | `[源码证据]` `jme/app/services/approval_service.py:1-17`、`:118-130` |
| Qdrant 不可用 | FTS5 兜底，图谱分支权重置 0 | `[架构建议]` |
| 图谱损坏 | 从 `jkg_episodes` 重放：dry-run → 授权 → 重建 → 一致性校验 | `[架构建议]` |
| 后台任务卡死 | 超时 + `max_retries` + 终止 + 用户随时暂停/取消 | `[架构建议]` |
| 派生与原始不一致 | 以原始记忆为准，派生表整体作废重建 | `[架构建议]` |
| 预算耗尽 | 熔断，全部降级到 local 或直接停止，记录原因 | `[架构建议]` |

---

## 8. 与 JME-1~JME-6 的关系 `[架构建议]`

| 阶段 | 本设计如何对待 |
|---|---|
| JME-1 记忆引擎 | 不改；JMR 走只读投影与统一网关 |
| JME-2 记忆检索 | 不改；JKG 在 JME-4 融合点增加可选分支 |
| JME-3 自动提取 | 不改；图谱抽取是独立 run，不复用也不覆盖提取结果 |
| JME-4 混合检索 | 不改 FTS5/Qdrant；graph 分支权重默认 0，可配置 |
| JME-5 生命周期/反思 | 直接复用 `ReflectionEngine`、`MemorySummary` / `Correction` / `Merge`；JMR 只加增量、审计、预算 |
| JME-6 App 集成 | 复用异步触发范式与 JME 客户端；JPA 事件表沿用其非阻塞、失败不影响主流程的约定（`src/stores/chatStore.ts:109-111`） |

`[架构建议]` 所有新增表走追加迁移，符合 `README.md:49`「只 ALTER 迁移，不 drop 重建」。

---

## 9. 明确未做的事与人工决策项

`[实测结果]` 本文档未修改生产代码、未连接或修改生产数据库、未运行迁移、未启动生产服务、未安装生产依赖、未执行 Git 写操作、未开始三个模块的正式编码。所有表、接口、状态机、分级均为 `[架构建议]`。

`[风险]` 必须经用户与 ChatGPT 审核后才能定案的事项见 `JarvisAI-2.0-Research-Executive-Summary.md` 第 10 节与台账第 11 节，其中最高优先级为：**双底座权威数据源与权威规格的二选一收敛**、V1.0.1 规格是否升版、是否引入图数据库、研究基线冻结方式、P0 安全治理验收结论、`MigrationBlocked` 的解除授权、003-C 签名授权是否补齐。本文不再单方面默认「以 JME 为唯一权威底座」。

---

## B. 收敛后的最小方案（Conditional-Go 路径）

> `[架构建议]` 本章是独立审查「No-Go」之后的修正方案。**它与任务书 §4 的「至少研究并设计 10 类实体 / 10 类关系」存在主动缩减**，缩减理由是审查认定的过度设计、与 `memory_corrections` 重复建设、以及 `docs/spec/01-项目总体架构设计.md:92` 的规格冲突。是否接受缩减，属于用户决策；若用户坚持完整 JKG，则必须先完成规格升版并把 §2 的 7 张表方案重新过审。

### B.1 范围收敛 `[架构建议]`

| 模块 | 初版 | 收敛后 | 省掉什么 | 损失什么 |
|---|---|---|---|---|
| JKG | 7 张表、10 类实体、10 谓词、双时间、版本链、闭包表、递归 CTE、图谱 RRF 分支 | **方案 1（默认不做）**：纯 FTS5 + 标签表，复用现有 `memory_records_fts_zh`；**方案 2（若必须建图）**：3 张表（`jkg_nodes` / `jkg_edges` / `jkg_edge_sources`）、3 类实体（Person / Project / Event）、4 谓词（WORKS_AT / PARTICIPATED_IN / RELATED_TO / DERIVED_FROM）、单时间 `recorded_at`、深度上限 2 | 版本表、冲突表、闭包表、双时间历史链、`as_of`、图谱 RRF 分支、P3 整个阶段 | 无法做时间切片与复杂多跳推理；但人物/项目/事件的关联检索仍成立 |
| JMR | `jmr_runs` + `jmr_proposals` + 第二套 approve/reject 链 | `jmr_runs` 一张表；建议直接落现有 `memory_summaries` / `memory_corrections` / `memory_merges`；审批复用现有 `/candidates/{id}/approve`、`/summaries/{id}/review`、`/corrections/{id}/resolve` | `jmr_proposals`、`/jmr/proposals/{id}/approve|reject` | 无；现有表字段已覆盖 PENDING / confirmed / rejected / chosen_memory_id |
| JPA | L0–L5 全量与 L4/L5 执行 | **只做 L0–L2**（被动响应、只读分析、建议卡片）；L3 仅保留任务草稿；L4/L5 在 003-C 签名授权落地并专项授权前不开放 | 外部工具执行、自动执行、白名单、补偿事务、P5 阶段 | 无法主动执行任务；但「发现问题 → 主动提醒 → 用户自己操作」的核心价值保留 |
| 通用 | 追加迁移 + 删除派生表回滚 | 停用开关 + 逻辑作废（`status=VOID`）+ 重放；不做物理 DROP | 物理删除回滚 | 需保留历史派生行，存储略增 |

### B.2 四项阻断的闭合动作与可证伪验收 `[架构建议]`

| 阻断 | 闭合动作 | 验收（命令 / 断言 / 期望值） |
|---|---|---|
| B1 迁移阻断 | P0 书面授权后解封 `apply_pending`，实现 v7+ **只追加**迁移 | `jme/.venv/Scripts/python.exe -m pytest -q` 全绿；`SELECT version FROM schema_migrations` 期望 `>=7`；断言迁移脚本不含 `DROP TABLE` |
| B2 写入口 | 将 `POST /api/v1/memories` 与 `POST /api/v1/memories/import` 收编：禁用直写或强制走 `ApprovalService`；给 `memory_records` 加 `origin` / `origin_run_id` | 静态断言：全仓 `INSERT INTO memory_records` 只出现在 `approval_service.py`；运行期断言：直写端点返回 `409/403` 且 `memory_records` 行数不变 |
| B3 授权 | 启用 `migrations.py:427-487` 预留的签名 grant（003-C）；禁用 `actor_label` / `SERVER_ACTOR` 作身份 | 断言 `authorization_verification_result` 可为 `AUTH_PASSED`（当前恒 `NOT_VERIFIED`）；含 `SENSITIVE_PII` 的候选在双授权齐备时可审批；签名无效时拒绝 |
| B4 内容扫描 | 把 `assert_writable` 表述改为内容扫描；新增派生表接入同一扫描；raw SQL 路径纳入审计 | 断言写入派生表含凭证样本时抛 `CredentialBlockedError`；断言 raw SQL 写入被审计表记录 |

> `[风险]` B2/B3 的闭合动作**本身就是 P0 阶段的生产代码修改**，本次只读研究阶段不得执行；列出是为了让 P0 验收标准可证伪，不是本次已做。

### B.3 防循环的前置字段 `[架构建议]`

`memory_records` 增 `origin` / `origin_run_id`；`jkg_*` / `jmr_*` / `jpa_*` **全部**增 `generation`；事件门只认 `origin=APPROVED`；JME 侧实现单写队列；数据流改为单向 DAG，不保留 §5 时序图中的闭合回边。

### B.4 审计字段口径（补齐审查指出的「9 项未提供清单」）

`[项目文档]` 任务书 §4.2 要求的 9 项为：**① 任务 ID ② 使用的模型 ③ 输入记忆范围 ④ 输出内容 ⑤ 修改建议 ⑥ 处理结果 ⑦ 时间 ⑧ Token 消耗 ⑨ 失败原因**。
`[架构建议]` 映射：`jmr_runs.run_id`(①)、`model`+`engine`(②)、`input_range_json`(③)、`output_hash`+`output_ref`(④)、`proposal_refs_json`(⑤)、`result`(⑥)、`created_at`/`finished_at`(⑦)、`token_in`/`token_out`/`cost_cny`(⑧)、`failure_reason`(⑨)。初版只写了「9 项全覆盖」但没给清单，此处补齐，验收时按字段逐项断言。

### B.5 可保留的设计 `[架构建议]`

统一网关目标态、建议与执行分离、冲突不自动裁决、来源追溯到 `memory_records.id`、置信度衰减与 `CONFLICT` 下游阻断、成本门禁与默认全 OFF、只读投影、dry-run 差异报告、用户可暂停/取消/审计、所有派生数据可重放。这些不依赖被砍掉的 JKG 本体，收敛后仍成立。
