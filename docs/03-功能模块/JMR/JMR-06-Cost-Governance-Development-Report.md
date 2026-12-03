# JMR-06 成本治理模块开发报告

**任务编号：** JMR-06-COST-GOVERNANCE-COMPLETE-01
**模块：** JMR-06 Cost Governance
**开发 Agent：** DeepSeek V4.1 Flash Default
**开发日期：** 2026-11-19
**状态：** 开发、测试、提交完成；等待 JMR-00～JMR-08 统一独立审计

---

## 1. 任务摘要

本次任务在真实代码上完成 JMR-06 现状审计，并补齐了成本治理的**持久化、原子预占、结算、释放、过期恢复、审计、统计、降级、拒绝和模块集成**。

交付结果：

| 项目 | 结果 |
|---|---|
| 新增生产模块 | `jme/app/jmr/cost_governance.py`（2316 行） |
| 新增测试 | `jme/tests/test_jmr_cost_governance.py`（69 个用例） |
| 修改生产模块 | `jme/app/governance/cost_governor.py`（只增加 43 行只读预占快照） |
| 全量后端回归 | **1458 passed / 0 failed / 0 skipped** |
| JMR 回归 | **617 passed / 0 failed / 0 skipped** |
| 成本专项 + 安全门禁 | **143 passed / 0 failed / 0 skipped** |
| P0 门禁 | `forced=True safety=27/27 remediation=40/40 total=1458 ok=True` |
| 数据库 DDL | **0** |
| Schema 版本 | 仍为 v6 |
| 生产数据库写入 | 无 |
| 其他 Agent 的未提交工作 | 未修改、未暂存、未提交 |

核心设计：**不建第二套账本**。既有 `CostGovernor` / `BudgetGuard` 仍是 spend writer；新增的 `CostGovernance` 只做**预算准入、原子预占、结算、释放、审计和报告**，使用同一组 `p1.cost.*` / `llm.spent_cny` 键，另加一个有限的 reservation registry。

---

## 2. 开发前现状审计

### 2.1 Git 状态

- Branch：`main`
- 开发前 HEAD：`3b38107`（JMR-05 报告提交）
- Remote：`origin` → `https://github.com/2642086672/JarvisAI.git`
- 工作区存在大量其他 Agent 的未提交修改（JMR-04/07、JME 上下文、前端、文档等）。
- `jme/app/container.py`、`jme/app/main.py`、`jme/app/api/routes/__init__.py`、`jme/app/schemas/jmr.py`、`jme/app/jmr/__init__.py`、`jme/app/api/routes/jmr.py` 均包含其他 Agent 的未提交修改或未跟踪内容。
- `jme/app/jmr/service.py`、`config.py`、`query.py`、`store.py`、`provenance.py`、`errors.py`、`__init__.py` 包含其他 Agent 的 JMR-04/07 修改，本任务**未修改、未提交**。

### 2.2 实际代码确认

| 文件 | 实际状态 |
|---|---|
| `jme/app/jmr/cost_policy.py` | 693 行纯策略模块；HEAD 已提交；工作区仅 CRLF 行尾差异，内容与 HEAD 一致 |
| `jme/tests/test_jmr_cost_policy.py` | 112 个用例；工作区仅 CRLF 行尾差异 |
| `jme/app/governance/cost_governor.py` | 234 行；check/enforce/record 为非原子 read-modify-write |
| `jme/app/services/llm/budget.py` | 30 天滚动全局账本；check/record 为非原子 read-modify-write |
| `jme/app/jmr/service.py` | 工作区已有 JMR-04/07 的成本、TTL、隐私、熔断集成；未提交 |
| `jme/app/jmr/config.py` | 工作区已有 daily/monthly/max_single 字段；未提交 |
| `jme/app/container.py` | HEAD 没有 JMR service 属性；工作区版本由其他 Agent 添加，未提交 |
| `jme/app/api/routes/jmr.py` | **未跟踪**文件；由其他 Agent 添加，未提交 |
| `jme/app/api/routes/__init__.py` / `main.py` | 有未提交修改，含 JMR 路由装配 |
| `jme/app/jmr/scheduler.py` | `NON_RETRYABLE_CODES` 已包含 `cost_governance_blocked` |
| `jme/app/jmr/scheduler_engine.py` | JMR-05 引擎；调用 `JMRService.run`，不复制成本判断 |

### 2.3 原有 JMR-06 报告口径

旧报告（`docs/04-开发记录/JMR/JarvisAI-2.0-P2-JMR-06-DEV-01-Report.md`）明确标记 **CONDITIONAL**，并列出未完成项：日/月账本落地、`service.py` 接入、`P1:JMR_COST:*` 审计、降级执行。本次以真实代码复核，确认这些缺口仍然存在，旧报告没有虚报完成。

---

## 3. 原有功能

### 3.1 纯成本策略（已存在）

`cost_policy.py` 已提供：

- `compute_call_cost`：输入/输出 token、每 1000 token 单价、六位 Decimal HALF_UP。
- `CostLedger` / `accumulate` / `accumulate_many`：重试不重置历史。
- `evaluate_budget`：日/月/任务预算、剩余、使用率、边界等值放行。
- `evaluate_anomaly`：单次异常报告，不改变熔断。
- `evaluate_cost_policy`：安全 → 熔断 → 重试 → 成本 → 预算 → 异常 → 降级的纯判断。
- 严格输入校验：负数、NaN、Inf、布尔、非法价格、未知模型均不放行。

### 3.2 既有强制层（已存在）

- `CostGovernor.check/enforce/record`：熔断、速率、任务预算/token/call、批次 call、全局 BudgetGuard。
- `BudgetGuard`：30 天滚动 `llm.spent_cny`。
- `JMRService._cost`：每阶段前 `enforce`、后 `record`；`CostBlockedError` 走 `TaskRegistry.fail`。
- `scheduler.NON_RETRYABLE_CODES`：`cost_governance_blocked` 不会被手动重试判定为可重试。
- `AuditBus`：已有 `memory_audit_logs` 五表审计。

---

## 4. 原有缺陷

