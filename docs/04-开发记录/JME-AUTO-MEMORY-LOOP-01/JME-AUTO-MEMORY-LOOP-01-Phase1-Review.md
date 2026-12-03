# JME-AUTO-MEMORY-LOOP-01 · 第一阶段全面架构审查

- 日期：2026-11-21
- 范围：审查，不改代码
- 基线：`044e4f3`（origin/main），后端 2195 passed / 0 failed / 0 skipped
- 运行环境：macOS，`jme/data/jme.db`（183 条记忆 / 468 条审计，schema v6，JKG 已装表并开图）
- 声明：本审查在 macOS 本地库上完成。Windows 生产库（`D:\JarvisAI`）**未连接、未验证**，生产状态一律引自 `deliverables/reports/` 并标注。

---

## 0. 结论摘要

任务书列出的 7 个问题，**全部属实**，且比任务书描述得更严重的有 2 项：

| # | 任务书描述 | 独立核实结果 |
|---|---|---|
| 1 | 增量同步依赖 `POST /sync/tick` | ✅ 属实，且**没有任何自动触发点** |
| 2 | 缺少常驻 Worker | ✅ 属实，全仓无线程/定时器驱动 JKG |
| 3 | 无 Lease/Heartbeat/超时恢复 | ✅ 属实，`p1_tasks` 是状态机**不是**租约系统 |
| 4 | 抽取覆盖率低 | ✅ 属实，**171 条命中 6 条（3.5%）**，规则仅 8 条 |
| 5 | `governance_active=false` | ✅ 属实，根因是 `JME_P1_GOVERNANCE_ENABLED` 未设 |
| 6 | MCE 未系统级验收 | ✅ 属实，服务存在但**完全不读 JKG** |
| 7 | 未形成自动闭环 | ✅ 属实 |

**最关键的三个新发现**（任务书未提及）：

- **N-1**：`governance_active=false` 与 `p1.governance_enabled=1` 是**两个不同开关**，报告与代码里同名混用，容易误判
- **N-2**：JKG 的抽取准入用的是 `evaluate()` + `personal_sensitivity`，**不经过** `p1_gate`，即治理未开启时 JKG 仍在做隐私判断——这是**正确的**降级，但文档从未说明
- **N-3**：MCE（`MemoryContextService`）**零 JKG 引用**，任务书要求的「结合 JKG 关联信息重建上下文」需要新代码

---

## 1. 当前能力清单

### 1.1 JME（唯一权威记忆源）

| 能力 | 实现位置 | 状态 |
|---|---|---|
| 记忆 CRUD | `app/services/memory_service.py` | ✅ 完整 |
| 候选审批链 | `app/services/candidate_service.py` | ✅ 完整 |
| 生命周期（新增/修改/遗忘/归档/恢复） | `app/services/lifecycle_service.py` | ✅ 完整 |
| 审计日志 | `memory_audit_logs`（`app/repositories/memory_repository.py:180`） | ✅ 每次状态变更都写 |
| 混合检索（FTS + 向量） | `app/services/hybrid_search_service.py` | ✅ 完整 |
| 只读投影 | `app/governance/projection.py` | ✅ `mode=ro` + 不透明 token |
| Schema | v6，`app/database/migrations.py` | ✅ 冻结 |
| 直接写入 | `POST /memories` | ⚠️ 默认关闭（`JME_DIRECT_WRITE_ENABLED`） |

### 1.2 JKG（派生知识图谱）

| 能力 | 实现位置 | 状态 |
|---|---|---|
| Schema（3 表 + 12 索引） | `app/jkg/schema.py` | ✅ 已装（本地 + 生产） |
| 单记忆摄取 | `app/jkg/ingestor.py:245` `ingest_memory()` | ✅ 完整 |
| 规则抽取 | `app/jkg/extraction.py:144` `_RULES` | ⚠️ **仅 8 条**（4 关系 × 中英） |
| 增量同步 | `app/jkg/lifecycle.py:419` `tick()` | ✅ 完整，**但需外部调用** |
| 全量对账 | `app/jkg/lifecycle.py:926` `reconcile()` | ✅ 完整，**但需外部调用** |
| 历史建图任务 | `app/jkg/initializer.py` | ✅ 完整（分页 + 断点续跑） |
| 查询 API | `app/jkg/query.py` + `api/routes/jkg.py` | ✅ 23 条路由 |
| 自动触发 | — | ❌ **不存在** |

