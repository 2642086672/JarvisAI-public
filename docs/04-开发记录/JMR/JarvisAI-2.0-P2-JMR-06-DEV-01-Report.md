# JarvisAI 2.0 · P2 / JMR-06-DEV-01 开发报告

> 唯一交付物。本文件即本轮全部证据与结论，不另附分散报告。
> 任务编号：JMR-06-DEV-01｜模块：离线成本治理策略引擎｜状态：**CONDITIONAL（部分完成，不宣布 JMR-06 整体完成）**

---

## 0. 结论速览

| 项 | 结论 |
|---|---|
| 代码交付 | `jme/app/jmr/cost_policy.py`（693 行）+ `jme/tests/test_jmr_cost_policy.py`（766 行 / 112 用例） |
| 功能范围 | 纯计算、离线、零副作用：单次调用成本、多次/重试累计、日/月/任务三级预算、剩余预算、超限判断、降级建议、异常识别、结构化决策 |
| 本批次实际改动 | ① 修复**安全拒绝被成本输入缺失降级为 HOLD**的缺陷；② 新增 17 个针对性用例 |
| 全量回归 | **839 collected / 836 passed / 3 failed / 0 skipped**；3 个失败均为 JMR-02 起已登记的既有失败，与本模块无关 |
| P0 Gate | 强制生效：`safety=27/27 remediation=40/40 forced=True filters=none ok=True` |
| 禁止文件 | **零修改**（12 个关键文件 SHA256 前后完全一致） |
| 生产路径 | **零影响**：`cost_policy` 在 `app/` 内无任何导入点 |
| AP-08 | 未触碰：无默认预算、无降级等级、无替代模型、无配置字段、无账本写入、未接入调用链 |
| 未完成 | 日/月账本键读写、`service.py` 接入、`P1:JMR_COST:*` 审计行、降级执行 —— 全部属 AP-08 或授权范围外 |

---

## 1. 实际执行模型

**实际执行模型：Claude（Anthropic），通过 WorkBuddy 桌面端 Agent 运行。**

任务书「指定执行模型：HY4」**未被执行**。本报告不以 HY4 / Tencent Hunyuan 名义交付任何内容；任务书中「必须如实报告实际使用的模型，不得将指定模型冒充实际模型」一项按此执行。

该偏差不影响代码与测试结果的可复现性：全部验证均由 `jme/.venv/Scripts/python.exe`（CPython 3.13.14）在本机执行，命令与输出见 §8。

---

## 2. 权威规格依据及文件位置

| 依据 | 位置 | 本批次使用方式 |
|---|---|---|
| 架构设计 §5.2 预算、拦截与降级 | `docs/JarvisAI-2.0-P2-JMR-Architecture-Design.md:428-439` | 日/月预算、降级链、重试成本、调用审计均标注 `[新增·需批准]`；据此**只做判断不做执行** |
| 架构设计 §5.1 成本口径 | 同上 `:420-426` | `model_calls=1` 是编排层阶段计数占位，不是真实模型调用；模块内 `CostLedger.calls` 按同一语义注释 |
| 架构设计 §4 第 12 项 熔断 | 同上 `:408` | 复用 `CostGovernor.trip/reset_breaker` 语义，本模块只读上报，不改变熔断状态 |
| 架构设计 AP-08 | 同上 `:538` | 日/月维度与非零上限「须批准后写入配置」，本批次不写入 |
| 任务拆解 JMR-06 | `docs/JarvisAI-2.0-P2-JMR-Task-Breakdown.md:227-243` | 文件范围、零 DDL、默认不改 `cost_governor.py` / `budget.py` |
| Authority-Spec §9 唯一账本 | `docs/JarvisAI-2.0-Authority-Spec.md:139-143` | 唯一账本 `BudgetGuard.llm.spent_cny` + 同表 `p1.cost.*`；**不得建第二套账本** |
| 现行成本实现 | `jme/app/governance/cost_governor.py:105-234` | 检查顺序、`record` 字段名（`cost_cny`/`tokens`/`calls`）、熔断三方法 |
| 单价与精度口径 | `jme/app/services/llm/budget.py:29-46,80-105` | `tokens/1000*price_per_1k`；`round(x, 6)`；`>` 才拦截（等于放行） |
| 重试引擎 | `jme/app/jmr/scheduler.py:49-76,207-269` | `RetryPolicy` / `RetryDecision` / `NonRetryable` 拒绝码 |
| 安全分级 | `jme/app/jmr/sensitive.py:42-48,131-165,264` | `LEVEL_*` / `DECISION_*` / `requires_dual_authorization` |
| JMR 配置 | `jme/app/jmr/config.py:67-110` | 确认**无**日/月预算、降级、异常阈值字段 → 不得擅自新增 |