| 编号 | 缺陷 | 级别 | 影响 |
|---|---|---|---|
| D-1 | `CostGovernor.check` 与 `record` 分离，多个任务可同时通过同一份剩余预算，造成超额 | P0/P1 | 并发预算治理失效 |
| D-2 | `CostGovernor.record` / `BudgetGuard.record` 是 read-modify-write，非原子 | P1 | 并发覆盖、少记/多记 |
| D-3 | 没有 run 级预占，服务按阶段 enforce+record，阶段之间没有 headroom 保留 | P1 | 两个 run 可同时吃掉同一预算 |
| D-4 | 没有统一的日/月/任务/run/全局预算视图（日/月只在服务层局部判断） | P1 | 预算维度不一致 |
| D-5 | 没有 reservation registry，没有预占释放/过期/进程恢复 | P1 | 崩溃后预算状态不可恢复 |
| D-6 | 没有逐次 reserve/settle 审计，只有汇总审计 | P1 | 无法追踪成本治理允许、拒绝、结算、超额 |
| D-7 | 没有成本报表（按模型/Provider/任务类型/趋势/拒绝/降级） | P2 | 缺少可观测性 |
| D-8 | 降级只有 `degrade_suggested` 布尔，没有执行计划 | P2 | 预算不足时只能拒绝 |
| D-9 | 未知模型/未知价格在服务层可能被当作 0 成本 | P1 | 预算绕过风险 |
| D-10 | 生产路径没有统一的成本治理入口（container HEAD 未装配 JMR service） | P1 | 新能力无法自动生效 |
| D-11 | `CostGovernor.status` 看不到预占状态 | P2 | 运维视图不完整 |
| D-12 | 旧报告只做纯策略，未接入服务/审计/统计 | P1 | JMR-06 整体不完整 |

---

## 5. 本次实现功能

### 5.1 新增 `CostGovernance` 统一治理层

`jme/app/jmr/cost_governance.py` 提供：

- `CostGovernanceConfig`：不可变配置，全部校验；默认 0 表示未配置，不表示无限。
- `CostEstimate`：单次成本估算。
- `DegradationPlan`：单级、有界降级计划。
- `CostDecision`：统一决策（ALLOW / DEGRADE / DENY / HOLD / OBSERVE）。
- `SettlementResult`：结算结果。
- `CostGovernance`：持久化、原子、可审计的治理引擎。
- `CostGovernedJMRService`：JMRService 包装器。
- `build_cost_governed_jmr_service`：干净的模块级集成工厂。

### 5.2 原子预占与并发安全

`CostGovernance._atomic()`：

1. 先写 `p1.cost.governance.mutex`，获取 SQLite 单写者锁；
2. 在同一事务内读取所有预算/账本/预占；
3. 计算并写入 reservation；
4. 提交。

因此两个线程/进程不能同时看到同一份 headroom。并发测试用 8 个线程各预占 0.3、日预算 1.0，结果恰好 3 个 ALLOW、5 个 DENY，预占总额 0.9，没有超预算。

### 5.3 多级预算

| 维度 | 键 | 预算检查 |
|---|---|---|
| 全局 | `llm.spent_cny` + config | `spent + reserved + expected > budget` |
| 日 | `p1.cost.daily.YYYY-MM-DD` | 同上 |
| 月 | `p1.cost.monthly.YYYY-MM` | 同上 |
| 任务 | `p1.cost.task.{task_id}` | 同上 |
| Run | `p1.cost.batch.{run_id}` | 同上（新增 cost 字段） |
| Token | 任务账本 `tokens` | 任务 token 上限 |
| Call | 任务账本 `calls` + rate 键 | 任务 call / 每分钟 rate |

日/月边界按 UTC 自然日/自然月切换；测试覆盖 3 月 31 日 → 4 月 1 日。

### 5.4 成本预估与未知价格

- 模型价格簿 `model_prices`：支持不同模型 input/output 单价。
- 未配置模型价格簿时使用全局 `price_in/out`。
- 未知模型：`HOLD / unknown_model`，不会当免费。
- 未知价格 + 非零 token：`HOLD / price_unconfigured`，不会当 0。
- 配置了 `expected_cost_cny` 时使用该显式值。
- 零 token + 零 expected cost：`ALLOW / zero_cost_declared`，这是调用方显式声明的零成本阶段，不是未知价格。
- 负数、NaN、Inf、布尔、非法字符串：`INVALID_INPUT`。
- 金额全程 Decimal，六位 HALF_UP。

### 5.5 实际成本记录与幂等结算

`settle_run`：

- 只消费一次 reservation。
- 重复 settle 返回 `already_settled=True`，不会重复记账。
- 写入 run 维度 `p1.cost.batch.{run_id}.cost_cny` / `tokens`。
- **不重复写** task/global spend：那是 `CostGovernor`/`BudgetGuard` 的职责。
- 结算**不写** daily/monthly（后续整改 `2ba5d4e` 已彻底移除该写入）：周期花费由服务自身按阶段记账，避免重复计算。`manage_period_spend` 仅保留为兼容配置项，不再生效。
- `actual > reserved` 记录 `overage_cny`，审计 `overage=True`；可选 `trip_on_overage` 熔断。
- 实际 token 来源写入 `actual_tokens_source`；JMR 当前结果没有实际 token 字段时标为 `unavailable`，不伪造。

### 5.6 释放、过期与恢复

- `release_run`：显式释放，幂等，不碰 spend。
- `_expire`：每次操作释放过期 reservation，写入 released 记录。
- 新进程/新实例读取同一 `system_settings`，可以看到并结算旧 reservation。
- 测试覆盖：新实例结算、过期释放、重复释放、未知 reservation 的显式审计。

### 5.7 审计

每个重要动作写入既有 `memory_audit_logs`：

| 操作 | 内容 |
|---|---|
| `JMR_COST_RESERVE` | 决策、预算、预估、reservation id、模型/Provider/任务类型、降级计划 |
| `JMR_COST_SETTLE` | 预估、实际、超额、token 来源、运行状态、重试标记 |
| `JMR_COST_RELEASE` | 释放原因、预占金额 |
| `JMR_COST_DEGRADE` | 降级计划、是否应用 |
| `JMR_COST_BREAKER_RESET` | 人工确认重置 |
| `JMR_COST_SETTLE:FAILED` | 未知/失效 reservation 的显式记录 |