### 1.3 JMR（治理）

| 能力 | 实现位置 | 状态 |
|---|---|---|
| 隐私检测（凭据/PII/敏感类别） | `app/core/sensitive.py`、`app/jmr/sensitive.py` | ✅ 完整 |
| 16 类凭据 + 7 类个人敏感 | `app/jmr/sensitive.py` | ✅ 完整 |
| 提案审批流 | `app/jmr/service.py` | ✅ 完整 |
| 成本治理 | `app/jmr/cost_governance.py` | ✅ 完整（69 测试） |
| P1 写入门禁 | `app/p1_gate.py` | ✅ 完整（含连接级 gate） |
| `governance_active` | `app/p1_gate.py:113` `is_active()` | ⚠️ **默认 false**，需 `JME_P1_GOVERNANCE_ENABLED=1` |

### 1.4 MCE（跨会话连续性）

| 能力 | 实现位置 | 状态 |
|---|---|---|
| 记忆检索 | `app/services/memory_context_service.py:381` `retrieve()` | ✅ 完整 |
| 相关性评分 | 同上 `lexical_match()` + `recency_factor()` | ✅ 完整（词法，非语义） |
| 去重 | `_dedupe_key()` | ✅ 完整 |
| 敏感过滤 | `exclusion_reasons()` | ✅ 完整 |
| Token 预算 | `max_content_chars`（默认 600/条） | ⚠️ 按条数限制，**非总 token 预算** |
| JKG 集成 | — | ❌ **零引用** |
| 上下文重建 | — | ❌ 不存在 |
| 冲突检测（新旧事实） | — | ❌ 不存在 |

---

## 2. 可复用模块

| 需求（任务书） | 已有可复用设施 | 位置 |
|---|---|---|
| 后台任务状态机 | `TaskRegistry`（CREATED/RUNNING/PAUSED/SUCCEEDED/FAILED/CANCELLED） | `app/governance/task_registry.py` |
| 任务事件账本 | `p1_task_events`（append-only） | 同上 `_append_event()` |
| 分页 + 断点续跑 | `JKGInitializer`（`batch_size` + `resume`） | `app/jkg/initializer.py` |
| 游标持久化 | `system_settings['jkg.sync.cursor']` | `app/jkg/lifecycle.py` |
| 失败隔离 | `_error_record()` + per-memory try | `app/jkg/lifecycle.py:660` |
| dry-run | `tick(dry_run=True)` | `app/jkg/lifecycle.py:419` |
| 只读跨库读取 | `ReadOnlyProjection` | `app/governance/projection.py` |
| 隐私准入 | `evaluate()` + `combine()` | `app/jmr/sensitive.py` |
| 成本/预算 | `CostGovernance` | `app/jmr/cost_governance.py` |
| 拉取式调度范式 | `SchedulerEngine.tick()`（**无线程**，JMR-05） | `app/jmr/scheduler_engine.py:1160` |

**关键结论**：`TaskRegistry` 和 `SchedulerEngine` 已经提供了任务状态机和拉取式 tick 的范式，**不需要引入 Celery/APScheduler/新表**。

---

## 3. 当前问题（按任务书 7 个方向）

### 3.1 A · JKG 增量同步自动化

**问题 A-1（P0）：没有自动触发点**

`app/jkg/lifecycle.py` 模块 docstring 自己写着：

> There is no daemon here. ... the only production callers are the two admin HTTP routes. If nobody ticks, nothing happens

核实：`grep` 全仓，`JkgLifecycleSync.tick()` 的调用方只有 `api/routes/jkg.py` 的 `POST /sync/tick`。**没有** 在以下任何位置触发：
- JME 写记忆后（明确禁止，架构边界）
- 应用启动时
- 定时器
- JMR scheduler

