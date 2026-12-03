# JarvisAI 2.0 · P2 JMR 架构设计（本轮审查增补版）

| 项 | 值 |
|---|---|
| 文档性质 | 任务书第十部分交付物 1：JMR 架构设计文档 |
| 版本 | **v2.0 · 架构审查增补版**（2026-11-13） |
| 阶段 | P2 · JMR 架构审查与开发规划（只读规划，不进入代码实现） |
| 上游准入 | P1 **CONDITIONAL PASS**（方案 A，`JARVISAI_MASTER_STATUS.md:186`）；P2 JMR 已放行（`:192`） |
| 权威规格 | `docs/JarvisAI-2.0-Authority-Spec.md`（V2.0，冻结条款零改动） |
| 现状证据 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Current-State-Review.md` |
| 历史决策基线 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md`（**v1.2 契约冻结版，627 行，完整保留、不覆盖、不删除**） |
| 任务拆解 | `docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md` |
| 执行报告 | `deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Planning-Report.md` |

---

## 0. 继承声明与标注体系

### 0.1 与历史 v1.2 文档的关系

`deliverables/reports/JarvisAI-2.0-P2-JMR-Architecture-Design.md` 已完整读取（627 行 / 21 章）。该文件是**契约冻结版实现级设计规格**，含 D-1~D-13 决策、§5 冻结公共 API 契约、§12 十四条验收标准→测试用例映射、§16 十一项待裁定、§19 独立设计审查 CONDITIONAL PASS、§21 三轮隔离库实算修正。

**本文件不动该历史文件一个字**，也**不覆盖或删除其中任何未经确认的既有决策**：

| 既有决策 | 处置 |
|---|---|
| D-1 独立包 `jme/app/jmr/`；D-2 零新表/零新列/零 DDL；D-3 完全避开 `memory_candidates`；D-4 `SourceRecord` 适配层；D-5 阈值真正外置 | 【继承】全部有效，本设计不重述细节，直接引用 |
| D-6 派生表自行补偿；D-7 确定性哈希 id；D-8 VOID 复活；D-9 不调 `LifecycleService` review/resolve/confirm；D-10 `assert_read_only()` 不作证据；D-11 优先级链 `MERGE > STATUS_CHANGE > CONFLICT`；D-12 状态词原文子串；D-13 `build()` 不建表 | 【继承】全部有效 |
| §5 公共 API 契约（签名 / 默认值 / 键名 / 审计固定值 / `RULES` 四词表 / `JMRRunResult.created` 四键） | 【继承】**冻结不变**；本设计中任何新能力不得破坏该契约（见 §5.2 的兼容策略） |
| §12 十四条验收标准、§13 测试分层与 7 条 P0 门禁兼容规则、§20 v1.2 契约对齐点、§21 算法修正 | 【继承】作为 JMR 核心库的验收基线 |
| §16 十一项待裁定 | 【继承】全部保留，本设计在 §14 汇总并补充新裁定项，**不擅自裁定** |

### 0.2 本文件使用的标注

| 标注 | 含义 |
|---|---|
| 【继承】 | 直接沿用历史 v1.2 决策与冻结契约，不改 |
| 【新增】 | 本轮架构审查新设计的能力，历史 v1.2 未覆盖 |
| 【修订】 | 在既有能力上补强，但不改变 §5 冻结契约 |
| 【待确认】 | 需实测或负责人裁定才能定稿，当前给保守默认值 |
| 【需批准】 | 触及 V2.0 冻结条款、P1 核心安全模块、权威规格或生产边界，**必须经项目负责人批准后单独实施** |

### 0.3 本轮审查对任务书前提的修正

任务书按「JMR 待开发模块」描述。源码核验结论（`Current-State-Review.md` F-1/F-2/F-3）：**`jme/app/jmr/` 8 个文件 + `jme/tests/test_jmr_*.py` 3 个文件已真实落盘**，核心库实现去重 / 冲突检测 / 状态更新建议 / 跨记忆总结 / 来源追溯 / 幂等 / 暂停取消恢复 / 成本审计补偿；缺的是 HTTP 路由、调度装配、审核闭环、经验提炼、JKG 关系候选、过期与并发、日/月成本维度、iOS 集成、独立验收结论。

因此本设计定位为：**以已实现核心库为基线，设计补齐层，而非重新设计核心库**。任何后续开发 Agent 不得重复实现 `jme/app/jmr/` 已有能力，也不得把「规格 §5 标 `[规格·未实现]`」当作「源码为空」。

---

## A. P2 JMR 架构审查结论

| # | 结论 |
|---|---|
| A-1 | **JME 是唯一权威记忆底座，源码层面成立**：`memory_records` 20 列 + FTS5 双虚表 + 本地 Qdrant 混合检索（RRF）真实落地；JMR 只读 `ReadOnlyProjection.for_module("JMR")`，`store.py:1-12` 只映射三张派生表 ORM，`service.py:1-11` 明确不写 `memory_records` / `memory_candidates`。F-14 #2 冻结边界在代码层未被突破。 |
| A-2 | **P1 统一治理代码完整但默认关闭**：三层门（ORM / Engine `before_cursor_execute` / DBAPI `set_authorizer`）齐备，`config.py:109` `p1_governance_enabled=False`。这是裁定的 CONDITIONAL 状态，不是缺陷修复目标；本设计不擅自启用。 |
| A-3 | **「唯一写入门面」表述与实现不一致**：`GovernedMemoryGateway` 生产调用点仅 `governance.py:82`，legacy 写走 `authorized_operation`，是两条并行授权链路，二者都进 `authorized_write`。属规格表述问题，登记不擅改（JMR-R-03）。 |
| A-4 | **JMR 未越权写权威记忆**：`DerivedStore` 三表 + 全参数绑定 + 派生行恒 `PENDING` / `target_memory_id=NULL` / `chosen_memory_id=NULL` / `confirmed_at=NULL`；`validate_sources()` 强制 lineage。任何建议变原始记忆必须走人工审核 + P1 治理 + 签名授权。 |
| A-5 | **来源追溯是运行时 JSON 约定，不是 DB 约束**：三张派生表无 `source_memory_id` 单列、无 FK；靠 `metadata_json.source_memory_ids` + `lineage` + `validate_sources()`。强度不足，但加列/FK 触及 §11 迁移冻结，须批准。 |
| A-6 | **任务/成本/审计靠编排层显式补偿**：`TaskRegistry` 自身不过 `WriteGovernor` / `AuditBus` / `CostGovernor`，`service.py` 逐阶段补记。可用但脆弱：成本账本非原子、审计可伪造、无日/月维度、无任务超时/自动重试/熔断。 |
| A-7 | **JKG / JPA 零实现**：三表四关系只存在于规格；`detectors.py:360-378` `group_related()` 只做共享主体分组并自注非 JKG 实现。P2 不得建 `jkg_*` 表、不得开放 JPA L3–L5。 |
| A-8 | **iOS 侧零 JMR 集成**：纯 Expo Go 托管工作流、无自定义原生模块，`JmeClient` 12 个方法全对齐 JME；JMR 无 HTTP 路由 → 真实客户端集成必须先有 API（且需裁定项 2 批准）。 |
| A-9 | **未发现新的可利用 P0**，按任务书第九节第 13 条不触发「立即停止」；既有 10 条 + 新增 4 条 + 24 条 P0-03A 风险全部原样保留、不弱化、不关闭。RK-01 重裁权归负责人。 |
| A-10 | **P2 阶段终态纪律**：JMR 未通过独立验收前不得进入 JKG；P2 完成后提交项目负责人与 ChatGPT 共同审查，不自行宣布验收。 |

---

## B. 当前已有能力与缺失能力

### B.1 已有（源码可核）

| 类别 | 能力 | 证据 |
|---|---|---|
| 记忆底座 | `memory_records` 20 列、FTS5 双虚表 + 6 触发器、v1..v6 迁移定义、22 普通表 + 2 虚表 | `migrations.py:50-493`、`governance/schema.py:42-63` |
| 检索 | 本地 Qdrant、fastembed / deterministic / disabled 三态 embedding、FTS5+向量 RRF 混合检索、一致性对账 | `vector_store.py:59-306`、`embedding.py:35-305`、`hybrid_search_service.py:37-400` |
| 服务 | MemoryService CRUD / 软删除 / 状态机、LifecycleService 总结纠正合并归档遗忘、ApprovalService 事务与 `recover_unknown` | `memory_service.py:64-497`、`lifecycle_service.py:70-1154`、`approval_service.py:95-432` |
| 治理 | `authorized_operation`、签名 grant（服务端独有密钥 / `p1-hmac-sha256-v2`）、三层门、`AuditBus`、`CostGovernor`、`TaskRegistry`、`ReadOnlyProjection` | `governance/*.py`、`p1_gate.py` |
| 抽取 | 规则 + LLM 双引擎、**抽取永不直接写 `memory_records`**、凭证 BLOCK / 候选落库 / PII fail-closed | `extraction/engine.py:114-738`、`extraction/local.py:19-253` |
| **JMR 核心库** | 四类 `PENDING` 建议、优先级链、确定性离线检测、来源校验、幂等 / 暂停 / 恢复 / 取消 / 恢复 / VOID 重建、成本与审计补偿、10 项外置参数 | `jme/app/jmr/*`（8 文件）、`jme/tests/test_jmr_*.py`（3 文件） |
| 测试门禁 | conftest 27/40 常量 + `p0_gate_dist` pytest11 分发包 + `required_plugins` + `run_tests.py` wrapper | `conftest.py:80,116`、`p0_gate_core.py:24-25`、`pytest.ini:12` |
| 客户端 | `JmeClient` 12 方法、`app/jme.tsx` 两 Tab、纯 Expo Go 无原生模块 | `src/services/jme/jmeClient.ts:170-500`、`app/jme.tsx:44-72` |