审计只包含 ID、数字、状态、原因码、模型/Provider/任务类型；**不包含记忆正文、用户敏感内容或 API Key**。测试序列化全部审计行并断言不含 `SECRET_MEMORY_TEXT`、`sk-`、`api_key`。

### 5.8 成本统计与报告

`CostGovernance.report(days=...)` 提供：

- 总结算成本、预估成本、超额成本。
- 按模型、Provider、任务类型的成本/预估/结算数/超额。
- 拒绝原因计数、拒绝决策数。
- 降级应用数、降级建议数。
- 按日期趋势（成本、结算数、拒绝数）。
- 最近 100 条超额异常。
- 当前 ledger（预算、已花、预占、剩余、使用率、熔断、reservation 计数）。

`task_status(task_id)`、`run_status(run_id)` 提供单任务/单 Run 查询。

### 5.9 降级

- 预算不足时先尝试一次有界降级：
  - 降低预期 token（默认 50%）；
  - 降低 `max_memories`（作用域）；
  - 将 `model_calls_per_stage` 降到 1；
  - 若降低后的成本能通过所有预算，则返回 `DEGRADE` 并预占降低后的金额。
- 若降级后仍不足，返回 `DENY / degradation_exhausted`。
- 预算使用率超过 `degrade_threshold_ratio` 时给出建议降级，但仍 ALLOW。
- `fallback_models` 只生成**计划**（如 expensive → cheap），不会自行调用未经批准的 Provider；JMR 反射当前没有在线模型调用。
- 降级计划明确 `security_bypass=False`、`privacy_bypass=False`、`task_state_bypass=False`，`max_level=1`，不会无限递归。
- 包装器实际应用作用域/Token 降级，并在运行后恢复原配置。

### 5.10 成本拒绝

拒绝原因码包括：

`global_budget_exceeded`、`daily_budget_exceeded`、`monthly_budget_exceeded`、`task_budget_exceeded`、`run_budget_exceeded`、`task_token_limit_exceeded`、`task_call_limit_exceeded`、`rate_limit_exceeded`、`circuit_breaker_tripped`、`price_unconfigured`、`unknown_model`、`cost_input_invalid`、`cost_state_invalid`、`degradation_exhausted`、`reservation_not_found`、`already_settled`、`actual_cost_exceeded_reservation`。

成本拒绝：

- 不调用实际执行；
- 结构化返回；
- 写审计；
- 任务标记为 FAILED（`cost_governance_blocked:<codes>`）；
- 该失败码在 JMR-05 `NON_RETRYABLE_CODES` 中，不会被自动重试；
- 新建任务和重试都不能重置全局/日/月预算。

### 5.11 配置

`CostGovernanceConfig` 字段（默认 0 = 未配置）：

- `enforcement`：`auto` / `on` / `off`。
- `daily/monthly/task/run/global_budget_cny`
- `task_token_limit` / `task_call_limit` / `rate_limit_per_minute`
- `max_single_call_cny` / `breaker_threshold`
- `price_in/out_per_1k_cny`
- `expected_tokens` / `expected_cost_cny`
- `degrade_threshold_ratio` / `degrade_reduce_ratio`
- `reservation_ttl_seconds`（默认 600）
- `trip_on_overage`（默认 false）
- `manage_period_spend`（兼容模式自动判断）
- `model_prices` / `fallback_models`

环境变量前缀：`JME_JMR_COST_*`。所有值在构造时校验，非法值 fail-fast。容器路径上哪些变量真正生效见 §19.1。

### 5.12 服务包装器与工厂

`CostGovernedJMRService`：

- 只在实际会执行时预占；终端/PAUSED（未 resume）/并发冲突直接委托内层服务。
- 预占失败：不调用内层，标记任务失败，返回 BLOCKED。
- 预占成功：调用 `JMRService.run`，然后 settle；异常时 release。
- 降级：临时替换 `max_memories` / `expected_tokens` / `expected_cost_cny` / `model_calls_per_stage`，运行后恢复。
- `config` 属性代理到内层，兼容 JMR-05 超时配置替换。

`build_cost_governed_jmr_service(manager, config=..., governance_config=...)`：

- 构造正常 `JMRService.build`；
- 从 `JMRConfig`/`GovernorConfig`/`Settings` 自动生成 `CostGovernanceConfig`；
- 返回 `(wrapper, governance)`。

这是面向后续 container/host 装配的干净入口，不修改其他 Agent 的共享文件。

---

## 6. 架构说明

```
调用方（API / host / 脚本）
        │
        ▼
build_cost_governed_jmr_service()
        │
        ├── JMRService.build() ── 原执行链
        │
        └── CostGovernance（准入 / 预占 / 结算 / 审计 / 报告）
                │
                ├── system_settings：
                │     p1.cost.reservations（预占登记）
                │     p1.cost.governance.mutex（SQLite 写锁）
                │     p1.cost.daily.* / monthly.* / task.* / batch.* / rate.*
                │     llm.spent_cny / llm.period_start
                │     p1.cost.breaker
                │
                └── AuditBus → memory_audit_logs（P1:JMR_COST_*）

CostGovernedJMRService.run()
        │
        ├── reserve_run()（原子）
        │
        ├── JMRService.run()
        │       ├── TaskRegistry 状态机
        │       ├── CostGovernor.enforce/record（既有 spend writer）
        │       ├── BudgetGuard（全局 30 天）
        │       ├── 隐私/安全/生命周期/审计
        │       └── 派生表写入
        │
        └── settle_run() / release_run()（原子 + 审计）
```

### 6.1 单账本原则

- spend 仍由 `CostGovernor` / `BudgetGuard` 写。
- `CostGovernance` 只读这些 spend，加上 active reservation 计算 headroom。
- `p1.cost.reservations` 是**预占登记**，不是第二套 spend ledger。
- `settle_run` 只写 run 维度 cost 和兼容模式的 daily/monthly，不重复写 task/global。

### 6.2 并发边界

- SQLite 单写者；`_atomic` 先写 mutex，最多等待 5 秒。
- 适用于单进程/单 SQLite 数据库部署。
- 不宣称分布式锁或跨数据库事务；多进程同时写仍由 SQLite 文件锁串行化。