**后果**：新记忆写入后，直到有人手动 tick，图谱永远不更新。任务书 4.A.8/4.A.9「不依赖用户手动执行 API」目前**完全不满足**。

**问题 A-2（P1）：游标初始为空，首 tick 读不到历史**

本地验证：`jkg.sync.cursor` 的 `id` 为 `""` 时，tick 报 `entries_read=0`。只有新审计行产生后才开始工作。这是设计（避免重复处理历史），但意味着**上线后已存在的记忆永远不会被 tick 处理**，必须靠 `init/tasks` 全量建图兜底。文档未写明这个双机制关系。

**问题 A-3（P2）：`UPDATE` 动作被无条件当作内容变更**

`lifecycle.py:105`：
```python
CONTENT_CHANGING_ACTIONS = frozenset({"UPDATE", "AUTO_UPDATE"})
```

归档（只改 `status`）也走 `UPDATE` 审计动作，于是被当作内容变更，触发 `_mark_stale()`，把有效来源标记为 `CONTENT_UPDATED_STALE`，然后 `sync_memory` 又因 `ARCHIVED ∈ VALID_SOURCE_STATUSES` 把它复活。

**实测证据**（本地库）：
- 归档一条记忆（content 未变）
- tick 报 `marked_stale=1, edges_invalidated=1`
- 但库中 `jkg_edge_sources.invalidated_at` 全为 `NULL`，7 条边全 `ACTIVE`

即：**计数虚高、白做两轮写入、无实际损坏**。但若中途失败，来源会留在失效状态，知识凭空消失。

### 3.2 B · 后台 Worker 与任务可靠性

**问题 B-1（P0）：不存在 Worker**

全仓核实：
- `app/jmr/scheduler_engine.py:37` `import threading` —— 仅用于 `RLock`，不是后台线程
- 无 `APScheduler`、`Celery`、`asyncio.create_task`
- `main.py` 的 `lifespan` 只有 `yield` + `close`，不启动任何循环

**问题 B-2（P1）：`TaskRegistry` 没有 Lease/Heartbeat**

`task_registry.py` 全部 366 行，没有任何以下字段：
- `lease_expires_at`
- `heartbeat_at`
- `attempt_count`
- `worker_id`

状态机只有 `CREATED → RUNNING → …`，**无法区分**「正在运行」和「进程崩了但状态还是 RUNNING」。

**问题 B-3（P1）：没有超时恢复**

`RUNNING` 是终态之一（只能转 PAUSED/SUCCEEDED/FAILED/CANCELLED），但没有机制检测「RUNNING 超过 N 分钟」。若进程崩溃，任务**永久停在 RUNNING**，任务书 6.B「任务不会永久停留在 RUNNING」不满足。

**问题 B-4（P2）：单实例假设未文档化**

无锁、无 `worker_id`、无 `SELECT FOR UPDATE`。SQLite 下多实例并发 tick 会重复处理。目前是单进程部署，但**未在任何文档中声明此限制**。

### 3.3 C · JKG 抽取质量

**问题 C-1（P0）：覆盖率 3.5%**

本地实测（与生产一致）：

| 指标 | 值 |
|---|---|
| 扫描 | 171 |
| processed | 6 |
| skipped | 165 |
| governance_rejected | 11 |
| failed | 0 |
| 覆盖率 | **3.5%** |

**问题 C-2（P1）：规则仅 8 条**

`extraction.py:144`：
```python
_RULES = (
    _Rule("zh.works_on", "负责", "WORKS_ON", "PERSON", "PROJECT", 0.60, False),
    _Rule("zh.attends", "参加", "ATTENDS", "PERSON", "EVENT", 0.60, False),
    _Rule("zh.belongs_to", "属于", "BELONGS_TO", "EVENT", "PROJECT", 0.55, False),
    _Rule("zh.knows", "认识", "KNOWS", "PERSON", "PERSON", 0.60, False),
    # + 4 条英文同义
)
```

只有 4 个中文关键词。任何不含「负责/参加/属于/认识」的句子都不会产生知识。

**问题 C-3（P1）：实体名称句子化**