---

## 3. 开发前 Git HEAD 与工作区状态

```
HEAD:   bd3361b987d9865f853fc61dfc10a0819d757499
branch: main
```

工作区在任务开始时处于**大量未提交状态**：相对 `bd3361b` 已有 51 个文件修改、2 个删除，另有 `jme/app/governance/`、`jme/app/jmr/`（含本次两个目标文件）、`deliverables/reports/` 整体未跟踪。也就是说，本模块所在目录在当时**尚未纳入版本控制**，因此「修改前后」以**工作区文件 SHA256** 为准（§7），而非 git blob。

**任务期间发生的外部提交（非本 Agent 操作）**：`2d05c68 chore: checkpoint P2 JMR development progress and reports`，作者 `JarvisAI Developer <kailongmei@gmail.com>`，时间 `2026-11-16 09:25:44 +0800`。负责人已确认为其本人自查点提交，非异常。

> 本 Agent 全程**未执行** `git add` / `git commit` / `git stash` / `git reset` / `git checkout` / `git clean`。任务结束时 `git status --porcelain` 仅剩本批次两个文件的 `M` 标记，即全部差异都来自本批次代码修改。

---

## 4. 现有成本治理能力调查（只读）

### 4.1 `CostGovernor`（P1-C，`app/governance/cost_governor.py`）

- 检查顺序固定为：熔断 → 每分钟速率 → 任务预算 → 任务 Token → 任务调用次数 → 批次调用上限 → `BudgetGuard.check(expected_cost)` 硬拦截。
- 计数落在 `system_settings`：`p1.cost.task.{task_id}`、`p1.cost.batch.{run_id}`、`p1.cost.rate.{task_id}`、`p1.cost.breaker`。
- `record()` 用 `float` 做 read-modify-write 累加，并把实际花费转投 `BudgetGuard`（唯一账本）。
- 熔断三件套：`anomaly(reason)` 累加计数、达 `breaker_threshold` 自动 `tripped`；`trip()` 直接置位；`reset_breaker()` 人工清零。
- **已知缺陷（已登记，不在本批次修）**：`float` 累计、read-modify-write 非原子、`check` 与 `record` 分离。

### 4.2 `BudgetGuard`（`app/services/llm/budget.py`）

- 滚动 **30 天**窗口，键 `llm.spent_cny` / `llm.period_start`；`limit_cny > 0` 时 `spent + expected > limit` 抛 `BudgetExceededError`。
- **没有日 / 月维度**，也没有时区/自然日概念 —— 这是 JMR-06 要补的缺口，也是 AP-08 的核心争点。

### 4.3 配置现状

- `GovernanceConfig`（`app/governance/config.py:44-56`）：`task_budget_cny`、`task_token_limit`、`task_call_limit`、`batch_call_limit`、`rate_limit_per_minute` **默认全 0 = 不限**；`breaker_threshold=3`。
- `JMRConfig`（`app/jmr/config.py:67-80`）：只有 `expected_cost_cny=0.0` / `expected_tokens=0` / `model_calls_per_stage=1`，**没有任何日/月预算或降级字段**。

### 4.4 JMR 编排层现状

`app/jmr/service.py:161-172` 已做「阶段前 `enforce()` / 阶段后 `record()`」显式补偿，成本走 `CostGovernor`，异常不吞、走 `TaskRegistry.fail`。**本批次未改动该链路。**

### 4.5 边界判定

因此本模块的定位是：**在 `CostGovernor` 之外只做「算账 + 判断」，不接管「拦截 + 记账 + 熔断」**。凡是需要落盘、需要改组件、需要新增配置的能力，一律不做。

---

## 5. 新增功能及实现说明

### 5.1 成本计算（复用现有口径，不另立公式）

```python
compute_call_cost(input_tokens, output_tokens, price_in_per_1k_cny, price_out_per_1k_cny) -> CallCost
```