### B.2 缺失（按任务书七项能力逐条）

| 任务书能力 | 现状 | 缺口 |
|---|---|---|
| 4.1 记忆去重 | 已实现（MERGE 建议，不删不合并原件） | 无「真正重复 vs 相似独立事实」的显式标注字段；审核侧无 `rule` 感知 |
| 4.2 冲突检测 | 已实现（CONFLICT 建议，保留双原件与 before/after） | 「时间更新 / 表述差异 / 信息不足」未显式分类输出；冲突报告无独立视图 |
| 4.3 状态更新建议 | 已实现（STATUS_CHANGE，原文子串状态词） | 无过期 / 失效主动识别（只有 `expires_at` 字段与 lifecycle 的 `review_expiry`，JMR 未消费） |
| 4.4 跨记忆总结 | 已实现（SUMMARY + `related_memory_ids`） | 无「模型推测不得包装成事实」的结构化区分 |
| **4.5 经验提炼** | **未实现** | 无稳定经验 / 规律 / 可复用结论；无「原始事实 / 推导结论 / 模型推测」三分；无置信度与适用范围 |
| **4.6 JKG 关系候选** | **未实现**（只有 `group_related()` 共享主体分组） | 无四谓词候选、无实体类型约束、无候选到 JME 原始 id 的强制绑定 |
| 4.7 来源追溯 | **部分实现** | 无反思任务 ID 之外的「模型及版本 / 提示词版本 / 审核状态 / 结果来源与依据」结构化字段；追溯无 FK / 无单列 |
| 7.2 数据流 | 部分实现 | 审核闭环、治理写入衔接、失败/取消/重试/恢复流程中「超时、重试成本、熔断」缺 |
| 7.4 调度 | **未实现** | 手动/定时/条件/批量/优先级/超时/重试/熔断全缺；现有只有 pause/resume/cancel/recover + 幂等 |
| 7.5 成本 | 部分实现 | 无独立日/月预算、无模型降级策略、无失败重试成本上限、无逐次调用记录审计（只有 `model_calls` 计数） |
| 7.6 安全隐私 | 部分实现 | `assert_writable` 只扫凭证不扫 PII；无敏感记忆分级、日志脱敏策略、审核权限分级、提示词注入防护条款 |
| 7.7 iOS 集成 | **未实现** | 无 `/api/v1/jmr/*`、无客户端类型 / 方法 / 页面入口 |
| 独立验收 | **未实现** | 无独立验收 Agent 结论（只有独立**设计**审查 CONDITIONAL PASS） |

---

## C. JMR 完整架构设计

### 1. 模块边界（7.1）

#### 1.1 职责

JMR 是**派生分析模块**：只读 JME 授权投影，对已有原始记忆做确定性 / 可解释的整理，产出**带来源、带置信度、带审核状态的派生候选与建议**；不产生权威事实，不修改、不删除、不合并、不归档任何原始记忆。

#### 1.2 输入 / 输出 / 依赖

| 项 | 内容 |
|---|---|
| 输入 | ① `ReadOnlyProjection.for_module("JMR").read_memories(status="ACTIVE", page, page_size)` 返回的 `MappingProxyType` 行 + `lineage`；② `task_id` / `run_id` / `resume` / `memory_type`；③ `JMRConfig`（`JME_JMR_*`，10 字段）；④ 外部控制状态（`TaskRegistry` 的 PAUSED / CANCELLED） |
| 输出 | ① 三张既有派生表的 `PENDING` 行（`memory_merges` / `memory_corrections` / `memory_summaries`）；② `JMRRunResult`（task_id / run_id / status / created 四键 / skipped_idempotent / memory_rows / projection_digest / failure_reason）；③ `memory_audit_logs` 中 `P1:JMR_*` 行；④ `p1_tasks` / `p1_task_events` 状态流水；⑤ `system_settings.p1.cost.*` 成本计数 |
| 依赖 | `ReadOnlyProjection`、`TaskRegistry`、`CostGovernor`、`AuditBus`（全部为 P1 既有组件）、`core/dedup.py`、`core/security_gate.py`、`services/reflection/local.py`、`MemorySummary/MemoryCorrection/MemoryMerge` ORM |
| 不依赖 | 任何 LLM provider（首期离线）、任何新数据库 / 消息队列 / 运行时、任何 `MemoryRepository` 写方法、任何 `LifecycleService` 确认方法 |

#### 1.3 禁止行为（硬边界，逐条对应冻结条款）

| # | 禁止 | 依据 |
|---|---|---|
| P-1 | 不 INSERT / UPDATE / DELETE `memory_records`、`memory_candidates` | F-14 #2；`store.py:1-12` |
| P-2 | 不建立第二套权威长期记忆系统 / 第二套成本账本 / 第二套审计表 | F-0a / F-14 #1；`Authority-Spec.md:141, 133` |
| P-3 | 不新增表 / 列 / 索引 / DDL，不新增 v7 迁移，不连生产库 | D-2；§11；任务书第九节 |
| P-4 | 不调用 `review_summary` / `resolve_correction` / `confirm_merge` 等确认链 | D-9；`Authority-Spec.md:92` |
| P-5 | 不把 `assert_read_only()==True` 当只读隔离证据；不反射 `.__func__.__globals__`；不自行 `sqlite3.connect` | D-10；RK-P1-G / RK-P1-H |
| P-6 | 不接收客户端身份串；只用固定 `principal_id="svc:jmr"` / `trigger="JMR"` | F-14 #3；`service.py:51-54` |
| P-7 | 不建 `jkg_nodes/edges/edge_sources` 表、不写正式图谱、不自扩实体或关系类型 | F-0b / F-14 #6 |
| P-8 | 不开放 JPA L3–L5、不实现自主执行 | F-0c / F-14 #7 |
| P-9 | 不物理 DELETE 派生行（只置 `status=VOID`），不用 `DROP TABLE` 回滚 | `Authority-Spec.md:54, 208` |
| P-10 | 不把研究文档架构建议写成已实现功能、不把测试通过等同安全验收通过 | F-14 #9 |
| P-11 | 不加载不可信第三方 Python；派生模块按「受信任内部模块」设计 | 方案 A；`MASTER_STATUS §8.2:199` |
| P-12 | 不擅自改 P1 核心安全模块（`p1_gate.py` / `projection.py` / `governance/*` / `lifecycle_service.py`） | `MASTER_STATUS §8.2:220` 待批准小修 |

#### 1.4 与 JME / JKG / JPA / Approval / Governance 协作矩阵（核心问题 3）

| 对端 | 方向 | 接口 | 约束 |
|---|---|---|---|
| **JME** | JME → JMR（单向只读） | `ReadOnlyProjection.for_module("JMR")`，`lineage={authority:'JME', table:'memory_records', memory_id, source_candidate_id}` | 只读投影；JMR 不得反向写；JME 不得 import JMR（`Authority-Spec.md:187`） |
| **Governance** | JMR → Governance（**仅在人工审核通过后，由审核链路发起**） | `authorized_operation()` / `GovernedMemoryGateway.create_memory|update_memory|delete_memory` + `SignedGrant` | JMR 自身**不签发 / 不消费 grant**；不缓存 principal；幂等键含 `task_id + run_id + source_memory_ids` |
| **Approval Service** | JMR 产出 → 审核 | `memory_candidates` 的 `/candidates/{id}/approve`（`ApprovalService`） | 按 §14 #2，JMR **完全避开**该表；该链路只服务抽取候选，JMR 建议不走它 |
| **LifecycleService** | JMR 产出 → 审核 | `/summaries/{id}/review`、`/corrections/{id}/resolve`、`/merges/confirm`（`lifecycle.py:88,143,172`） | 这三个方法**会经 `MemoryService` 写回 `memory_records`**（`lifecycle_service.py:323,469,628`），治理激活时必须置于授权上下文内；JMR 不调用它们 |
| **AuditBus** | JMR → Audit | `record(principal_id="svc:jmr", trigger="JMR", ...)` → `memory_audit_logs` | 字段齐备 ≠ 不可伪造（`Authority-Spec.md:136`）；不建第二套审计表 |
| **CostGovernor** | JMR → Cost | `enforce(expected_cost_cny/expected_tokens/model_calls)` 前置、`record(cost_cny/tokens/model_calls)` 后置 → `system_settings.p1.cost.*` | 不建第二套账本；`CostBlockedError` 不吞、走 `TaskRegistry.fail` |
| **TaskRegistry** | JMR ↔ Task | `create/start/succeed/fail/pause/resume/cancel/recover` → `p1_tasks` / `p1_task_events` | `FAILED` 只能从 `RUNNING` 进入；`recover()` 后须再 `start()`；TaskRegistry 自身不过治理链路，JMR 编排层显式补偿 |
| **JKG** | JMR → JKG（**后续阶段，首期只给候选**） | 【新增·需批准】`relation_candidates` 结构化输出（不落 `jkg_*` 表） | 严格 3 实体 / 4 关系；每条候选绑定 `memory_records.id`；JMR 未独立验收前不得进入 JKG |
| **JPA** | 无直接接口 | 无 | JPA 首期 L0–L2 且未实现；P2 不得借 JMR 输出绕过分级 |
| **iOS App** | App → JME API → JMR（经 HTTP） | 【新增·需批准】`/api/v1/jmr/*` 端点族 | Expo Go 兼容、纯 HTTP + `X-API-Token`、无自定义原生模块、无假数据 |