本地实测的 12 个节点里，至少有 5 个是句子而非实体名：

```
[PROJECT] 省区客服质管、仲裁、理赔、虚假问题件治理、升级工单等工作
[PERSON]  用户职业经历:2021-07 至 2022-07 任金华分拨客服工单岗
[PROJECT]  人、梅凯龙品效、庄俊客户服务、庄子建工单与未清仓分单、王漾漾与姜雪婷云呼主岗、郎月仙靳基善叶芳李莉省区工单、陈文杰时效
[EVENT]   语音系统整体规划统一放入 JarvisAI 3.0,不
[PERSON]  用户在 2025 年 6 月底左右开始一段新关系,双方在合肥总部相关工作或线上
```

`MAX_NAME_LENGTH = 64` 允许了这些长句通过。任务书 5.C「不得将未经验证的抽取规则描述为高质量」——现状**确实不是高质量**。

**问题 C-4（P2）：无质量指标**

任务书 6.C 要求的 9 个指标（Entity Precision/Recall、Relation Precision/Recall、Duplicate Rate、Invalid Relation Rate、Confidence Distribution…）**一个都没有计算**。没有评估集、没有 ground truth。

**问题 C-5（P2）：重复实体检测仅有精确匹配**

`_existing_node_id()` 走 `normalized_key` 或 `match_key` 精确匹配。同义/别名（如「梅凯龙」vs「凯龙」）无法合并。

### 3.4 D · JMR 自动治理

**问题 D-1（P0）：`governance_active=false` 的真实根因**

两个**不同**的开关，名字极易混淆：

| 开关 | 位置 | 当前值 | 作用 |
|---|---|---|---|
| `p1.governance_enabled` | `system_settings`（`governance/schema.py:143`） | `1` | 标记 P1 表已装 |
| `JME_P1_GOVERNANCE_ENABLED` | **环境变量**（`config.py:236`） | **未设** | 真正激活写入门禁 |
| `governance_active` | 运行时 `is_active()` | `false` | 门禁是否真正生效 |

`is_active()` 读的是 `p1_gate._ACTIVE`，只有 `build_governance(enforce=True)` 才会 `activate()`。而 `container.governance` 只在 `settings.p1_governance_enabled` 为真时才调用它。

**所以**：数据库里 `p1.governance_enabled=1` 只是「表已装」的标记，**不代表门禁生效**。生产 `governance_active=false` 是因为启动时没设环境变量。

**这是一个真实的运维陷阱**：报告写「治理已开启」、数据库标记为 1，但实际门禁没生效。

**问题 D-2（P1）：治理开启会阻断写入**

`container.governance` 注释明确：

> Enabling it calls build_governance(enforce=True), which installs the P1 tables and switches on the connection-level write gate

门禁生效后，`memory_records` 的**任何**写入都需要 `WriteContext` 授权。现有代码路径若未全部适配，会抛 `UnauthorizedWriteError`。

**风险**：直接在生产设 `JME_P1_GOVERNANCE_ENABLED=1` 会导致记忆写入全线失败。任务书 6.D「不得直接在生产环境开启」**必须遵守**。

**问题 D-3（P2）：JKG 的准入不依赖治理开关**

`ingestor.py:143` `_governance_reason()` 用的是 `evaluate()` + `personal_sensitivity`，**与 `p1_gate` 无关**。

这是**正确的降级**（治理未开时 JKG 仍做隐私保护），但：
- 代码里方法名叫 `_governance_reason`，容易误认为走了 JMR 治理
- 文档从未说明这两层的关系

### 3.5 E · MCE 跨会话连续性

**问题 E-1（P0）：MCE 完全不读 JKG**

`grep -n "jkg" app/services/memory_context_service.py` → **0 匹配**。

任务书 4「结合 JKG 关联信息重建必要上下文」**完全未实现**。

**问题 E-2（P1）：相关性是词法匹配，非语义**

`lexical_match()` 基于 token 覆盖率（`min_match_ratio=0.4`），配合 FTS + 向量做候选召回，但最终排序用 `coverage`。