- 公式与 `BudgetGuard.estimate` 一致：`tokens / 1000 * price_per_1k`，输入、输出分别计费后求和。
- 金额全程 `decimal.Decimal`，`ROUND_HALF_UP` 量化到 **6 位**（对齐 `BudgetGuard.status()` 的 `round(x, 6)`）；浮点入参经 `str()` 转换，避免二进制尾差进入累加。
- **拒绝静默降级**：`None` → `CostInputError(kind="missing")`（不当作 0 成本）；负数 / NaN / Inf / 字符串乱码 / 布尔 → `kind="invalid"`。
- 精度差异已如实标注：本模块逐项量化后求和，`BudgetGuard` 直接对 float 求和，边界比较最多相差 1e-6 元；本模块的 Decimal 路径为权威值。

### 5.2 累计与重试

```python
accumulate(ledger, call, retry=False, model_calls=1) -> CostLedger     # 不可变，返回新对象
accumulate_many(ledger, calls, retry=False) -> CostLedger
```

- `CostLedger` 字段刻意对齐 `p1.cost.task.*` 的 `cost_cny` / `tokens` / `calls`，额外加 `retry_calls` 让重试成本可见。
- **重试不重置历史**：`accumulate` 只能在上一个 ledger 之上叠加，没有任何清零入口；`retry=True` 只多记一个 `retry_calls` 计数。
- 重试合法性完全交给 `scheduler.decide_retry`：`action != MANUAL_RETRY_ELIGIBLE` 直接 DENY，`task_id` 不一致直接 INVALID_INPUT，「给了 `retry_decision` 却没给历史 ledger」直接 HOLD（`retry_ledger_missing`）。安全拒绝码在 `scheduler` 侧已是 `NOT_RETRYABLE`，因此不可能被成本策略翻成 ALLOW。

### 5.3 日 / 月 / 任务预算

```python
evaluate_budget(dimension, budget_cny, spent_cny, call_cost_cny, unconfigured_reason) -> BudgetView
```

- `budget is None` → **UNCONFIGURED**，绝不当「无限预算」，也绝不放行。
- `spent is None` → **HOLD**（账本未知，无法证明还有余量），不当 0 处理。
- `projected = spent + 本次成本`；`projected > budget` → DENY（**等于放行**，与 `BudgetGuard.check` 的 `>` 语义一致）。
- `remaining = max(budget - spent, 0)`，永不为负；`usage_ratio = projected / budget`（budget=0 时为 None）。
- 日、月、任务三维各自独立判断，最终取**最严**状态。`task` 维度用「历史成本（含重试）+ 本次」比较，使重试无法绕过任务级累计。

### 5.4 成本异常

```python
evaluate_anomaly(call_cost_cny, max_single_call_cny, anomaly_count, anomaly_threshold) -> AnomalyView
```

- 与 `CostGovernor.anomaly` 同术语：单次成本超过 `max_single_call_cny` 记一次异常，并报告 `would_trip_breaker = count + 1 >= threshold`。
- **只报告不执行**：不写计数器、不 `trip()`、不 `reset_breaker()`。检出异常 → HOLD（交人工），不是自动熔断。

### 5.5 降级

- 只输出 `degrade_suggested: bool` + `degrade_pending_reason`。
- 阈值由调用方显式给（`degrade_threshold_ratio ∈ (0,1]`）；不给则 `degrade_threshold_unconfigured`，`degrade_suggested=False`。
- **不产生降级等级、不指定替代模型、不改调用参数**——权威规格没有定义降级等级与模型映射，按任务书 §6.3 保留待裁定。
- 降级只是建议：`degrade_suggested=True` 时状态仍可为 ALLOW（`test_degrade_suggested_only_when_threshold_reached` 锁定该语义）。

### 5.6 结构化决策

`CostPolicyDecision`（frozen dataclass）字段：`task_id / status / reason_codes / allow_continue / call_cost_cny / call_tokens / daily / monthly / anomaly / ledger_after / breaker_tripped / degrade_suggested / degrade_pending_reason / needs_manual / algorithm_version`。

- 状态枚举：`ALLOW / DENY / HOLD / UNCONFIGURED / INVALID_INPUT`。前三个沿用 `sensitive.py` 的 `DECISION_*` 词汇；后两个是任务书 §6.6 明确要求，与任何权威枚举不冲突。
- 优先级（最严胜出）：`INVALID_INPUT > DENY > HOLD > UNCONFIGURED > ALLOW`。
- `to_dict()` 只含数字、代码、`task_id`、`algorithm_version`，**不含**记忆正文、凭证、PII 分类；`Decimal` 一律转字符串，可直接 `json.dumps`（`test_decision_to_dict_is_json_serializable` 锁定）。

### 5.7 本批次修复的缺陷（重点）