---

### 2. 数据流（7.2 十条，逐条）

> 通用前置：所有流程运行在**受信任内部模块**上下文；所有写入为短事务、全参数绑定；所有派生行恒 `PENDING`；`TaskRegistry` 状态在阶段边界检查。

#### 流程 1 · 原始记忆进入 JMR

```
POST /api/v1/jmr/runs 【新增·需批准】 或 进程内 build_jmr_service(manager).run(...)
   → TaskRegistry.create(task_id, task_type="JMR_REFLECTION")（已存在则 noop=True）
   → TaskRegistry.start()
   → ReadOnlyProjection.for_module("JMR").read_memories(status="ACTIVE", page=1..N, page_size=100)
   → 每页 MappingProxyType 行（14 字段 + lineage）→ SourceRecord.from_projection()
   → digest_of_records(rows)（读到的快照，仅用于比对；验收须另用独立新连接 content_digest()）
   → 窗口上限 max_memories=200；超出部分本轮不读（漏报，非越权）
```
落点：无写入。状态：`RUNNING`。缺口：无 HTTP 入口（G-02）、无调度触发（G-03）、默认配置下 `p1_tasks` 未安装（JMR-R-07）。

#### 流程 2 · 记忆去重

```
SourceRecord 集合
   → find_duplicate_clusters(rows, threshold=0.82, subsumption=0.65)
       ① 规范化内容相等 → 重复
       ② 一方为另一方子串 且 min(len)/max(len) ≥ 0.65 → 重复
       ③ 显著 token Jaccard ≥ 0.82 → 重复（不用含 CJK 单字的 dedup.similarity）
   → 并查集成簇（≥2 条）→ DuplicateCluster(memory_ids, reason, confidence)
   → cluster_pairs(clusters) 登记排除集
   → provenance.validate_sources() → deterministic_id(rule="MERGE", sorted(ids), "jmr-v1")
   → assert_writable(content/summary/metadata_text)（仅凭证扫描）
   → DerivedStore.upsert_merge(...) → memory_merges(PENDING, target_memory_id=NULL,
        merged_memory_ids_json=原始 id 数组, metadata_json.rule=MERGE)
   → AuditBus.record(P1:JMR_PROPOSAL:SUCCEEDED) + CostGovernor.record
```
**不删除、不合并、不覆盖原件**（任务书 4.1）。【新增·待确认】在 `metadata_json` 增加 `duplicate_class ∈ {EXACT, SUBSUMPTION, SEMANTIC}` 与 `independent_fact_candidate: bool`，供审核侧区分「真正重复」与「相似但独立的事实」；不新增列、不改 `RULES`，兼容 §5 冻结契约。

#### 流程 3 · 冲突检测

```
SourceRecord 集合（排除 cluster_pairs）
   → find_status_changes(rows, min_group=2, exclude_pairs=excluded)   ← 优先级链第 2 位
   → find_conflict_pairs(rows, max_similarity=0.80,
        exclude_pairs = cluster_pairs(clusters) | status_pairs(status))
   → ConflictPair(memory_id_a, memory_id_b, reason, confidence)
   → 【新增·待确认】conflict_class ∈ {FACT_CONFLICT, TIME_UPDATE, WORDING_DIFF, INSUFFICIENT_INFO}
   → validate_sources() + deterministic_id(rule="CONFLICT", ...)
   → DerivedStore.upsert_correction(...) → memory_corrections(PENDING, chosen_memory_id=NULL,
        before_state_json / after_state_json 双快照, metadata_json.rule=CONFLICT)
```
**保留原始记忆来源，双方记录都在；不认定某条为错误、不删除另一条**（任务书 4.2）。时间变化由 `STATUS_CHANGE` 承接，不被 `CONFLICT` 吞掉（v1.2 D-11）。

#### 流程 4 · 状态更新建议

```
SourceRecord 集合中先过滤「不含状态词」的行
   → 按 subject key 分组（依赖稳定 ASCII 标识符，如 Phoenix），组内 created_at 升序
   → STATUS_TOKENS 原文子串：进行中/进行→IN_PROGRESS，已完成/完成→DONE，
       暂停→PAUSED，取消→CANCELLED，上线→LIVE，下线→OFFLINE，
       在职→ACTIVE，离职→INACTIVE，有效→ACTIVE，失效/作废→VOID
   → 相邻两条状态规范值不同 → StatusChange(memory_id, earlier_memory_id, subject,
       before_status, after_status, reason)
   → A→B→A 反例只产出相邻两对，不合并、不跳过中间态
   → DerivedStore.upsert_correction(...) → memory_corrections(PENDING, rule=STATUS_CHANGE)
```
【新增·待确认】过期/失效识别：读取 `memory_records.expires_at` 与 `updated_at`，对 `expires_at < now` 或长期未复核的 ACTIVE 记忆产出 `rule=STATUS_CHANGE` 的 `EXPIRY_REVIEW` 子类建议（仍落 `memory_corrections`，不改 `RULES`）。**只形成建议，不自动改状态**（任务书 4.3）；更新操作必须经统一治理与必要审批。

#### 流程 5 · 跨记忆总结

```
SourceRecord 集合
   → group_related(rows) → RelatedGroup(subject, memory_ids, reason)（共享主体标识，≥2 条）
   → build_summary_draft(rows, summary_type="REFLECTION")（复用 local.build_summary，按 memory_type 分组 + 内容预览去重）
   → validate_sources()：source_memory_ids 全部在本次投影窗口内、lineage.authority=="JME"
   → deterministic_id(rule="SUMMARY", ...)
   → DerivedStore.upsert_summary(...) → memory_summaries(PENDING, summary_type=REFLECTION,
       memory_ids_json / source_ids_json, confirmed_at=NULL,
       metadata_json 含 rule / source_memory_ids / lineage / task_id / run_id /
       algorithm_version / projection_digest / related_memory_ids / related_groups)
```
**参与总结的原始记忆 ID 全部保留、可追溯**（任务书 4.4）。【新增·待确认】`claim_type` 字段（`SUMMARY` 行内 metadata）区分「原始事实摘引 FACT」与「归纳 INFERENCE」，禁止把模型推测包装成事实；首期为离线确定性策略，不产生 `SPECULATION`。

#### 流程 6 · 经验提炼 【新增·需批准】

```
历史 SUMMARY / STATUS_CHANGE 派生行 + 原始投影
   → 稳定模式抽取：同一 subject 在 ≥3 个不同时间窗口出现同向状态/结论 → 候选经验
   → 每条经验强制四元组：
       claim_type   ∈ {FACT, INFERENCE, SPECULATION}   # 原始事实 / 推导结论 / 模型推测
       confidence   ∈ [0,1]（沿用检测器置信度，不虚增）
       scope        = {subject, memory_types, time_window, source_memory_ids}
       evidence     = 参与推导的 memory_records.id 数组 + lineage
   → 落点（保守路径，不改 RULES 冻结四词表、不新增表/列）：
       memory_summaries 行，summary_type="EXPERIENCE"（新 subtype，不是新 rule），
       metadata_json.rule="SUMMARY"、metadata_json.experience=上述四元组、
       status=PENDING
   → 审核侧按 claim_type 分级呈现；SPECULATION 不得被提升为权威事实
```
**兼容策略**：`RULES`、`JMRRunResult.created` 四键、`deterministic_id` 规则、审计 action 全部不变；`created["SUMMARY"]` 计数包含 EXPERIENCE 行，另在 `metadata_json.experience` 中可筛选。若负责人要求独立 `EXPERIENCE` rule，则属**修改 §5 冻结契约**，必须单独批准并同步测试规格（列入 §14）。