**后果**：问「我们之前为什么决定 JME 是唯一权威记忆源？」时，如果记忆里写的是「权威记忆只能有一份」，词法匹配会失败。

**问题 E-3（P1）：无冲突检测**

没有区分历史决策与最新决策的机制。若两条记忆说「用 SQLite」和「改用 Postgres」，两者都可能被注入，无任何标记。

**问题 E-4（P2）：Token Budget 是按条数的**

`max_content_chars=600` 限制单条长度，`limit` 限制条数（上限 20），但**没有总 token 预算**。20 × 600 = 12,000 字符可能超出模型窗口。

**问题 E-5（P2）：无项目上下文/任务进度重建**

任务书场景 1/3 要求的「恢复项目背景」「恢复任务进度」需要结构化数据（如 `docs/` 的交接文档、`p1_tasks`），当前 MCE 完全不碰这些。

---

## 4. 架构风险

| # | 风险 | 等级 | 说明 |
|---|---|---|---|
| R-1 | 在 JME 写入路径调用 JKG | P0 | 违反「JME 不得 import JKG」。任何「事件驱动」方案必须先证明不破坏此边界 |
| R-2 | 为 Worker 新增数据库表 | P0 | 任务书明令禁止。必须复用 `p1_tasks`/`system_settings` |
| R-3 | 在生产开启 `JME_P1_GOVERNANCE_ENABLED` | P0 | 会阻断所有记忆写入（D-2） |
| R-4 | SQLite 并发写 | P0 | 多 Worker 同时 tick 会 `database is locked` 或重复处理 |
| R-5 | 抽取规则放宽导致错误关系 | P1 | 任务书 6.C「宁可不抽取，也不能生成错误关系」 |
| R-6 | 归档/遗忘语义混淆 | P1 | A-3 已证明存在 |
| R-7 | MCE 注入已删除记忆 | P0 | 若缓存未失效，遗忘的记忆仍会被召回 |
| R-8 | 单实例假设未声明 | P2 | B-4 |

---

## 5. 需要修改的文件

### 5.1 新增

| 文件 | 用途 |
|---|---|
| `app/jkg/worker.py` | 拉取式 worker：`run_once()` / `status()`，无守护线程 |
| `app/jkg/lease.py` | 基于 `p1_tasks.metadata_json` 的租约（**不加表**） |
| `app/services/context_assembly.py` | MCE 上下文重建（JME + JKG 融合） |
| `app/services/quality_metrics.py` | 抽取质量评估（离线，不参与生产） |

### 5.2 修改

| 文件 | 修改内容 |
|---|---|
| `app/jkg/lifecycle.py` | 修 A-3（`UPDATE` 区分 status-only vs content）；增加 `run_once` 入口 |
| `app/jkg/extraction.py` | 扩展规则（保守，先做评估再放开） |
| `app/governance/task_registry.py` | 增加 `lease` / `heartbeat` 概念（复用 `metadata_json`） |
| `app/services/memory_context_service.py` | 接入 JKG 关联；增加总 token 预算；冲突标记 |
| `app/config.py` | 新增 `jkg_worker_enabled` 等开关（默认关） |
| `app/container.py` | 组装 worker |
| `app/api/routes/jkg.py` | 新增 `GET /worker/status` |

### 5.3 明确不改

- `app/database/migrations.py`（Schema v6 冻结）
- `app/jkg/schema.py`（3 表已装）
- `app/core/sensitive.py`、`app/jmr/sensitive.py`（隐私核心）
- `app/services/lifecycle_service.py`（JME 生命周期）
- 任何 JME → JKG 的 import

---

## 6. 数据库迁移需求

**结论：零迁移。**

| 需求 | 存储位置 | 是否新增表/列 |
|---|---|---|
| Worker 状态 | `system_settings['jkg.worker.*']` | 否 |
| 租约 | `p1_tasks.metadata_json` | 否 |
| Heartbeat | 同上 | 否 |
| 质量指标 | 不持久化（离线评估） | 否 |
| 上下文缓存 | 不持久化（进程内 LRU） | 否 |

任务书 5「避免不必要的 Schema 变更」**完全可以满足**。