---

## 7. 文件修改清单

### 7.1 新增

| 文件 | 行数 | SHA-256 |
|---|---|---|
| `jme/app/jmr/cost_governance.py` | 2316 | `6f8837df57a84c9f1e1686d483b6d06cb149d9b3219e2ca52383b6d45be4bc96` |
| `jme/tests/test_jmr_cost_governance.py` | 1103 | `e3fd85f58e55ea59c8ca474bdd1dbd1ce3f52181b5f7be99b3387b4e9168c46b` |
| `docs/03-功能模块/JMR/JMR-06-Cost-Governance-Development-Report.md` | 本文件 | — |

### 7.2 修改

| 文件 | 变化 | SHA-256 |
|---|---|---|
| `jme/app/governance/cost_governor.py` | +43 行只读 `reservations()`，并在 `status()` 中增加 `reservations` 字段 | `016b78eb89e18c17911fa3e038755f11904f5ba9db81afc89e606b41682fec6b` |

### 7.3 明确未修改 / 未提交的共享文件

以下文件包含其他 Agent 的未提交修改或未跟踪内容，本任务**没有修改、没有暂存、没有提交**：

- `jme/app/jmr/service.py`
- `jme/app/jmr/config.py`
- `jme/app/jmr/query.py`
- `jme/app/jmr/store.py`
- `jme/app/jmr/provenance.py`
- `jme/app/jmr/errors.py`
- `jme/app/jmr/__init__.py`
- `jme/app/container.py`
- `jme/app/main.py`
- `jme/app/api/routes/__init__.py`
- `jme/app/api/routes/jmr.py`（未跟踪）
- `jme/app/schemas/jmr.py`
- `jme/app/jmr/cost_policy.py`（工作区仅 CRLF 差异，内容与 HEAD 一致）
- `jme/tests/test_jmr_cost_policy.py`（同上）

因此，本任务的集成是**模块级集成**：包装器 + 工厂 + JMR-05 调度器测试 + 真实 JMRService 集成测试。HTTP/container 的一行装配需要在共享文件归属确认后由对应 owner 合入（见 §14 R-1）。

---

## 8. 数据库变更

### 8.1 DDL

**0 条 DDL。**

- 未新增表、列、索引。
- 未修改 `MIGRATIONS`（仍为 v1–v6）。
- 未执行生产迁移。
- 未重建/清空数据库。
- 未修改 JME 核心 Schema。

### 8.2 运行时键

| 键 | 用途 | 性质 |
|---|---|---|
| `p1.cost.reservations` | active / settled / released 预占登记 | 调度元数据，不是 spend |
| `p1.cost.governance.mutex` | SQLite 写者互斥标记 | 事务协调 |
| `p1.cost.daily.YYYY-MM-DD` | 日 spend | 既有 |
| `p1.cost.monthly.YYYY-MM` | 月 spend | 既有 |
| `p1.cost.task.{task_id}` | 任务 spend/token/call | 既有 |
| `p1.cost.batch.{run_id}` | run call；本模块增加 cost/tokens | 既有键，新增字段 |
| `p1.cost.rate.{task_id}` | 每分钟调用计数 | 既有 |
| `p1.cost.breaker` | 熔断 | 既有 |
| `llm.spent_cny` / `llm.period_start` | 全局 30 天账本 | 既有 |

`memory_audit_logs` 只增加行，不改变表结构。

### 8.3 数据安全

- 不写 `memory_records` / `memory_candidates` / 派生记忆表。
- 不物理删除任何任务/审计行。
- 测试全部使用隔离临时数据库。
- 生产数据库未被访问。

---

## 9. 安全分析

| 威胁 | 处理 |
|---|---|
| 并发超预算 | 原子 mutex + 同一事务内 check/reserve |
| 重试绕过预算 | 同一全局/日/月键；`cost_governance_blocked` 非可重试 |
| 新任务绕过预算 | 预算按全局/日/月键，不按 task_id 重置 |
| 未知模型当免费 | `HOLD / unknown_model` |
| 未知价格当免费 | `HOLD / price_unconfigured` |
| 负数/NaN/Inf | `INVALID_INPUT` |
| 审计丢失 | 审计与 reservation 同事务；失败抛 `CostAuditError` 并回滚 |
| 审计泄露正文/API Key | 只写 ID、数字、状态、原因码、模型/Provider；测试断言 |
| 成本降级绕过安全/隐私 | 内层 JMRService 仍执行隐私/安全检查；降级只缩作用域/Token |
| 成本拒绝绕过任务状态机 | 拒绝通过 TaskRegistry 标记 FAILED；执行仍走 service |
| 熔断被预算恢复自动清除 | 熔断只读；`reset_breaker` 必须显式确认 |
| 预占永久占用 | TTL + 每次操作过期释放 + 新实例恢复 |
| 超额实际成本 | 记录 overage，审计；可选 `trip_on_overage` |
| 数据库锁 | `busy_timeout=5000`；超时抛 `CostStateError`，fail-closed |

---

## 10. 成本治理流程

1. 读取配置：`JMRConfig` / `GovernorConfig` / `Settings`，构造 `CostGovernanceConfig`。
2. 预估：模型价格簿 → 全局价格 → 显式 expected cost；未知则 HOLD。
3. 原子预占：
   - 获取写锁；
   - 过期旧 reservation；
   - 计算 global/daily/monthly/task/run/token/call/rate；
   - 若拒绝，尝试一次降级；
   - 允许则写 reservation + `JMR_COST_RESERVE` 审计。
4. 执行：调用 `JMRService.run`；内层继续执行 provenance、TTL、隐私、成本、审计。
5. 结算：
   - 找到 reservation；
   - 写 run cost/token；
   - 兼容模式写日/月；
   - 计算 overage；
   - 写 `JMR_COST_SETTLE` 审计；
   - 移入 settled。
6. 异常：`release_run` 释放 reservation，写 `JMR_COST_RELEASE`；预占过期后也会自动释放。
7. 查询：`status` / `task_status` / `run_status` / `report`。
8. 人工：`reset_breaker(operator_confirmed=True)` 只允许显式操作。

---

## 11. 模块集成情况