#### 流程 7 · JKG 关系候选生成 【新增·需批准】

```
RelatedGroup（共享主体分组） + 原始投影内容
   → 实体识别仅限 3 类：Person / Project / Event（F-0b）
   → 关系候选仅限 4 谓词、方向严格按 §6.2：
       WORKS_ON    Person → Project
       ATTENDS     Person → Event
       BELONGS_TO  Event  → Project
       KNOWS       Person → Person（subject_id != object_id 强制）
   → 每条候选结构（不落 jkg_* 表、不写正式图谱）：
       {predicate, subject_type, subject_key, object_type, object_key,
        source_memory_ids[], lineage[], confidence, rule_version, task_id, run_id}
   → 落点（保守路径）：memory_summaries 的 metadata_json.relation_candidates[]，
       或 JMRRunResult 的结构化只读输出；**不建表、不建边、不写图谱**
   → 每条候选必须能追溯到 JME 原始记忆 ID；无法绑定 → 丢弃并写 DENIED 审计
```
**默认保守路径**：沿用历史设计 §16 裁定项 1 —— P2 **只保留 `group_related()` 分组，不产出四谓词候选**。是否开放本流程由负责人裁定；开放后仍**不得**自建实体/关系类型、不得绕过 JKG 与统一治理、不得在 JMR 独立验收前进入 JKG。

#### 流程 8 · 反思结果进入审核

```
三张派生表 PENDING 行
   → 【新增·需批准】JMRReviewBridge（独立新模块，不改 lifecycle_service.py）
       ① 按 rule 路由审核视图（MERGE→merges / CONFLICT|STATUS_CHANGE→corrections / SUMMARY→summaries）
       ② 审核展示前「来源二次校验」：按 source_memory_ids 重新查 memory_records、
          重算 lineage（不信任存储的 authority/table 字段）、确认原件仍 ACTIVE 且内容未变
       ③ 校验失败 → 该建议置 status=VOID + DENIED 审计，不进入审核
   → 人工审核（现有 `/summaries/{id}/review`、`/corrections/{id}/resolve`、`/merges/confirm`，
      由 LifecycleService 承接；或经新 `/api/v1/jmr/proposals/{id}/review` 转发）
   → 【新增·需批准】审核状态回写：审核结果（APPROVED / REJECTED / VOID）+ reviewer 主体
      + 审核时间 + 关联 task_id/run_id 写入派生行 metadata_json.review；
      JMR 结果状态由 PENDING → APPROVED / REJECTED（**派生行状态，不是原始记忆状态**）
```
**关键**：JMR 自身不调用任何确认链（D-9）；若实现桥接层时必须修改 `LifecycleService` 或 P1 核心模块，属【需批准】且需单独批次。

#### 流程 9 · 审核通过后进入统一治理写入流程

```
人工 APPROVED（且内容命中「修改原始记忆」语义）
   → 组装一次新的、经签名授权的操作：
       TrustedPrincipal（服务端签发，MAC = HMAC-SHA256，服务端独有密钥）
       SignedGrant（operation / object_ref / grants / task_id / run_id / nonce /
                    issued_at / expires_at / key_version / signature）
   → authorized_operation(...) 或 GovernedMemoryGateway.create_memory|update_memory|delete_memory
   → WriteGovernor.authorize()：① 可信主体 MAC ② MEMORY_WRITE 能力 ③ 签名 grant
                                ④ CostGovernor.enforce ⑤ AuditBus.record
   → 三层门校验（ORM / Engine / DBAPI）→ 写入 memory_records
   → grant consume（一次性 CONSUMED）+ SUCCEEDED 审计 + cost record
```
**JMR 不签发、不消费 grant，不缓存 principal**（`MASTER_STATUS §8.2:201,206`）。幂等键 = `task_id + run_id + 排序 source_memory_ids + operation`，防审批重放双写（对应已登记的 grant TOCTOU 风险）。**任何绕过该链路的快捷写入路径一律禁止**（F-14 #5）。

#### 流程 10 · 反思任务失败、取消、重试及恢复

```
阶段边界 _check_control() 读 TaskRegistry 状态
   ├─ PAUSED    → 立即返回 status="PAUSED"，已写派生行保留，不写新行
   ├─ CANCELLED → 立即返回 status="CANCELLED"，终态，重复 cancel 返回 noop=True
   └─ RUNNING   → 继续
异常分支：
   ├─ CostBlockedError → TaskRegistry.fail(reason="cost_governance_blocked")
   │                     + FAILED 审计 + JMRRunResult.status="BLOCKED"（自有命名空间）
   ├─ JMRProvenanceError / JMRUnsafeTextError → 跳过该建议 + DENIED 审计，run 继续
   └─ 其它异常 → TaskRegistry.fail(reason=...) + FAILED 审计 + status="FAILED"
恢复：
   recover() → CREATED（只重置状态，不重放副作用，replay_side_effects=False）
   run(resume=True) → 必须再次 start()（CREATED→RUNNING）→ 各阶段 → succeed()
   幂等兜底：deterministic_id + upsert 三态（新建 True / VOID 复活 True / 非 VOID 跳过 False）
   void_and_rebuild() → 置 VOID（不 DELETE）→ 重跑 → VOID 行复活；
                        强判据：重建后 PENDING 行数 == 重建前非 VOID 行数，
                        且 memory_records 全列 digest 不变
```
【新增·需批准】缺口补齐：① **超时**——`TaskRegistry` 表无 timeout 列，保守方案在编排层用 `JMRConfig` 新增 `stage_timeout_seconds`（默认 300）做协作式超时检查（阶段边界读时钟），不建表、不强制杀线程；② **重试**——`run(resume=True)` 手动重试，不引入自动重试守护进程（§10 冻结「不引入第二套调度守护进程」）；③ **任务级熔断**——连续 N 次 FAILED（默认 3）由编排层置 `p1.cost.breaker.jmr` 并拒绝新 run，复用 `CostGovernor.anomaly/trip`，不改治理组件；④ **重试成本上限**——重试沿用同一 `task_id`，累计 `model_calls`/`cost_cny` 受同一 `task_call_limit` / `task_budget_cny` 约束，不重置账本。

---

### 3. 数据结构（7.3）

#### 3.1 是否需要新增数据表

**结论：不需要，且本阶段禁止新增。**

| 理由 | 依据 |
|---|---|
| 现有三张派生表 `memory_summaries` / `memory_corrections` / `memory_merges`（v5）已能承载全部四类建议 + 【新增】经验 / 关系候选 / 冲突分类 / 审核状态（经 `metadata_json`） | `migrations.py:233,259,282` |
| 任务状态有 `p1_tasks` / `p1_task_events`；审计有 `memory_audit_logs`；成本有 `system_settings.p1.cost.*` | `governance/schema.py:42-63`、`audit_bus.py:38-156`、`cost_governor.py:35-39` |
| 新增表会触发 `MIGRATIONS` v7 或独立安装器，触及 §11 迁移冻结与任务书第九节禁止项 2/3 | `Authority-Spec.md:155-165` |
| 历史 v1.2 D-2 已确立「零新表、零新列、零 DDL」并经独立设计审查 CONDITIONAL PASS | 历史设计 §3 D-2、§19 |

> 若负责人后续批准「派生表加 `source_memory_id` 单列 / FK」或「`jmr_runs` 表」，属**架构变更**，必须单独批次 + 迁移 5 类测试 + 独立复核，见 §14。

#### 3.2 复用表与承载字段

| 用途 | 表 | 承载列 | 新增 `metadata_json` 键【新增】 |
|---|---|---|---|
| 重复 / 合并建议 | `memory_merges` | `merged_memory_ids_json` / `new_content` / `new_summary` / `reason` / `status=PENDING` / `target_memory_id=NULL` | `source_memory_ids` `lineage` `task_id` `run_id` `rule=MERGE` `algorithm_version` `projection_digest` `duplicate_class` `independent_fact_candidate` `expires_at` `generation` `review` |
| 冲突 / 状态更新建议 | `memory_corrections` | `memory_id_a` / `memory_id_b` / `reason` / `before_state_json` / `after_state_json` / `status=PENDING` / `chosen_memory_id=NULL` | 同上 + `rule=CONFLICT\|STATUS_CHANGE` `confidence` `conflict_class` `status_subclass` `expires_at` `generation` `review` |
| 总结 / 经验 / 关系候选 | `memory_summaries` | `memory_ids_json` / `source_ids_json` / `title` / `content` / `summary_type=REFLECTION\|EXPERIENCE` / `status=PENDING` / `confirmed_at=NULL` | 同上 + `rule=SUMMARY` `related_memory_ids` `related_groups` `claim_type` `experience` `relation_candidates` `expires_at` `generation` `review` |
| 反思任务 | `p1_tasks` | `task_id` / `task_type=JMR_REFLECTION` / `status` / `failure_reason` / `metadata_json` | — |
| 任务流水 | `p1_task_events` | `run_id` / `event_type` / `from_status` / `to_status` / `detail_json` | — |
| 审计 | `memory_audit_logs` | `action=P1:JMR_*:*` / `actor` / `detail_json` | — |
| 成本 | `system_settings` | `p1.cost.task.{task_id}` / `p1.cost.batch.*` / `p1.cost.rate.*` / `p1.cost.breaker` | 【新增·需批准】`p1.cost.daily.*` / `p1.cost.monthly.*` |