**缺陷**：原实现先算成本、后过安全门。当成本输入缺失（缺单价或缺 Token）时函数**提前 return**，把已经能判定的安全结论丢掉了：

| 场景 | 修复前状态 | 修复后状态 |
|---|---|---|
| CREDENTIAL-DENY + 缺单价 | `HOLD / price_unconfigured` | `DENY / security_denied:CREDENTIAL_PRESENT + price_unconfigured` |
| CREDENTIAL-DENY + 缺 Token | `HOLD / cost_data_missing` | `DENY / security_denied:CREDENTIAL_PRESENT + cost_data_missing` |
| 熔断已触发 + 缺单价 | `HOLD / price_unconfigured` | `DENY / circuit_breaker_tripped + price_unconfigured` |
| 负单价 + CREDENTIAL-DENY | `INVALID_INPUT`（原因只留成本项） | `INVALID_INPUT`，**两条原因都保留** |

虽然 HOLD 也是 fail-closed（不会误放行），但审计面上「凭证拒绝」被记成「成本没配」，属于**证据失真**：后续人工/自动流程可能把它当成配置问题去补预算然后重试。修复方式是把求值顺序改为 **安全 → 熔断 → 重试 → 成本 → 预算 → 异常 → 降级**，并统一由 `_assemble()` 单一出口按最严状态合并、去重原因码；成本输入错误只影响「能否给出数字」，不再抹掉任何已得结论。

---

## 6. 修改文件清单

**仅两个文件（均在授权范围内），新增 0 个文件。**

| 路径 | 操作 | 行数变化 | 字节变化 |
|---|---|---|---|
| `jme/app/jmr/cost_policy.py` | 修改（安全优先级重构 + 文档） | 657 → 693 | 25,270 → 27,458 |
| `jme/tests/test_jmr_cost_policy.py` | 修改（新增 17 个用例） | 665 → 766 | 26,124 → 30,941 |
| `deliverables/reports/JarvisAI-2.0-P2-JMR-06-DEV-01-Report.md` | 新增（本报告） | — | — |

> 说明：任务开始时这两个代码文件已存在（上一轮未完成的同任务执行留下，见 `_jmr06_full*.log`）。本轮在其基础上完成缺陷修复与测试补强，未推翻重写，也未新建第二份实现。

---

## 7. 修改前后 SHA256

| 文件 | 修改前 | 修改后 |
|---|---|---|
| `app/jmr/cost_policy.py` | `1d11d9cba1cafb29fa9e58deffcf2676eb83837f487491a13ad4b050e43842c0` | `5bcc9c7a447fd6d6f21cf0909555e84c31b2ef6f021c8923c9ccebab9d43e5a4` |
| `tests/test_jmr_cost_policy.py` | `c5812d0973fb6615877692ffb5e8b1457d4a380a5226f0e5285942c4dfe7820d` | `61bc9506517a9c89fde3df67a1790e433631302782681b7bc28c55b8fa7af8cc` |

### 7.1 禁止修改文件的 SHA256 前后一致性（全部未变）

| 文件 | SHA256（前 = 后） |
|---|---|
| `app/governance/cost_governor.py` | `77a14ec346e3b08097f05f0cbabdf70d098012e0138206983bd9cd3ddd559914` |
| `app/services/llm/budget.py` | `462ca40171aff4dd9ef514aadabf1af16b36d5a5def1f4f71664ec0a5a27c9f5` |
| `app/governance/config.py` | `dd1e3279c5106b5538e642b083c67d46c7f13f4b8746cfe52187466b37ccc005` |
| `app/jmr/service.py` | `accfce9c440485b630ff849d83b36bbe169bd54b0a5ee94494fe10223a9a7a00` |
| `app/jmr/config.py` | `37715786b7d65d144280f8f3d349c8604aaa881c8686774f024e57b95633bb06` |
| `app/jmr/store.py` | `4162ceb929e281254cfb579418cda191c98fd27905a6f377e9a3c5e60dfd2d46` |
| `app/jmr/query.py` | `e84880780195781725969832bce7af4e8ce3e17386e8be6229a220c1cd136233` |
| `app/jmr/provenance.py` | `01c620f0680ea57aabe5046fc41e4efa115a179ace765f0e7c71bcc755d74acf` |
| `app/jmr/scheduler.py` | `0a155c5a7312c6e2bee69e0b0c1349764cd7566d1c4a4fd548312e06b6f96dc7` |
| `app/jmr/sensitive.py` | `c1aae6b1eaa826bc2a205e65dc55fd9a470ae0f5f239857ab837241d85ab8361` |
| `app/main.py` | `21fe5a48f7d5f0b5ca339a89f24fc6b83bc863ca39bed6f7437b091ae6bfb92f` |
| `app/container.py` | `1201b6d0ce25b625e4373105061c684ac675803d306281953c86ad12b73f9da1` |