| 模块 | 集成方式 | 状态 |
|---|---|---|
| JME | 不写记忆表；执行仍走 JMRService 的只读投影与生命周期 | 正常 |
| JMR-02 | 成本准入在 JMRService 执行前；查询服务未修改 | 模块级完成 |
| JMR-03 | 审核桥接未修改；成本拒绝不绕过审核 | 保持 |
| JMR-04 | 成本拒绝标记 `cost_governance_blocked`，非瞬时可重试 | 完成 |
| JMR-05 | `SchedulerEngine(service=wrapper)` 测试通过；调度器不复制成本逻辑；拒绝任务不自动重试 | 完成 |
| JMR-06 | 本模块 | 完成 |
| JMR-07 | 真实服务隐私测试：成本允许仍被 PII HOLD，派生表 0 行 | 完成 |
| MCE | 不在 JMR 反射路径；未调用 | 无需集成 |
| AI Provider | JMR 本地反射不调用在线模型；fallback 只做计划 | 无在线调用 |
| 数据库 | 零 DDL；system_settings + 既有审计表 | 正常 |
| HTTP/container | 共享文件有其他 Agent 未提交修改，未提交装配 | **待 owner 合入（R-1）** |

---

## 12. 测试结果

### 12.1 命令

成本专项 + API + 安全门禁：

```bash
cd jme
.venv/bin/python -m pytest \
  tests/test_jmr_cost_governance.py \
  tests/test_jmr_api.py \
  tests/test_startup_safety.py \
  tests/test_p0_remediation_gate.py \
  tests/test_p0_remediation_r2.py \
  tests/test_p0_remediation_r3.py \
  tests/test_p0_remediation_r4.py -q
```

结果：

```
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=143 filters=none collect_only=False ok=True
[P0-03A GATE(plugin)] RESULT collected=143 executed=143 passed=143 failed=0 skipped=0 collect_only=False
```

JMR 模块回归：

```bash
.venv/bin/python -m pytest \
  tests/test_jmr_*.py tests/test_p1_governance.py \
  tests/test_startup_safety.py tests/test_p0_remediation_gate.py \
  tests/test_p0_remediation_r2.py tests/test_p0_remediation_r3.py \
  tests/test_p0_remediation_r4.py -q
```

结果：

```
[P0-03A GATE(plugin)] RESULT collected=617 executed=617 passed=617 failed=0 skipped=0 collect_only=False
```

全量后端：

```bash
.venv/bin/python -m pytest tests -q
```

结果：

```
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=1458 filters=none collect_only=False ok=True
[P0-03A GATE(plugin)] RESULT collected=1458 executed=1458 passed=1458 failed=0 skipped=0 collect_only=False
```

### 12.2 计数

| 项目 | 数值 |
|---|---|
| 本任务新增成本用例 | **69**（含参数化） |
| 全量基线（JMR-05 后） | 1389 |
| 全量最终 | **1458** |
| 通过 | 1458 |
| 失败 | 0 |
| 跳过 | 0 |
| P0 安全专项 | 27/27 |
| P0 整改专项 | 40/40 |

### 12.3 覆盖类别

- 基础成本：输入/输出、模型价格、全局价格、未知模型、未知价格、精度、非法金额/token。
- 预算：允许、拒绝、等值边界、日/月/任务/run/全局、日/月切换、剩余、使用率。
- 并发：8 线程预占不超预算、预占复用、过期释放、重复结算、新实例恢复。
- 记录：结算幂等、run 账本、不重复写 task spend、超额、未知 reservation、部分失败。
- 降级：预算不足降级、降级耗尽、阈值建议、fallback 计划、无安全/隐私绕过。
- 拒绝：原因码、审计、任务 FAILED、重试/新任务不绕过预算。
- 安全：审计无正文/API Key、隐私拒绝不被成本放行、熔断只读、人工 reset。
- 集成：真实 JMRService、JMR-05 调度器、工厂、成本报告、CostGovernor 预占快照。
- 零 DDL：表集合不变、MIGRATIONS 仍 v6。

### 12.4 测试环境说明

- 全量结果基于当前工作区，其中包含其他 Agent 的 JMR-04/07 等未提交代码。
- 本任务提交物本身只新增/修改上述 3 个代码文件 + 报告；独立审计应在其他未提交工作合入后重新跑一次全量。
- 未删除、跳过、屏蔽任何既有测试。

---

### 12.5 提交基线验证（更正）

本节更正 §12.4 中的表述。§12.4 称「提交物本身只新增/修改上述 3 个代码文件」，这并不完整：提交 `8478dab` 的测试在干净 HEAD 上不能独立通过。

在修正导入顺序的干净 worktree 中（HEAD `5f365fe`）运行 JMR 相关 9 个测试文件，结果为 **20 failed**：

- 12 个 `test_jmr_cost_governance.py` 用例（本节初稿误写为 13 个，已更正）：测试构造了 `JMRConfig(daily_budget_cny=...)` 和 `JMRRunResult(cost_cny=...)`，这两个字段只存在于未提交的 `config.py` / `service.py`。
- 1 个 `test_jmr_scheduler_engine.py::test_real_jmr_service_integration`：已提交的 `projection.py` 对 POSIX 绝对路径失败（见 JMR-05 报告 §7.3）。
- 7 个 `test_p0_remediation_r4.py` 用例：依赖 `jme/scratch_check.py` 与 `jme/scratch_probe.py`。这两个文件被 `.gitignore` 第 63 行 `/jme/scratch_*.py` 忽略，因此干净 checkout 中不存在。

随后的修复（本次提交）：

- 成本测试不再依赖未提交字段：`FakeRunResult` 为测试内定义的结果类；配置来源测试使用 `SimpleNamespace`；真实服务测试的日预算改为通过 `CostGovernanceConfig` 传入。断言未改动。
- 新增 JMR-07 标识符守卫（`scheduler_engine` 与 `cost_governance`）：凭证形态的 task_id / run_id / batch_id / dedup_key / metadata 在任何写入前被拒绝。新增 3 个成本用例和 2 个调度器用例覆盖该行为。

验证（仅验证，未提交共享文件）：