---

## 7. 任务实施计划

### P0 · 自动增量同步 + Worker 基础设施

| 子任务 | 交付 | 依赖 |
|---|---|---|
| P0-1 | `JkgWorker.run_once()`：拉取式，单次 tick + 可选 reconcile | 无 |
| P0-2 | 租约：`p1_tasks.metadata_json` 存 `lease_owner/lease_expires_at/heartbeat_at` | P0-1 |
| P0-3 | 超时恢复：启动时扫描 `RUNNING` 且租约过期的任务 → `FAILED` | P0-2 |
| P0-4 | `GET /jkg/worker/status` + `POST /jkg/worker/run` | P0-1 |
| P0-5 | 修 A-3：`UPDATE` 时比较 `content` 是否真变 | 无 |
| P0-6 | 并发保护：`system_settings` 里的 tick 互斥标记（带过期） | P0-2 |

### P1 · 抽取质量

| 子任务 | 交付 | 依赖 |
|---|---|---|
| P1-1 | 质量评估集（人工标注 30-50 条真实记忆，脱敏） | 无 |
| P1-2 | 计算 5 个核心指标（Precision / Recall / Duplicate Rate / Invalid Rate / Coverage） | P1-1 |
| P1-3 | 保守扩展规则（先评估后合入，每次只加 1-2 条） | P1-2 |
| P1-4 | 实体名后处理（截断长句、拒绝纯句子） | P1-2 |

### P2 · JMR 治理集成

| 子任务 | 交付 | 依赖 |
|---|---|---|
| P2-1 | 文档化两个开关的区别（已在本报告 D-1） | 无 |
| P2-2 | 治理开启的兼容性测试（全量回归 + 门禁开启） | 无 |
| P2-3 | 生产启用条件清单 + 回滚方案 | P2-2 |
| P2-4 | 修复审计动作语义（`ARCHIVED` 应有独立 action） | P0-5 |

### P3 · MCE 连续性

| 子任务 | 交付 | 依赖 |
|---|---|---|
| P3-1 | 总 token 预算（替代按条数） | 无 |
| P3-2 | JKG 关联注入（实体 → 邻居节点） | P0 |
| P3-3 | 冲突检测（同实体不同属性） | P3-2 |
| P3-4 | 遗忘失效（删除记忆 → 立即不可召回） | 无 |

### P4 · 系统级测试

| 子任务 | 交付 | 依赖 |
|---|---|---|
| P4-1 | 端到端：对话 → 记忆 → 治理 → JME → JKG → MCE | P0-P3 |
| P4-2 | Worker 崩溃恢复测试 | P0-3 |
| P4-3 | 并发 tick 测试 | P0-6 |

---

## 8. 任务依赖关系

```
P0-5 (修 UPDATE 语义) ──┐
                        ├──> P0-1 (worker) ──> P0-2 (lease) ──> P0-3 (recovery)
                        │                                      └──> P0-6 (并发)
                        └──> P2-4 (审计动作)
P1-1 (评估集) ──> P1-2 (指标) ──> P1-3 (扩规则) ──> P1-4 (名称后处理)
P0-1 ──> P3-2 (JKG 注入) ──> P3-3 (冲突检测)
P0-P3 ──> P4 (系统测试)
```

**关键路径**：P0-5 → P0-1 → P0-2 → P0-3 → P4-2

---

## 9. 测试计划

| 层级 | 覆盖 | 数量目标 |
|---|---|---|
| 单元 | Worker `run_once`（空/正常/异常）、Lease 获取/过期/抢占、`UPDATE` 语义、规则抽取每条 | ~60 |
| 集成 | JME 写 → tick → 图更新；归档 ≠ 失效；遗忘 → 失效；多来源；重启恢复 | ~25 |
| 系统 | 完整闭环（对话→记忆→治理→JME→JKG→MCE）；Worker 崩溃；并发 tick | ~10 |
| 质量 | 评估集上的 Precision/Recall 基线 | 1 组 |

**门禁注意**：任何 pytest 调用必须包含 27 条安全 + 40 条整改用例，否则 `p0_gate` 拒绝运行（`collect_only=False` 要求）。