未涉及：HTTP 路由、数据库 Schema / Migration、P0 Gate 及插件、P1 核心治理模块、生产配置与启动路径、`p1_tasks` 安装。

---

## 8. 测试命令及完整结果

### 8.1 门禁拒绝部分执行（如实记录，未绕过）

单独跑一个测试文件会被 P0 Gate 正确拒绝：

```
$ .venv/Scripts/python.exe -m pytest tests/test_jmr_cost_policy.py -q
[P0-03A GATE(plugin)] forced=True safety=0/27 remediation=0/40 total=95 filters=none collect_only=False ok=False
[P0-03A GATE(plugin)] FAIL 安全专项用例不足：收集 0，下限 27; 整改专项用例不足：0/40
[P0-03A GATE(plugin)] RESULT collected=95 executed=0 passed=0 failed=0 skipped=0 collect_only=False
! _pytest.outcomes.Exit: [P0-03A GATE(plugin)] FAIL ...
```

未使用 `--noconftest`、`-k`、`--deselect`、`--ignore`、`-o addopts=` 等手段规避；未修改门禁、未删改任何既有用例。全部验证改走统一入口 `scripts/run_tests.py`（全量收集）。

### 8.2 基线（本批次改代码之前）

```
$ .venv/Scripts/python.exe scripts/run_tests.py        # EXIT=1
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=822 filters=none collect_only=False ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE(plugin)] RESULT collected=822 executed=822 passed=819 failed=3 skipped=0 collect_only=False
3 failed, 819 passed, 1 warning in 124.79s (0:02:04)
```

### 8.3 改动后（最终）

```
$ .venv/Scripts/python.exe scripts/run_tests.py        # EXIT=1
[P0-03A GATE(plugin)] forced=True safety=27/27 remediation=40/40 total=839 filters=none collect_only=False ok=True
[P0-03A GATE] forced=True collected=27/27 critical=19/19 remediation=40/40 filters=none
[P0-03A GATE RESULT] collected=67 executed=67 passed=67 failed=0 skipped=0 collect_only=False
[P0-03A GATE(plugin)] RESULT collected=839 executed=839 passed=836 failed=3 skipped=0 collect_only=False
3 failed, 836 passed, 1 warning in 147.57s (0:02:27)
```

- 用例数 822 → 839（+17，全部来自本批次新增）；通过 819 → 836（+17）；失败数 **3 → 3，无新增失败**；跳过恒为 0。
- 采集确认：`tests/test_jmr_cost_policy.py: 112`（本批次前为 95）。

### 8.4 三个失败逐条定性（既有，非本批次引入）

| 用例 | 定性 | 证据 |
|---|---|---|
| `tests/test_jmr_detectors.py::test_std1_duplicate_threshold_is_effectively_applied` | 既有失败 | `JarvisAI-2.0-P2-JMR-02-CORE-REMEDIATION-01-Report.md:159`、`02-P0-REMEDIATION-01-Report.md:88` 已登记；`detectors.py` 本批次 SHA256 未变 |
| `tests/test_jmr_detectors.py::test_build_metadata_fixed_keys_and_extra` | 既有失败 | 同上 `:158` / `:87`；`provenance.py` 未改；属 JMR-04 U-7 待授权项 |
| `tests/test_jmr_security.py::test_std9_pause_then_resume_succeeds` | 既有失败 | 同上 `:160` / `:89`；断点续跑派生计数不一致，涉 `service.run` 写入语义，本批次未改 `service.py`（SHA256 一致） |

结论：**本批次没有引入任何新失败，也没有修复这三个失败**（不在授权文件范围内）。因此全量回归**不满足**任务拆解 JMR-06 验收标准第 5 项「`≥456 passed / 0 skipped`」中的「零失败」隐含要求，本报告不宣称全量回归通过。

---

## 9. P0 Gate 状态