- 工作区：JMR 相关 9 个文件 379 passed；完整后端 **1463 passed / 0 failed / 0 skipped**。
- 干净 HEAD + 本次提交的文件 + 工作区 `projection.py` 修复 + 两个探针：378 passed，1 failed。唯一失败为 `test_cost_gate_does_not_bypass_privacy`，它揭示了真实缺口：**已提交的 `service.py` 不调用隐私分级，PII 手机号记忆仍会产生派生记录**。隐私分级接入只存在于未提交的工作区 `service.py`。该失败按规则保留，没有通过弱化测试处理。

## 13. 问题修复记录

| 编号 | 问题 | 级别 | 原因 | 修复 | 验证 |
|---|---|---|---|---|---|
| F-1 | 并发 check-then-record 超预算 | P0/P1 | 无事务、无预占 | mutex + 单事务 reserve | 8 线程测试 |
| F-2 | 重复预占/重复结算 | P1 | 无幂等键 | 同 task/run 复用 active；settle/release 幂等 | 对应用例 |
| F-3 | 预占崩溃后永久占用 | P1 | 无 TTL/恢复 | `reservation_ttl_seconds` + 每次操作过期；新实例可结算 | 恢复/过期用例 |
| F-4 | 结算重复计 task/global spend | P1 | 两层都写 | settle 只写 run；task/global 由服务/CostGovernor 写 | `test_settle_does_not_double_count_task_spend` |
| F-5 | 未知模型/价格当免费 | P1 | 纯策略未接入执行 | HOLD，拒绝预占 | `unknown_model`/`price_unconfigured` |
| F-6 | 成本拒绝被重试 | P1 | 失败码未统一 | `cost_governance_blocked` 在非重试集合；任务 FAILED | 调度/重试用例 |
| F-7 | 降级无执行 | P2 | 只有布尔 | 有界计划 + 包装器缩作用域/Token + 审计 | 降级用例 |
| F-8 | 无成本报表 | P2 | 只有汇总 | report + task/run status | 报告用例 |
| F-9 | 无预占快照 | P2 | CostGovernor 看不到 reservation | 只读 `reservations()` + status 字段 | CostGovernor 用例 |
| F-10 | 审计失败静默 | P1 | 审计独立于账本 | 同事务审计；失败回滚并抛错 | 代码 + 审计用例 |

---

## 14. 剩余问题

| 编号 | 问题 | 级别 | 说明 |
|---|---|---|---|
| R-1 | **HTTP/container 装配未提交** | P1（集成边界） | `container.py`、`main.py`、`routes/__init__.py`、`schemas/jmr.py`、`jmr/__init__.py`、`routes/jmr.py` 均含其他 Agent 未提交/未跟踪内容。本任务没有覆盖这些文件。`build_cost_governed_jmr_service` 已提供干净入口；owner 合入共享文件后，在 `container.jmr_service` 返回该工厂结果即可。当前 HTTP `/runs` 仍走原服务，只有显式使用工厂的调用方受本层保护。 |
| R-2 | 非 JMR 调用方的 `BudgetGuard`/`CostGovernor` 仍是非原子 read-modify-write | P1（跨模块） | 本任务保护 JMR 路径；LLM 提取等直连 `BudgetGuard` 的模块仍需单独的原子化改造。 |
| R-3 | 实际 token 数不可得 | P2 | `JMRRunResult` 没有实际 token 字段；审计记录 `actual_tokens_source=unavailable`，不伪造。需要服务层扩展结果字段。 |
| R-4 | 模型 fallback 只做计划 | P2 | JMR 反射是本地检测，不调用在线模型；`fallback_models` 只生成计划/审计，不切换 Provider。Provider 级降级需要后续模型路由集成。 |
| R-5 | 无专用成本表/索引 | P2 | 零 DDL 的代价；`report` 读审计表上限 20,000 行，`system_settings` 前缀扫描。大规模报表需要新表/索引（需 Schema 授权）。 |
| R-6 | 默认 OBSERVE | P2 | 未配置预算/价格/expected cost 时保持既有行为，不做强制拒绝。生产必须显式配置预算。`enforcement=on` 且全部预算为 0 时的精确行为见 §19.2。 |
| R-7 | 预占无后台清扫线程 | P2 | 过期在下次操作时释放；不引入后台 daemon。TTL 默认 600 秒。 |
| R-8 | `status`/`report` 会写 mutex/过期登记 | P2 | 读接口可能释放过期预占并更新 mutex；不改变 spend。若要求严格只读，可拆 read-only 视图。 |
| R-9 | 日/月周期按 UTC | P2 | 与现有 UTC 账本一致；若业务要求本地时区自然日，需要负责人裁定。 |
| R-10 | `cost_policy.py` / 其测试的 CRLF 差异未提交 | P3 | 工作区行尾差异，内容与 HEAD 一致；不属于本任务，未暂存。 |
| R-11 | 无 UI/前端成本页面 | P3 | 本任务不新增独立前端系统。 |
| R-12 | 全量结果包含其他 Agent 未提交代码 | 说明 | 独立审计应在所有未提交工作合入后重跑。 |

---

## 15. Git Commit

| 项目 | 内容 |
|---|---|
| Branch | `main` |
| 开发基线 HEAD | `3b38107`（JMR-05 报告提交） |
| 本任务代码提交 | `8478dab83417514793b0985f9fe5434a3267c051`（`feat(jmr-06): add persistent cost governance`） |
| 报告 / 推送记录提交 | 见 `git log` 中紧随其后的 `docs(jmr-06)` 提交 |
| Remote | `origin` → `https://github.com/2642086672/JarvisAI.git` |
| 暂存范围 | 本任务 4 个文件：`cost_governance.py`、`test_jmr_cost_governance.py`、`cost_governor.py`、本报告 |

Git 约束：

- 未使用 `git add .` / `git add -A`。
- 未暂存/提交其他 Agent 的修改。
- 未使用 reset / clean / 强制推送。
- 共享文件（container/service/config/routes）保持原样。

---

## 16. Push 验证

**成功。**

- 代码提交：`8478dab83417514793b0985f9fe5434a3267c051`
- 推送：`3b38107..8478dab  main -> main`
- 验证时 `HEAD...origin/main`：`0 ahead / 0 behind`
- 验证命令：