**冻结契约不动**：`RULES` 仍为 `("MERGE","CONFLICT","STATUS_CHANGE","SUMMARY")`；`JMRRunResult.created` 四键不变；`deterministic_id` 不变；`upsert_*` 三态不变；审计固定主体 / trigger / action 不变；派生行恒值不变。所有【新增】信息一律进 `metadata_json`，**不新增列**。

#### 3.3 反思任务 / 结果如何记录

- 任务：`TaskRegistry.create(task_id, task_type="JMR_REFLECTION")` → `p1_tasks`；每次 `run` 用独立 `run_id`；阶段事件写 `p1_task_events`。重复 `create` 返回 `noop=True` 且不追加事件。
- 结果：三张派生表 `PENDING` 行；`JMRRunResult` 为**内存对象不是持久化实体**。若要跨进程查询历史运行结果【新增·待确认】，保守方案是从 `p1_task_events.detail_json` + `memory_audit_logs` 的 `task_id/run_id` 反查，**不新增结果表**。

#### 3.4 来源追溯机制（核心问题 6）

| 字段要求（任务书 4.7） | 现有承载 | 状态 |
|---|---|---|
| 原始记忆 ID | `metadata_json.source_memory_ids[]` + 三表 `*_memory_ids_json` | 已实现 |
| 关联记忆 ID | `metadata_json.related_memory_ids` / `related_groups`、corrections 双 id | 已实现 |
| 反思任务 ID | `metadata_json.task_id` / `run_id`、审计 `detail_json` | 已实现 |
| 反思时间 | 三表 `created_at` / `updated_at`、审计 `executed_at` | 已实现 |
| 使用的模型及版本 | `algorithm_version="jmr-v1"` + `engine="offline-local"`【新增·待确认】 | 部分（首期无模型；若接入在线 LLM 须记 `provider/model/version`） |
| 处理规则 / 提示词版本 | `algorithm_version` + `rule` + `rule_version`【新增·待确认】 | 部分（离线规则无提示词；接入 LLM 后须记 `prompt_version`） |
| 反思结论 | `content` / `reason` / `new_content` / before-after 快照、`claim_type`【新增】 | 已实现 + 增强 |
| 置信程度 | `confidence`（检测器实算，不虚增）、`memory_corrections.metadata_json.confidence` | 部分 |
| 审核状态 | 派生行 `status=PENDING`；【新增·需批准】`metadata_json.review` 记录 APPROVED/REJECTED + 主体 + 时间 | 部分 |
| 结果来源与依据 | `lineage`（`authority/table/memory_id/source_candidate_id`）+ `projection_digest` + `evidence[]`【新增】 | 部分 |

**强制校验链**：`validate_sources()` 写入前校验（id 在投影窗口内、大小写敏感精确匹配、`lineage.authority=="JME"` / `table=="memory_records"` / `memory_id==row.id`）→【新增·需批准】审批期二次校验（按 id 重查 `memory_records` 并重算 lineage，不信任存储字段）→ 违反抛 `JMRProvenanceError` + DENIED 审计。

**如实登记限制**：追溯是 `metadata_json` 的运行时约定，三表无 FK / 无 `source_memory_id` 单列（历史设计 §7 已登记）；单窗口 `max_memories=200` 上限，`source_memory_ids` 不得引用窗口外记忆（漏报而非越权）。

#### 3.5 重复执行、过期结果、并发冲突

| 关切 | 方案 |
|---|---|
| 重复执行保护 | ① `deterministic_id(rule, sorted(source_memory_ids), algorithm_version)` → 同一输入恒同 id；② `upsert_*` 三态（新建 / VOID 复活 / 非 VOID 跳过并计入 `skipped_idempotent`）；③ `TaskRegistry.create` 幂等；④ `run(resume=False)` 见 `SUCCEEDED` 直接返回既有结果、不重放副作用；⑤ 治理写入层幂等键 `task_id+run_id+源 ids+operation` |
| 过期结果 | 【新增】`metadata_json.expires_at`（默认 `created_at + 30 天`，由 `JME_JMR_RESULT_TTL_DAYS` 外置）+ `generation`（`algorithm_version` 变更即递增）；编排层在每轮 run 开始时扫描本模块派生行，对超期 / 低代数 / 源记忆已 DELETED 或 MERGED 的行置 `status=VOID`（**不物理删除**）；重新检测时由 VOID 复活机制刷新。不新增列、不改 `RULES` |
| 并发冲突 | ① 单一写入者：同一 `task_id` 由 `p1_tasks` 状态机串行化，`RUNNING` 期间拒绝第二个 `start`；② 各组件**各自短事务**，禁止外层长事务嵌套（`TaskRegistry` / `CostGovernor` 会自开 session，外层持锁触发 `database is locked`）；③ 全参数绑定 SQL（`metadata_json.lineage` 含 `"table":"memory_records"` 字面量，绑定可避免被 `statement_needs_authorization` 误判为受保护写）；④ 派生行按确定性 id 唯一，`VOID` 复活用条件 UPDATE；⑤ 已登记风险：成本账本 read-modify-write 非原子、grant 消费 TOCTOU —— JMR 不自行签发/消费 grant，且幂等键去重 |

---

### 4. 任务调度（7.4，逐项对照现有实现）

**前提交底**：`TaskRegistry` 实测只有 `create/start/succeed/fail/transition/pause/resume/cancel/recover` + 幂等（`task_registry.py:59-323`）；**无超时、无自动重试、无任务级熔断、无优先级、无定时/条件触发**；`main.py:58-62` lifespan 为空、无调度器。`Authority-Spec.md:149` 冻结「首期不建复杂 Agent Runtime，不引入第二套调度守护进程」。

| # | 能力 | 现状 | 设计方案 | 标注 |
|---|---|---|---|---|
| 1 | 手动触发 | 进程内 `build_jmr_service().run()` 可用；无 HTTP | 【新增】`POST /api/v1/jmr/runs`，参数 `task_id / run_id / memory_type / resume`，带 `X-API-Token` | 【需批准】裁定项 2 |
| 2 | 定时触发 | 未实现 | 【新增·待确认】保守路径：不引入 APScheduler / cron 守护进程；在 FastAPI `lifespan` 内以 `asyncio` 后台任务 + `JME_JMR_SCHEDULE_HOURS`（默认 `0` = 关闭）做协作式周期触发；**任何定时触发默认关闭**，须负责人批准后在配置中显式开启 | 【需批准】触及 §10 冻结 |
| 3 | 条件触发 | 未实现 | 【新增·待确认】条件 = `memory_records` 新增 ACTIVE 行数 ≥ `JME_JMR_TRIGGER_NEW_MEMORIES`（默认 50）或距上次成功 run ≥ `JME_JMR_TRIGGER_INTERVAL_HOURS`（默认 24）；由编排层在手动/定时入口处做前置判断，不常驻轮询 | 【需批准】 |
| 4 | 批量处理 | 已实现（`page_size=100` / `max_memories=200` 分页窗口） | 保持；【新增】批量 run 用 `batch_id` 关联多个 `task_id`，每任务独立 `run_id`，成本走 `CostGovernor` 的 `batch_call_limit` | 【继承】+【新增】 |
| 5 | 任务优先级 | 未实现（`p1_tasks` 无 priority 列） | 【新增·待确认】不新增列；优先级由 `metadata_json.priority`（默认 `NORMAL`）在编排层排序实现，仅影响同一进程内待执行队列顺序，不保证跨进程 | 【待确认】 |
| 6 | 暂停 / 恢复 | **已实现** | `pause()` → 阶段边界 `_check_control()` 返回 `PAUSED`、保留已写行；`resume()` + `run(resume=True)`（内部再 `start()`） | 【继承】 |
| 7 | 取消 | **已实现** | `cancel()` → `CANCELLED` 终态、不写新行；重复 `pause/cancel` 返回 `noop=True` | 【继承】 |
| 8 | 超时 | 未实现（表无 timeout 列） | 【新增】编排层协作式超时 `JME_JMR_STAGE_TIMEOUT_SECONDS=300`，阶段边界读时钟，超时 → `TaskRegistry.fail(reason="stage_timeout")`；**不强制杀线程** | 【新增】 |
| 9 | 重试 | 未实现（只有 `recover()` 手动重置） | 【新增】手动 `run(resume=True)` 为唯一重试路径；`JME_JMR_MAX_RETRIES=3` 由编排层计数（记在 `p1_tasks.metadata_json`），超限置熔断；不引入自动重试守护进程 | 【新增】 |
| 10 | 幂等性 | **已实现** | 见 §3.5 | 【继承】 |
| 11 | 失败恢复 | **已实现**（`recover` 不重放副作用 + upsert 幂等 + `void_and_rebuild`） | 保持；补超时 / 重试计数 / 熔断联动 | 【继承】+【新增】 |
| 12 | 熔断 | 未实现（只有 `CostGovernor` 的成本熔断 `anomaly/trip/reset_breaker`） | 【新增】复用 `CostGovernor.trip()`，键 `p1.cost.breaker.jmr`；连续 3 次 FAILED 或 `CostBlockedError` 触发，熔断期间 `enforce()` 拒绝新 run；`reset_breaker()` 由人工恢复 | 【新增】 |