---

## 10. 安全风险

| # | 风险 | 缓解 |
|---|---|---|
| S-1 | Worker 无限循环 | `run_once()` 只跑一轮，由外部触发；无 `while True` |
| S-2 | 重试放大 | 租约 + `attempt_count` 上限（默认 3） |
| S-3 | 治理绕过 | JKG 准入口继续走 `evaluate()`；不因性能降低标准 |
| S-4 | 生产误开启治理 | 代码默认关；文档写明必须先跑兼容性测试 |
| S-5 | 日志泄漏 | 复用 `_log_payload()`（INT-04 已修 `run_id`/`memory_id` 豁免） |
| S-6 | 抽取放宽致错误关系 | 每次只加规则 + 评估集把关；Precision 下降则不合并 |
| S-7 | 遗忘后仍被召回 | P3-4 专项测试：删除记忆 → MCE 立即不可召回 |
| S-8 | 生产数据库 | **本阶段完全不碰**；所有测试在临时库 |

---

## 11. 与任务书验收标准的差距

任务书 §6 列出的验收项，当前状态：

**JKG（11 项）**
- ✅ 后台任务可靠运行（`p1_tasks` 可作基础）
- ✅ 同步具备幂等性
- ✅ 删除记忆能够清理派生数据
- ✅ 失败具备重试（`initializer` 有 `retry`）
- ❌ 新记忆自动触发增量同步
- ❌ 不依赖手动 tick
- ❌ Worker 异常后恢复
- ❌ 任务不会永久停留在 RUNNING
- ❌ 任务具备 Lease
- ❌ 质量指标可评估
- ⚠️ 不降低准确率（当前准确率未知）

**JMR（7 项）**
- ✅ 敏感记忆受到必要保护
- ✅ 治理失败具备降级（`evaluate()` 独立于 `p1_gate`）
- ✅ 未经授权不修改生产治理状态
- ❌ 自动治理流程已集成
- ❌ 非敏感记忆按策略自动处理
- ❌ 治理状态可监控（`governance_active` 有，但两个开关混淆）
- ❌ 生产启用条件明确

**MCE（8 项）**
- ✅ 相关性排序有效（词法层面）
- ✅ 删除记忆后不再召回（`status != ACTIVE` 过滤）
- ❌ 新会话自动检索（API 有，无自动调用）
- ❌ 恢复项目上下文
- ❌ 检索历史决策
- ❌ 区分新旧事实
- ❌ Token Budget 有效（是按条数）
- ❌ 不产生无关记忆注入（`min_match_ratio` 有，但无总预算）

---

## 12. 建议的执行顺序

**不建议**按任务书的 P0→P4 顺序直接开工，理由：

1. **P0 的 Worker 依赖 A-3 的修复**（否则每次归档都白做两轮写入）
2. **P1 的质量评估需要先有评估集**，否则「扩展规则」无从判断好坏
3. **P2 治理不能先做**——它依赖 P0 的 Worker 才能自动执行
4. **P3 MCE 依赖 P0 的自动同步**——没有图数据，注入什么？

**建议顺序**：

```
第一轮（本次）：P0-5 修 UPDATE 语义  →  P0-1 Worker  →  P0-2 Lease  →  P0-3 恢复  →  P0-6 并发
第二轮：P1-1 评估集  →  P1-2 指标  →  根据指标决定是否扩规则
第三轮：P3-1 token 预算  →  P3-2 JKG 注入  →  P3-4 遗忘失效
第四轮：P2 治理（仅文档 + 测试，不动生产）
第五轮：P4 系统级测试
```

---

## 13. 本阶段未做的事

- 未修改任何业务代码
- 未修改数据库
- 未修改生产配置
- 未提交 Git
- 未做 DDL
- 未连接 Windows 生产库

---

## 14. 下一步

请确认是否按 §12 建议顺序执行。若同意，我先做第一轮（P0-5 → P0-1 → P0-2 → P0-3 → P0-6），每完成一个子任务跑一次相关测试，全部完成后跑全量。