```bash
git rev-list --left-right --count HEAD...origin/main
git log -1 --oneline origin/main
```

```bash
git rev-list --left-right --count HEAD...origin/main
git log -1 --oneline origin/main
```

目标：`0 0`，`origin/main` 指向本任务提交。

---

## 17. JMR-06 完成度

### 17.1 已完成

- 统一成本治理层（`CostGovernance`）。
- 成本预估、模型价格簿、未知模型/价格 fail-closed。
- 全局/日/月/任务/run 预算 + token/call/rate。
- 原子预占、结算、释放、过期、进程恢复、幂等。
- 并发预算保护（8 线程测试）。
- 实际成本记录（run 维度）与超额处理。
- 成本审计（reserve/settle/release/degrade/breaker reset）。
- 成本统计与报告（模型/Provider/任务类型/趋势/拒绝/降级）。
- 有界降级（作用域/Token）与 fallback 计划。
- 成本拒绝原因码、任务 FAILED、非重试。
- 配置校验。
- 模块级集成：JMRService wrapper + 工厂 + JMR-05 调度器 + 真实服务测试 + 隐私不绕过。
- 零 DDL。

### 17.2 未完成 / 部分完成

- HTTP/container 装配（R-1）：受共享文件归属限制，未提交。工厂已就绪。
- 实际 token 数（R-3）：服务结果没有该字段。
- Provider 级模型切换（R-4）：JMR 无在线模型调用；只有计划。
- 专用成本表/索引（R-5）。
- 非 JMR 模块的 BudgetGuard 原子化（R-2）。
- UI（R-11）。

### 17.3 暂缓 / 需其他模块配合

| 项目 | 依赖 |
|---|---|
| HTTP/container 一行装配 | 共享文件 owner 合入 |
| 实际 token 审计 | 服务层结果字段扩展 |
| Provider 模型 fallback 执行 | AI Provider / 模型路由 |
| 专用成本表 | Schema 授权 |
| 本地时区日/月边界 | 负责人裁定 |
| 非 JMR 原子账本 | BudgetGuard 全局改造 |

---

## 18. 后续 JMR 全模块统一审计建议

**建议：JMR-06 核心模块具备进入 JMR-00～JMR-08 统一独立审计的条件，但需把 R-1 作为审计前置项。**

审计重点：

1. **并发预占**：多线程/多进程同时 reserve，确认总预占不超过预算。
2. **结算一致性**：settle 只写 run，不重复写 task/global；重复 settle 不重复记账。
3. **恢复**：预占 TTL、重启后新实例结算、过期释放。
4. **拒绝链**：成本拒绝不调用服务、任务 FAILED、非重试、审计存在。
5. **隐私/安全**：成本允许时 PII/凭证仍被 JMR-07 拦截。
6. **降级**：只缩作用域/Token，不绕过安全/隐私/状态机，不无限递归。
7. **审计**：无正文、无 API Key；reserve/settle/release/degrade 可追踪。
8. **零 DDL**：表集合、MIGRATIONS v6 不变。
9. **共享文件**：确认 R-1 的 container 装配由 owner 完成后再跑一次全量。
10. **非 JMR 账本**：确认 R-2 的跨模块原子化是否纳入 JMR-08 验收。

本报告不宣布 JMR-06 已通过独立审核；最终结论由统一独立审计 Agent 给出。

---

## 19. 后续补充（JMR-JKG-AUDIT-FIX-01，2026-11-20）

本节记录独立审计（`deliverables/reports/JMR-06-08-JKG-CORE-01-INDEPENDENT-AUDIT.md`）之后的两条文档补充（审计 C-1、C-2）。§1 至 §18 保持完成时的原文。本节只补文档与特征测试，**没有修改任何成本治理代码，也没有改变任何默认值**。

### 19.1 两套成本环境变量与容器路径的实际取值（审计 C-1）

成本相关的环境变量有两组并存：

- `JME_JMR_COST_*`：由 `CostGovernanceConfig.from_env()` 读取，即 §5.11 记录的前缀。
- 旧组：`JME_P1_*`（`GovernanceConfig`）、`JME_LLM_*`（`Settings`）、`JME_JMR_*`（`JMRConfig`，不带 `COST`）。旧版 `CostGovernor` 仍被 `jmr/service.py` 调用，并写入 `p1.cost.task.*` / `p1.cost.rate.*` 计数器。

生产路径 `Container.jmr_service`（`container.py:200-226`）调用 `CostGovernanceConfig.from_sources(settings, jmr_config=..., governor=...)`。该函数对每个字段按“`jmr_config` → `governor.config` → `settings`”的顺序取值；只有 6 个字段允许显式设置的 `JME_JMR_COST_*` 覆盖这些来源（JMR-08 审计 P1-4 的修复）。其余字段在容器路径上**会忽略 `JME_JMR_COST_*`**。

下表来自 2026-11-20 的只读探测：直接构造 `Settings`、`GovernanceConfig.from_env()`、`JMRConfig.from_env()` 后调用 `from_sources`，不碰数据库，`app.__file__` 已确认指向 `D:\JarvisAI\jme`。