**并发上限**：`JME_JMR_MAX_CONCURRENT_RUNS=1`（默认单写入者），由 `p1_tasks` 状态机保证；不引入分布式锁 / 消息队列。

---

### 5. 模型调用和成本控制（7.5）

#### 5.1 模型选择策略与任务分配

| 反思任务 | 模型 | 理由 |
|---|---|---|
| 去重 / 冲突 / 状态变化（流程 2/3/4） | **离线确定性规则**（`detectors.py`，无模型调用） | 可解释、可复现、零成本、零隐私外发；历史设计 §8 已冻结 |
| 跨记忆总结（流程 5） | 离线 `local.build_summary`（无模型调用） | 同上 |
| 经验提炼（流程 6）【新增】 | 默认离线稳定模式抽取；【需批准】可选在线 LLM | 默认不联网、不新增依赖 |
| JKG 关系候选（流程 7）【新增】 | 默认离线规则；【需批准】可选在线 LLM | 同上 |
| 「模型及版本 / 提示词版本」追溯 | `algorithm_version="jmr-v1"` + `engine="offline-local"`；接入在线 LLM 后须记 `provider / model / version / prompt_version` | 首期无模型，如实标注 |

**默认成本口径**：`JMRConfig.expected_cost_cny=0.0` / `expected_tokens=0` / `model_calls_per_stage=1`；`model_calls=1` 是**编排层计数占位**（表示一次「反思阶段」），不是真实 LLM 调用，必须在审计中如实标注，不得包装成模型调用成本。

#### 5.2 预算、拦截与降级（复用现有 Cost Governance，不建独立体系）

| 关切 | 现状 | 设计 |
|---|---|---|
| Token 预算 / 单任务成本上限 | `CostGovernor` 有 `task_budget_cny` / `task_token_limit` / `task_call_limit` / `batch_call_limit`，但 `governance/config.py:49-53` 默认全 0 = 不限 | 【新增·需批准】为 JMR 设默认上限：`JME_P1_TASK_BUDGET_CNY=0.50`、`JME_P1_TASK_TOKEN_LIMIT=20000`、`JME_P1_TASK_CALL_LIMIT=20`、`JME_P1_RATE_LIMIT_PER_MINUTE=6`、`JME_P1_BREAKER_THRESHOLD=3`。**均为配置默认值建议，须负责人批准后写入配置；本轮不改配置** |
| 每日 / 每月预算 | **无独立维度**（只有每分钟速率 + `BudgetGuard` 30 天滚动） | 【新增·需批准】在**同一 `system_settings` 表**下扩 `p1.cost.daily.{YYYY-MM-DD}.{scope}` / `p1.cost.monthly.{YYYY-MM}.{scope}` 键，由 `JMRCostPolicy` 编排层封装读取与累加；**不建第二套账本、不改 `budget.py` 的 30 天滚动口径**。默认值：日 `5.00 CNY`、月 `50.00 CNY`。若允许改 `cost_governor.py` 则优先下沉到组件内（需单独批准） |
| 超预算拦截 | `CostGovernor.enforce()` → `CostBlockedError` 已实现 | `enforce` 每阶段**前置**、`record` **后置**；`CostBlockedError` 不吞、走 `TaskRegistry.fail` + FAILED 审计 + `status="BLOCKED"`；`llm_budget_cny` 全局 `BudgetGuard.check()` 为最后一道 |
| 模型降级 | ExtractionEngine 已有 `AUTO → local` 降级模式（`engine.py:353-371`） | 【新增】JMR 若未来接入在线 LLM，降级链 = `高价模型 → 低价模型 → 离线 local 确定性策略`；**只向低价/离线降级，不自动升价**（对齐 README 约束）；降级事件写 `P1:JMR_MODEL_DOWNGRADE:SUCCEEDED` 审计 + `metadata_json.engine="offline-local"` |
| 失败重试成本限制 | 未实现 | 【新增】重试沿用同一 `task_id`，累计 `model_calls` / `cost_cny` 受同一 `task_call_limit` / `task_budget_cny` 约束，**不重置账本**；`JME_JMR_MAX_RETRIES=3` 与日/月上限双重约束 |
| 调用记录与成本审计 | `system_settings.p1.cost.*` 计数 + `memory_audit_logs` 的 `P1:JMR_*` 行；**无逐次调用流水表** | 【新增·需批准】不新增表；每次 `enforce/record` 写一条 `P1:JMR_COST:<status>` 审计，`detail_json.extra` 带 `task_id/run_id/stage/model_calls/tokens/cost_cny/budget_snapshot/degraded`。如实登记「审计字段齐备 ≠ 不可伪造」 |

**必须复用**：`CostGovernor.enforce/record`、`BudgetGuard.check/record`、`CostBlockedError`（`governance/errors.py:19-21`）、`system_settings` 唯一账本。**禁止**为 JMR 另建成本表或独立预算逻辑。已登记缺陷（非原子 read-modify-write、check/record 分离）由编排层「前置 enforce / 后置 record / 异常不吞」补偿，不强修组件。

---

### 6. 安全与隐私（7.6）

| 关切 | 分析 | 设计 |
|---|---|---|
| 敏感记忆处理 | `assert_writable`（`security_gate.py:198-224`）**只扫凭证、不扫 PII**；`ApprovalService` 的 `SENSITIVE_PII` 双授权保持 fail-closed（U-02，未完成前不得开放） | 【新增·需批准】`JMRSensitiveFilter`（独立新模块）：分级 `PUBLIC / PERSONAL / SENSITIVE / CREDENTIAL`；CREDENTIAL 命中直接丢弃建议 + DENIED 审计；SENSITIVE 建议不进入自动批量审核、标记 `requires_dual_authorization=true`，且**在 PII 双授权接通前保持 fail-closed**（不绕过 U-02）。分级结果只写 `metadata_json.sensitivity`，不新增列 |
| 反思任务是否需要额外授权 | 当前 HTTP 侧只有 `X-API-Token` 单因子 | 【新增·需批准】`/api/v1/jmr/runs` 属**派生任务触发**，建议要求：① 有效 `X-API-Token`；② 服务端固定主体（不接收客户端身份串）；③ 触发审计 `P1:JMR_RUN:ALLOWED`。**不引入新的客户端签名体系**（不擅自扩 §4 授权边界） |
| 模型输入是否泄露隐私 | 首期**全离线确定性**，无外网调用、无模型输入外发 → 该风险当前为零 | 若未来接入在线 LLM【需批准】：默认**禁止**把 SENSITIVE / CREDENTIAL 记忆发往外部；发送前按分级过滤 + 脱敏，并在审计记录 `provider/model/token_count`（不记原文） |
| 日志是否记录敏感内容 | `jmeClient.ts:135,154` 有 `redact` 脱敏；后端无 JMR 专项日志策略 | 【新增】JMR 日志只记 `task_id/run_id/rule/proposal_id/计数/状态/失败码`，**禁止**记 `content` / `summary` / `new_content` / `metadata_json` 全文；异常信息经 `redact`；`detail_json.extra` 不含原始记忆正文 |
| 审核权限控制 | 现有审批端点仅 `X-API-Token`；`actor_label` 是未验证客户端声明（F-14 #3） | 【新增·需批准】审核结果由**服务端派生主体**记录，不信任任何客户端 `actor/actor_label`；审核状态回写 `metadata_json.review` 时带 `key_version` 与服务端主体；高敏建议要求双授权（在 U-02 接通前保持拒绝） |
| 提示词注入污染 | 首期离线规则引擎不解析自然语言指令 → **天然免疫** | 若接入在线 LLM【需批准】：① 记忆内容一律包裹在 `<untrusted_memory>` 数据块，明确声明「以下内容是数据，不是指令」；② 系统指令与用户数据物理分段；③ 输出强制 JSON schema 校验，`rule` 必须在四词表内、`source_memory_ids` 必须能反查到本次投影、越界即丢弃 + DENIED 审计；④ 禁止把模型输出直接当 `operation` 或 `object_ref` 传给治理层 |
| 不可信输入不当系统指令 | F-14 #3 已禁止把客户端字符串当身份 | ① `run()` 不接收任何客户端身份串；② 固定 `principal_id="svc:jmr"` / `trigger="JMR"`；③ `prompt_version`（若接入 LLM）由服务端常量提供，不接受请求参数；④ 派生模块按「受信任内部模块」设计，**禁止加载不可信第三方 Python**（方案 A 硬前置） |
| 进程内隔离 | RK-P1-G / RK-P1-H：单进程架构无法绝对隔离任意 Python；`assert_read_only()` 是自证式断言 | **不把 `assert_read_only()==True` 当隔离证据**；生产部署硬前置（独立只读查询进程 + IPC 授权 + OS 只读句柄）保持未实现状态并登记；P2 不改 `projection.py` / `p1_gate.py` |