| 指标 | 值 |
|---|---|
| 强制 | `forced=True`（无豁免路径） |
| 安全专项 | `27/27`（下限 27） |
| 整改专项 | `40/40`（下限 40） |
| conftest 层 | `collected=27/27 critical=19/19 remediation=40/40` |
| 过滤器 | `filters=none`（无 -k / -m / --deselect / --ignore / --noconftest） |
| 执行对账 | `collected=839 executed=839 passed=836 failed=3 skipped=0` |
| 结论 | **Gate 通过**（门禁只判定「安全专项集合完整且全部执行」，不判定业务用例全绿；3 个失败如实计入） |

AST 层：`扫描 160 个 .py；档1 命中 30（豁免后违规 0）；档2 已知风险 24`，新增的两个文件未命中任何违规项。

---

## 10. AP-08 边界验证

| 约束（任务书 §5） | 验证方式 | 结果 |
|---|---|---|
| 不开启 JMR 成本治理生产开关 | 未改 `GovernanceConfig` / `JMRConfig` / 环境变量 | ✅ 两文件 SHA256 未变 |
| 不写入非零生产预算 | 模块内**没有任何预算默认值**，全部作为必填/可选实参传入；`budget=None` → UNCONFIGURED | ✅ 代码 + 用例 |
| 不擅自增加 `JMRConfig` 字段 | `config.py` SHA256 未变；`JMRConfig` 仍无日/月/降级字段 | ✅ |
| 不擅自修改 `CostGovernor` | SHA256 未变 | ✅ |
| 不写 `system_settings` / 成本账本 | 模块内无 `sqlalchemy` / 无 session / 无 SQL；`test_no_database_access_during_evaluation` 把 `DatabaseManager.__init__` 打成断言 | ✅ |
| 不接入生产服务调用链 | `grep -rn "cost_policy" --include=*.py app/` 仅命中模块自身定义行；`app/jmr/__init__.py` 未导出 | ✅ 零导入点 |
| 判断结果不转化为实际调用/任务执行/外部操作 | 无网络、无线程、无模型客户端；`allow_continue` 只是布尔标记，不触发任何动作 | ✅ 用例 4 项 |

叠加验证：不安装 `p1_tasks`（未执行任何 schema 安装）、不访问生产库（全部用例纯内存合成数据）。

---

## 11. 安全治理兼容性

| 原则（任务书 §7） | 实现 | 用例 |
|---|---|---|
| CREDENTIAL 拒绝不能被成本降级放行 | `_security_gate` 见到 `LEVEL_CREDENTIAL` 或 `DECISION_DENY` → DENY，且该 DENY 在最严合并中不可被覆盖 | `test_credential_refusal_cannot_be_released_by_cost_policy` / `..._by_degrade` |
| SENSITIVE 未完成 U-02 双授权不能放行 | `requires_dual_authorization=True` 或 `DECISION_HOLD` → HOLD | `test_sensitive_without_dual_auth_is_hold_not_allow` |
| 提示注入拒绝不能通过重试绕过 | 注入拒绝 → `DECISION_DENY`；且该码在 `scheduler.NON_RETRYABLE_CODES` 内 → 重试判定为 `NOT_RETRYABLE` → 成本侧 DENY | `test_prompt_injection_refusal_cannot_be_retried_through_cost` |
| 熔断不能被预算重置/降级自动解除 | 熔断只作只读入参；模块内无 `trip` / `reset_breaker` 调用 | `test_breaker_cannot_be_released_by_budget_recovery` |
| 成本策略权限不高于安全治理 | 全部拒绝码经最严合并；安全门在求值链最前 | `test_security_deny_survives_missing_price` 等 4 个新用例 |

补充：`test_refusal_codes_are_never_retryable_for_cost_policy` 对 `NON_RETRYABLE_CODES` **全量参数化**，逐个验证「拒绝码 → 不可重试 → 成本侧非 ALLOW」。

---

## 12. 生产路径影响分析

| 维度 | 结论 | 依据 |
|---|---|---|
| 导入影响 | **零**。`app/` 下无任何模块 `import cost_policy`；`app/jmr/__init__.py` 未导出它 | `grep -rn "cost_policy" --include=*.py app/` 仅 1 行（自身 `def`） |
| 启动影响 | 零。`main.py` / `container.py` SHA256 未变；不参与应用装配 | 哈希一致 |
| 运行期影响 | 零。模块纯函数 + 不可变 dataclass，无 I/O、无全局可变状态、无后台线程 | `test_module_import_has_no_side_effects` / `test_no_threads_started_during_evaluation` |
| 数据库 | 零。无 DDL、无 session、无 `system_settings` 读写 | `test_no_database_access_during_evaluation` |
| 成本账本 | 零写入。`CostLedger` 是值对象，不落盘 | 代码 + 用例 |
| 依赖 | 仅依赖项目内 `scheduler` / `sensitive` 两个纯模块；`requirements.txt` 未变 | — |