| 字段 | 容器路径的实际来源（优先级从高到低） | `JME_JMR_COST_*` 是否生效 |
|---|---|---|
| `daily_budget_cny` | `JME_JMR_COST_DAILY_BUDGET_CNY` → `JME_JMR_DAILY_BUDGET_CNY` | 是 |
| `monthly_budget_cny` | `JME_JMR_COST_MONTHLY_BUDGET_CNY` → `JME_JMR_MONTHLY_BUDGET_CNY` | 是 |
| `max_single_call_cny` | `JME_JMR_COST_MAX_SINGLE_CALL_CNY` → `JME_JMR_MAX_SINGLE_CALL_CNY` | 是 |
| `expected_cost_cny` | `JME_JMR_COST_EXPECTED_COST_CNY` → `JME_JMR_EXPECTED_COST_CNY` | 是 |
| `task_budget_cny` | `JME_JMR_COST_TASK_BUDGET_CNY` → `JME_P1_TASK_BUDGET_CNY` | 是（D-3 修复后 `JME_P1_*` 回退真实成立） |
| `run_budget_cny` | `JME_JMR_COST_RUN_BUDGET_CNY`（无旧变量） | 是 |
| `task_token_limit` | `JME_JMR_COST_TASK_TOKEN_LIMIT` → `JME_P1_TASK_TOKEN_LIMIT` | 是（D-3 修复） |
| `task_call_limit` | `JME_JMR_COST_TASK_CALL_LIMIT` → `JME_P1_TASK_CALL_LIMIT` | 是（D-3 修复） |
| `rate_limit_per_minute` | `JME_JMR_COST_RATE_LIMIT_PER_MINUTE` → `JME_P1_RATE_LIMIT_PER_MINUTE` | 是（D-3 修复） |
| `breaker_threshold` | `JME_JMR_BREAKER_THRESHOLD`（默认 3） | **否**（`JME_P1_BREAKER_THRESHOLD` 同样不生效：`JMRConfig` 总带该属性，优先于 `governor.config`） |
| `expected_tokens` | `JME_JMR_EXPECTED_TOKENS` | **否** |
| `global_budget_cny` | `JME_LLM_BUDGET_CNY` | **否** |
| `price_in_per_1k_cny` / `price_out_per_1k_cny` | `JME_LLM_PRICE_IN` / `JME_LLM_PRICE_OUT` | **否** |
| `enforcement`、降级比例、预占 TTL、`trip_on_overage`、`manage_period_spend`、`model_prices`、`fallback_models` | 只读 `JME_JMR_COST_*`，没有其他来源 | 是 |

运维规则（容器路径，D-3 修复后）：

- 日/月/单任务/单 run 预算、单次调用上限、预期成本：用 `JME_JMR_COST_*`。
- 单任务 token 上限、单任务调用数上限、每分钟限流：`JME_JMR_COST_*` 或 `JME_P1_*` 均可；同时设置时 `JME_JMR_COST_*` 优先。
- 单任务预算：`JME_JMR_COST_TASK_BUDGET_CNY` 或 `JME_P1_TASK_BUDGET_CNY`。
- 全局预算与模型单价：只能用 `JME_LLM_*`。
- 熔断阈值与预期 token：用 `JME_JMR_BREAKER_THRESHOLD`、`JME_JMR_EXPECTED_TOKENS`。
- 只有 `from_sources` 的 `settings`、`jmr_config`、`governor` 全为 `None` 时（探测 E），14 个 `JME_JMR_COST_*` 变量才全部生效。

**历史缺陷与修复（D-3，2026-11-22）**：上表在 2026-11-20 探测时，三限
（token/call/rate）与 `JME_P1_TASK_BUDGET_CNY` 回退实际是死路：
`CostGovernor` 默认裸 `GovernanceConfig()` 全 0，且 `pick()` 未给三限
配置 `env_names`，`JME_JMR_COST_TASK_TOKEN/CALL/RATE` 亦被遮蔽。夜间任务
D-3 已修复：`CostGovernor` 无显式 config 时改用
`GovernanceConfig.from_settings(settings)`；`from_sources` 的三限 `pick()`
补上 `JME_JMR_COST_*` 的 `env_names`。特征测试见
`test_jmr_cost_governance.py::test_container_path_*`（3 例：P1 env 生效、
JMR_COST 优先、未设保持 0）。

### 19.2 `enforcement=on` 且全部预算为 0 时的行为（审计 C-2）

`should_govern()` 等于 `enforcement != "off" and (configured() or enforcement == "on")`（`cost_governance.py:994-997`）。因此：

- `auto`（默认）且没有配置任何限额、价格或 expected tokens：OBSERVE，原样放行，不预占（既有测试 `test_observe_mode_does_not_reserve`）。
- `on`：即使什么都没配置，也进入治理路径（预占、审计）。

进入治理路径后，预算为 0 的维度由 `_budget_view` 返回状态 `UNCONFIGURED`、原因 `<维度>_budget_unconfigured`、`remaining_cny=None`（l.873-884）；但 `_evaluate_checks` 只把 `DENY` 视图计为拒绝原因（l.1108-1110）。**零预算的维度不被强制执行，也不会拒绝。**

`tests/test_jmr_cost_governance.py` 新增 3 个特征测试，固定下列结果：

| 配置 | 结果 |
|---|---|
| `on`，预算全 0，无价格、无 expected tokens | ALLOW，创建预占，五个维度均为 UNCONFIGURED |
| `on`，预算全 0，已配置单价与 expected tokens | ALLOW，估算成本被预占，但没有任何预算约束它 |
| `on`，预算全 0，expected tokens > 0 但无价格、无 expected cost | HOLD（`price_unconfigured`），不放行：未知价格不是免费 |
| `on`，token/调用/限流上限（>0 时）被超出，或熔断器已触发 | 照常拒绝，不依赖预算（既有测试覆盖） |

因此 §5.11 与 R-6 中“默认 0 表示未配置，不表示无限”的准确含义是：该状态被**标记**为 UNCONFIGURED，而不是被当成“在预算内”；它**不**表示零预算会拒绝调用。`enforcement=on` 但没有任何预算时，得到的是可见性（预占、审计行、UNCONFIGURED 标记），不是支出上限。要真正限额，必须至少配置一个预算维度（如 `JME_JMR_COST_DAILY_BUDGET_CNY`）或一个调用/token/限流上限。

是否让 `on` 且全部预算为 0 时失败关闭（UNCONFIGURED 即拒绝）属于行为变更，会影响现有部署，本次未做，留待负责人裁定。若改为失败关闭，上面 3 个特征测试需要同步、有意识地修改。

**D-3 补注（2026-11-22）**：本节“要真正限额，必须至少配置一个预算维度或一个
调用/token/限流上限”的指引在容器路径上现已可达：三限可经
`JME_JMR_COST_TASK_TOKEN_LIMIT` / `JME_JMR_COST_TASK_CALL_LIMIT` /
`JME_JMR_COST_RATE_LIMIT_PER_MINUTE`（或对应 `JME_P1_*`）真实生效，
不再是死路。`JME_JMR_COST_GLOBAL_BUDGET_CNY` 在容器路径仍被
`JME_LLM_BUDGET_CNY` 遮蔽（全局预算以 `JME_LLM_*` 为准，本次未改）。