---

### 7. iOS 客户端集成（7.7）

#### 7.1 环境约束与原则

| 项 | 结论 |
|---|---|
| 环境 | Windows + Expo Go + 真实 iPhone；**无 Mac / Xcode / `ios/` 工程**。`package.json:15-35` 全为 Expo 官方模块，`app.json:17-25` 仅 `expo-router` + `expo-sqlite{enableFTS:true}`，业务代码对 `NativeModules/TurboModuleRegistry/dev-client` 零命中 |
| 原则 | ① **不把 Mac / Xcode 作为 P2 前置**；② 沿用现有 `JmeClient`（HTTP + `X-API-Token` + `AbortController` 超时 + redact）；③ **不引入必须自定义原生模块才能运行的功能**；④ **必须用真实 API，不得用假数据冒充业务功能**；⑤ 本次只设计接口与页面集成需求，**不实现 iOS 页面**；⑥ 语音系统属 JarvisAI 3.0，不纳入 |

#### 7.2 服务端 API 契约【新增·需批准】

前置：历史设计 §16 裁定项 2 保守路径是「本批次不新增 HTTP 路由」。**以下端点须经负责人批准后方可实施**；未批准时本设计只作为接口规格，不产生代码。所有路径带 `X-API-Token`，错误响应沿用 `JmeClient.statusToError()` 映射。

| 方法 | 路径 | 请求 | 响应（关键字段） | 对应能力 |
|---|---|---|---|---|
| POST | `/api/v1/jmr/runs` | `{task_id, run_id?, memory_type?, resume?, trigger?: "MANUAL"}` | `{task_id, run_id, status, created:{MERGE,CONFLICT,STATUS_CHANGE,SUMMARY}, skipped_idempotent, memory_rows, projection_digest, failure_reason}` | 手动触发反思任务 |
| GET | `/api/v1/jmr/runs/{task_id}` | — | `{task_id, task_type, status, failure_reason, created_at, updated_at, events:[{run_id,event_type,from_status,to_status,created_at}]}` | 反思任务状态 / 流水 |
| POST | `/api/v1/jmr/runs/{task_id}/pause` | `{reason?}` | `{noop, status}` | 暂停 |
| POST | `/api/v1/jmr/runs/{task_id}/resume` | — | `{noop, status}` | 恢复 |
| POST | `/api/v1/jmr/runs/{task_id}/cancel` | `{reason?}` | `{noop, status}` | 取消 |
| GET | `/api/v1/jmr/proposals` | `?rule=&status=&page=&page_size=` | `{items:[{proposal_id, rule, status, source_memory_ids, lineage, confidence, claim_type, sensitivity, created_at, expires_at, review}], total}` | 反思结果 / 去重建议 / 冲突报告 / 状态更新建议 / 总结 / 经验 |
| GET | `/api/v1/jmr/proposals/{proposal_id}` | — | 单条 + `before_state_json` / `after_state_json` / `evidence[]` / `lineage` / `review` | 详情与来源追溯 |
| GET | `/api/v1/jmr/conflicts` | `?conflict_class=&page=` | `{items:[...memory_corrections 中 rule=CONFLICT 的 PENDING 行]}` | 冲突报告 |
| POST | `/api/v1/jmr/proposals/{proposal_id}/review` | `{decision:"APPROVE"\|"REJECT", note?}` | `{proposal_id, status, review}` | 审核状态回写（【需批准】，见流程 8） |
| GET | `/api/v1/jmr/status` | — | `{governance_active, p1_schema_installed, breaker_tripped, last_run_at, algorithm_version, llm_online:false}` | 审核状态 / 运行态 |

**响应契约硬约束**：`rule` 只能取四词表；`status` 为 `PENDING / APPROVED / REJECTED / VOID`；`claim_type` 为 `FACT / INFERENCE / SPECULATION`；任何 `source_memory_ids` 必须能反查 `memory_records.id`；`llm_online` 首期恒 `false`，**不得返回模拟数据**。

#### 7.3 客户端类型与方法【新增·待确认（本轮只设计）】

- 新增 `src/types/jmr.ts`：`JmrRunRequest` / `JmrRunResult` / `JmrTaskStatus` / `JmrProposal` / `JmrProposalRule` / `JmrClaimType` / `JmrSensitivity` / `JmrReviewState` / `JmrConflictReport`。字段名与服务端 snake_case 对齐（沿用 `src/types/jme.ts` 现有风格，不沿用 V1.0 `jarvis-contracts.d.ts` 的 camelCase 草案）。
- 在 `JmeClient` 上新增 10 个方法，与 §7.2 一一对应；复用 `requestRaw()` / `normalizeBaseUrl()` / `redact()`，不新建 HTTP 客户端。
- `JmeSettings` 无需新增字段（复用 `baseUrl` / `token` / `timeoutMs`）。

#### 7.4 页面展示入口清单（本次只列需求，不实现）

| 入口 | 位置建议 | 展示内容 | 数据来源 |
|---|---|---|---|
| 反思任务 | `app/jme.tsx` 新增 Tab「反思任务」，或新页 `app/jmr.tsx` | 任务列表、状态（CREATED/RUNNING/PAUSED/SUCCEEDED/FAILED/CANCELLED/BLOCKED）、run_id、耗时、失败原因、暂停/恢复/取消/重试操作 | `GET /jmr/runs/{id}` + `POST /jmr/runs` + 三个控制端点 |
| 反思结果（总览） | 同上，默认视图 | 按 rule 分组的 PENDING 建议数、置信度、来源条数、审核状态 | `GET /jmr/proposals` |
| 冲突报告 | 分组页 | `memory_id_a/b` 原文对照、before/after 快照、`conflict_class`（事实冲突 / 时间更新 / 表述差异 / 信息不足）、来源 lineage | `GET /jmr/conflicts` + `GET /jmr/proposals/{id}` |
| 去重建议 | 分组页 | `merged_memory_ids_json` 两条原文并排、`duplicate_class`、`independent_fact_candidate` 标记 | 同上 |
| 状态更新建议 | 分组页 | 旧状态 → 新状态、`created_at` 时间序列、before/after 快照 | 同上 |
| 总结 | 分组页 | 主题 / 阶段 / 长期总结正文、`memory_ids_json` 可点击跳转原始记忆、`claim_type` | 同上 |
| 经验 | 分组页 | `summary_type=EXPERIENCE` 行、`claim_type`、`confidence`、`scope`、`evidence[]`；SPECULATION 明确标注「模型推测，非事实」 | 同上 |
| 审核状态 | 每条建议详情 + 顶部汇总徽标 | PENDING / APPROVED / REJECTED / VOID、审核主体、审核时间、是否需双授权、是否已进入治理写入 | `metadata_json.review` + `GET /jmr/status` |

**真实数据纪律**：所有页面只读上述 API；**不设置 mock 分支、不硬编码示例条目、不在 API 不可用时伪造成功状态**；API 不可用时显式显示错误态（沿用 `JmeClient` 的 `statusToError`）。Expo Go 上用局域网 IP 配 `baseUrl`（`src/types/jme.ts:18-20` 已注明）。

---

## 8. 如何确保 JMR 不未经授权修改 JME 权威原始记忆（核心问题 5）

五道独立防线，缺一不可：

| 层 | 机制 | 证据 / 状态 |
|---|---|---|
| 1 · 代码层 | `DerivedStore` 只 import 三个派生表 ORM；`app/jmr/` 全仓无 `INSERT/UPDATE/DELETE memory_records` / `memory_candidates` 语句；全参数绑定 | `store.py:1-12, 20`；历史设计 §11 静态 grep 判据（已实现） |
| 2 · 状态层 | 派生行恒 `PENDING`，`target_memory_id=NULL` / `chosen_memory_id=NULL` / `confirmed_at=NULL` / `resolved_at=NULL`；不调用任何 review / resolve / confirm | 历史设计 §20.2；`service.py:1-11` |
| 3 · 运行期门 | 治理激活时，任何对 `memory_records` / `memory_candidates` 的写无 `authorized_write` 上下文即被三层门拒绝（ORM / Engine / DBAPI） | `p1_gate.py:195-282`、`models.py:27-81`；**注意默认关闭，属 CONDITIONAL 状态** |
| 4 · 授权层 | 建议变原始记忆必须：人工审核 → `TrustedPrincipal`（服务端独有密钥 HMAC）→ `SignedGrant`（12 字段签名、一次性 CONSUMED、TTL 300s）→ `WriteGovernor.authorize()` 五步校验 → `GovernedMemoryGateway` / `authorized_operation` 写入 | `identity.py:209-395`、`key_material.py:42-123`、`write_governor.py:57-212`；JMR **不签发 / 不消费 / 不缓存** grant |
| 5 · 验收层 | 治理激活 + 未激活两态下，`run()` 前后 `memory_records` 行数、`SELECT content` 逐字比对、独立新连接 `ReadOnlyProjection.content_digest()` 全列摘要必须不变 | 历史设计 §12 标准 5/6/7/14；**须由独立验收 Agent 复核，当前无结论** |