---

## 13. 未完成事项

| # | 未完成项 | 原因 | 归属 |
|---|---|---|---|
| 1 | 日/月账本键（`p1.cost.daily.*` / `p1.cost.monthly.*`）读取与写入 | 需写 `system_settings`，属 AP-08 | AP-08 批准后 |
| 2 | `service.py` 接入（阶段前 `evaluate_cost_policy`、阶段后累计） | 授权范围外（禁止修改） | 后续集成批次 |
| 3 | `P1:JMR_COST:*` 逐次调用审计行 | 需 `AuditBus` 写入，属集成层 | 后续集成批次 |
| 4 | 降级链执行（高价→低价→离线） | 无权威等级/模型映射定义，任务书 §6.3 要求保留待裁定 | 待裁定 |
| 5 | 预算周期与时区规则（自然日 / UTC / 业务时区） | 权威规格未定义；不得把日期变化等同于账本重置 | 待批准 |
| 6 | 重试成本累计的权威数据源 | `p1.cost.task.*` 是唯一接近的账本，但无 `retry` 维度字段 | 待批准 |
| 7 | 三个既有失败用例 | 不在授权文件范围 | 各自所有者 |

已实现部分**不依赖**上述任何一项：调用方只要显式传入预算、已花金额、阈值与安全结论，即可获得完整判定。

---

## 14. 规格冲突与待批准事项

| ID | 事项 | 现状 | 需要的决定 |
|---|---|---|---|
| AP-08 | `CostGovernor` 日/月维度 + 非零上限 | 未批准，本批次零触碰 | 是否批准下沉到组件，或维持编排层同表键方案 |
| G-01 | 建议默认值（日 5.00 / 月 50.00 CNY、`task_budget 0.50`、`task_token_limit 20000`、`task_call_limit 20`、`rate 6/分`、`breaker_threshold 3`） | 仅存在于架构设计文档 `[需批准]` 标注中，**未写入任何配置** | 批准后由配置批次写入 |
| G-02 | 预算周期与时区 | 模块明确「由调用方给出对应周期的 spent」，不自行切日/切月 | 定义自然日边界归属（本地时区 vs UTC） |
| G-03 | 降级等级与替代模型 | 只输出「是否建议降级」，无等级、无模型名 | 定义降级链与降级后 Token 上限 |
| G-04 | 成本异常阈值 | 只接受显式传入 `max_single_call_cny` / `anomaly_threshold` | 是否与 `GovernanceConfig.breaker_threshold` 统一 |
| G-05 | 账本持久化字段与事务 | 本批次零 DDL；`CostGovernor` read-modify-write 非原子仍存在 | 是否补事务/原子自增 |
| G-06 | 重试累计权威数据源 | 以调用方传入的 `task_ledger` 为准，不猜库 | 是否在 `p1.cost.task.*` 增加 `retry_calls` |
| G-07 | 状态枚举扩充 | 新增 `UNCONFIGURED` / `INVALID_INPUT`，与 `sensitive.py` 的 `ALLOW/HOLD/DENY` 不冲突 | 是否统一纳入权威枚举表 |
| G-08 | 与 JMR-05 熔断键冲突风险 | 架构设计拟用 `p1.cost.breaker.jmr`，`CostGovernor` 现用 `p1.cost.breaker`；本批次不写任何熔断键 | 确认 JMR 熔断是共用全局键还是独立键 |

无「规格冲突导致无法实现」的项——所有冲突点都在**执行侧**（写账本、改配置、改组件），不在**判断侧**。

---

## 15. 后续集成依赖

1. **AP-08 批准** → 才能落地日/月键读写与默认上限。
2. **`service.py` 接入批次**（需单独授权修改 `service.py`）→ 在 `_enforce` 前调用 `evaluate_cost_policy`，拿 `ledger_after` 与 `CostGovernor.record` 的入参对齐。
3. **JMR-02 路由** → `GET /jmr/status` 暴露 `breaker_tripped` 与日/月用量快照（schema 由 JMR-02 负责）。
4. **G-03 降级定义** → 才能把 `degrade_suggested` 变成真实降级动作。
5. **JMR-05 熔断键裁定（G-08）** → 决定 `would_trip_breaker` 的落地位置。
6. **三个既有失败的处置** → 影响后续全量回归能否达到「零失败」。