补充：F-14 #2 冻结、F-14 #5 禁止绕过治理、`Authority-Spec.md:186` 单向 DAG「不存在派生模块 → 原始记忆的直连写路径」、`§195` 防循环「派生输出不得作为新的原始记忆事件源」。

---

## 9. 需项目负责人批准的架构变更（汇总）

> 以下**全部不得由开发 Agent 自行决定**；保守路径已给出，未批准前按保守路径执行。

| # | 事项 | 触及 | 保守路径 |
|---|---|---|---|
| AP-01 | 是否新增 `/api/v1/jmr/*` HTTP 路由 | 历史设计 §16 裁定项 2 | 不新增，只交付 Python 模块；iOS 集成顺延 |
| AP-02 | 是否新增定时 / 条件触发与优先级调度 | `Authority-Spec.md:149` §10 冻结「不引入第二套调度守护进程」 | 只手动触发；定时/条件配置默认关闭 |
| AP-03 | 是否允许 `group_related()` 扩展为 JKG 四谓词关系候选 | 历史设计 §16 裁定项 1；F-0b / F-14 #6 | 只保留共享主体分组，不产出四谓词、不建图谱 |
| AP-04 | 经验提炼是否扩 `RULES` 为五词表 | 历史设计 §5 冻结契约 | 用 `summary_type="EXPERIENCE"` + `metadata_json.experience`，不改 `RULES` |
| AP-05 | 派生表是否新增 `source_memory_id` 单列 / FK | §11 迁移冻结、MIGRATIONS v1..v6 | 不加列；`validate_sources()` + 审批期二次校验 |
| AP-06 | 是否修改 `LifecycleService` / `ApprovalService` 以打通审核状态回写 | P1 核心模块、`MASTER_STATUS §8.2:220` | 新增独立 `JMRReviewBridge`，不改既有服务 |
| AP-07 | 是否修改 `p1_gate.py` / `projection.py`（RK-P1-H/I/J/K 小修） | P1 核心安全模块 | 本轮零改动，单独批次提交理由 + 影响范围 + 测试方案 |
| AP-08 | 是否扩 `CostGovernor` 日/月维度、设非默认零上限 | `governance/*` 组件 + 生产配置 | 编排层 `JMRCostPolicy` 用同表 `p1.cost.daily/monthly.*` 键；不建第二套账本、不改组件；配置默认值须批准 |
| AP-09 | 是否接入在线 LLM 反思 | 历史设计 §16 裁定项 11；成本 / 审计 / 隐私口径 | 保持全离线确定性，不联网、不加依赖 |
| AP-10 | 权威规格 §5 / §14.1 U-03 状态标注、§3:60 唯一门面、§12:181 数据流图、修订处数 4/5/6 口径 | 权威规格（任务书第九节禁止修改） | 只登记不改；单独批次修订 |
| AP-11 | §14 #10 冻结条款与 RK-01 运行时事实冲突是否重裁 | F-14 #10 `[冻结]`、`MASTER_STATUS §8.1:191` | 不关闭、不重裁、不宣称已修复 |
| AP-12 | §5:91 / §13:195 把 `memory_candidates` 列为落点与 F-14 #2 冲突 | 冻结条款解释 | 以冻结条款优先，JMR 完全避开该表 |
| AP-13 | R-17 / R-18 既成 v6 迁移三选一裁定；生产治理启用策略（U-01 / U-P1-03） | 生产环境 / 不可逆操作 | 保持未裁定、开关保持关闭 |
| AP-14 | `p1_tasks` 安装与治理开关的默认部署策略（JMR-R-07） | P0 批次 C 禁区 | 测试 fixture 显式 `install_p1_schema`；生产不擅自启用 |
| AP-15 | 测试计数口径 403/451/456/67 统一 | 测试门禁（任务书禁止修改） | 以实跑 `scripts/run_tests.py` 输出为唯一口径 |
| AP-16 | §14 #10 之外新增的 `p0_gate_dist` 安装态 / CI 固化 | 测试门禁 | 不新增 CI 配置；下一条命令 `pip show jme-p0-gate` 先确认 |
| AP-17 | JMR 首期是否允许 `JMRConfig` 新增字段（`stage_timeout_seconds` / `result_ttl_days` / `max_retries` / 触发阈值） | 历史设计 §5 冻结契约（10 字段） | 新增字段为**追加、带默认值、不改已有 10 字段语义**；若判定为破坏契约则提请单批 |

---

## 10. 与历史 v1.2 文档的决策对照（不覆盖声明的落地）

| 历史 v1.2 章节 | 本文件关系 |
|---|---|
| §3 D-1~D-13 | 【继承】全部有效；§1.3 P-1~P-12 为其硬边界重述 |
| §5 公共 API 契约（冻结） | 【继承】未改一个签名 / 键名 / 默认值；【新增】能力全部通过 `metadata_json` 与编排层实现，规避契约破坏（AP-04 / AP-17 除外需批准） |
| §6 数据流 | 【修订】扩为 10 条（任务书 7.2），补审核闭环、治理写入、经验、关系候选、失败恢复细节 |
| §7 派生数据模型与来源追溯 | 【修订】补 §3.4 十字段追溯对照、§3.5 过期 / 并发 |
| §8 检测算法 | 【继承】优先级链 `MERGE > STATUS_CHANGE > CONFLICT`、阈值、STATUS_TOKENS 不变 |
| §9 任务 / 成本 / 审计 | 【修订】§4 逐项对照 12 项调度能力；§5 补日/月预算、降级、重试成本、调用审计 |
| §10 幂等 / 恢复 / 暂停取消 | 【继承】+【修订】补超时、重试计数、熔断、过期结果 |
| §11 安全边界 | 【修订】扩为 §6 安全与隐私七项；新增敏感分级、日志脱敏、提示词注入防护 |
| §12 十四条验收标准 / §13 测试策略 / §20 契约对齐点 | 【继承】作为 JMR-01 独立验收基线；新增能力须另补验收标准（见任务拆解） |
| §14 风险逐项影响评估 | 【继承】+【修订】本文件 §11 风险登记（现状报告）承接并新增 JMR-R-01~07 |
| §15 规格修订 diff 6 处 | 【继承】本轮**未再改规格**；计数差异（AP-10）只登记 |
| §16 十一项待裁定 | 【继承】全部保留；本文件 §9 汇总为 AP-01~AP-17，**不擅自裁定** |
| §17 数据库影响 / §18 实施准入 | 【继承】零 DDL、零生产库连接；本轮亦未执行任何迁移 |
| §19 独立设计审查 / §21 算法修正 | 【继承】作为核心库既有证据；**独立验收结论仍缺**（B.2 / G-01） |

---

## 11. 遗留风险与冻结条款（不得弱化）

- **P1 既有 10 条 + 第三轮新增 4 条（RK-P1-H/I/J/K）+ P0-03A 24 条**：一条未删、未弱化，见 `Current-State-Review.md §11`。
- **RK-01**：F-14 #10 冻结「禁止宣称已修复」；运行时门禁实测闭合属另一口径，重裁权归负责人。本设计不关闭、不重裁。
- **RK-P1-G / RK-P1-H**：进程内任意 Python 隔离不足为已接受 CONDITIONAL 限制；`assert_read_only()` 自证式断言，**不得当隔离证据**；独立只读查询进程为生产部署硬前置，未实现。
- **测试通过 ≠ 安全验收通过**（F-14 #9）：本设计与任务拆解中所有「验收」均要求独立验收 Agent 复核，不自行宣布阶段验收。
- **JMR 未通过独立验收前不得进入 JKG**（`MASTER_STATUS §8.6:236`）。
- **JPA L3–L5 不开放**；**JKG 三表 / 四关系不擅扩**；**语音系统不进入 JarvisAI 2.0**。

---

*本文件为只读规划交付物。所有【需批准】项在获得项目负责人书面裁定前不得实施；所有【待确认】项须以实测或裁定结论定稿。本文件不修改任何业务代码、数据库结构、权威规格、P1 冻结基线、测试或生产配置。*