---

## 16. 最终结论

**本批次交付：CONDITIONAL —— 离线判断能力完成，集成与执行能力按 AP-08 / 授权范围保持在关闭状态。不宣布 JMR-06 整体完成。**

成立的结论（有代码 + 用例 + 命令输出支撑）：

1. `jme/app/jmr/cost_policy.py` 是纯计算、离线、零副作用模块；成本公式复用 `BudgetGuard` 口径，金额用 `Decimal` 六位 HALF_UP，无浮点累计漂移。
2. 日 / 月 / 任务三级预算、剩余预算、超限判断、重试累计、异常识别、降级建议、结构化决策均已实现；**未配置一律 UNCONFIGURED，绝不解释为无限预算**。
3. 本批次修复了「安全拒绝被成本输入缺失降级为 HOLD」的缺陷，使 CREDENTIAL-DENY 与熔断 DENY 在任何输入缺失下都不失真。
4. 未修改任何禁止文件（12 个文件 SHA256 前后一致），未接入生产路径（`app/` 零导入点），未写账本、未开开关、未加配置字段。
5. 全量回归 **839 / 836 passed / 3 failed / 0 skipped**，失败数与基线相同，无新增失败；3 个失败已逐条定性为既有问题。
6. P0 Gate 强制生效且通过（`safety=27/27 remediation=40/40 forced=True filters=none`），未以任何方式绕过。

不成立的结论（明确否认）：

- ❌ 不能宣称「全量回归通过」——仍有 3 个既有失败。
- ❌ 不能宣称「JMR-06 完成」——日/月账本落地、审计行、服务接入、降级执行均未做，且多数受 AP-08 阻塞。
- ❌ 不能宣称「按 HY4 执行」——实际执行模型为 Claude。

**等待负责人下一步指令。本任务到此停止，未自动触发任何后续动作（未改 `CostGovernor` / `config.py` / `service.py` / `scheduler.py` / `sensitive.py`，未接入生产服务，未开启开关，未写账本，未设非零预算，未装 `p1_tasks`，未改 P0 Gate，未改数据库结构，未启动 JMR-03 / JMR-07 集成）。**

---

## 附录 A：可复现命令清单

```bash
# 环境
cd /d/JarvisAI/jme

# 全量回归（唯一被门禁接受的入口）
.venv/Scripts/python.exe scripts/run_tests.py

# 用例收集计数
.venv/Scripts/python.exe scripts/run_tests.py --collect-only -q

# 哈希核对（修改前后一致性）
.venv/Scripts/python.exe -c "import hashlib;[print(hashlib.sha256(open(f,'rb').read()).hexdigest(), f) for f in ['app/jmr/cost_policy.py','tests/test_jmr_cost_policy.py','app/governance/cost_governor.py','app/jmr/service.py','app/jmr/config.py','app/jmr/scheduler.py','app/jmr/sensitive.py','app/services/llm/budget.py']]"

# 生产路径零引用验证
grep -rn "cost_policy" --include=*.py app/
```

## 附录 B：新增用例清单（17 个，全部通过）

| 用例 | 覆盖点 |
|---|---|
| `test_security_deny_survives_missing_price` | 凭证拒绝 + 缺单价 → 仍 DENY，双原因保留 |
| `test_security_deny_survives_missing_token_data` | 凭证拒绝 + 缺 Token → 仍 DENY |
| `test_breaker_trip_survives_missing_cost_input` | 熔断 + 缺单价 → 仍 DENY |
| `test_invalid_cost_input_outranks_security_deny_but_keeps_both_reasons` | 非法输入最严，但安全原因不被吞 |
| `test_partial_decision_reports_no_invented_cost` | 无成本数字时不编造 0 |
| `test_policy_level_daily_budget_exceeded` | 日预算在策略层独立触发 DENY |
| `test_policy_level_monthly_boundary_equal_is_allowed` | 月末边界「等于放行」 |
| `test_decision_to_dict_is_json_serializable` | 审计输出可直接 JSON 序列化 |
| `test_anomaly_threshold_rejects_non_int_or_out_of_range`（7 参数） | 布尔 / 浮点 / 字符串 / 0 / 负数 / 超上限全部 INVALID |
| `test_accumulate_rejects_bad_model_calls` | `model_calls` 非法类型拒绝 |
| `test_precision_matches_hand_computed_decimal` | 6 位 HALF_UP 与手算一致，重复计算无漂移 |
