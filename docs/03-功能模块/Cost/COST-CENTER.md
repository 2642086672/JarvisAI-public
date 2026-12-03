# 成本中心

> 基线：2026-11-17，HEAD `71311ed`。
> 本文区分三套成本口径：**App 真实请求预算**、**JME LLM 预算**、**JMR-06 离线成本策略**。它们**没有统一**。
> 相关：[`AI-MODEL-ARCHITECTURE.md`](../Provider/AI-MODEL-ARCHITECTURE.md)、[`DATABASE-DESIGN.md`](../../02-技术规范/DATABASE-DESIGN.md)、[`KNOWN-ISSUES.md`](../../04-开发记录/问题台账/KNOWN-ISSUES.md)

---

## 1. 设计目标

1. 每次真实模型请求前有预算门禁，不足不静默放行。
2. 请求前预留、请求后按真实 usage 结算；无 usage 时估算并标注。
3. 失败/取消也结算，不伪装 0 成本。
4. 所有 Provider 共用预算，切换 Provider 不能绕过。
5. 金额用 micro-CNY 整数，避免浮点误差。
6. 价格来自数据库，可追溯、可版本化。
7. 用户能看到真实花费（**当前未完成**）。

---

## 2. 当前实际实现

### 2.1 App 真实请求预算（已实现）

| 项 | 值 |
|---|---|
| 预算总额 | **20 CNY**（`20_000_000` micro） |
| 账本 | `dev` 一次性（`bp_dev_once`） |
| 阈值 | 50% / 80% / 90% / 100% |
| 100% | 硬停，不可解除 |
| 90% | 仍可请求，但提示“仅剩确认后请求” |
| 并发 | 内部串行队列，账本写入并发 1 |
| 预留 TTL | 10 分钟（`RESERVATION_TTL_MS`） |
| 结算 | 成功/失败/取消都写 `api_usage_logs` |
| usage 缺失 | 本地估算，`usage_source='estimated'` |
| 预留过期 | 按预留上限入账 `usage_source='reserved'` |
| 币种 | CNY 直接；USD 需有效汇率，`ceil` 到 micro-CNY |

代码：`src/services/budget/budgetGuard.ts`、`sqliteBudgetLedger.ts`、`costMath.ts`。

### 2.2 App 成本展示（未实现）

| 位置 | 当前 |
|---|---|
| 成本 Tab | 明确“功能未接入”，不显示金额/预算/Token/请求数/趋势/流水 |
| Provider 管理页 | 顶部显示真实预算状态（已用/预留/剩余/总额） |
| 流水明细页 `ledger.tsx` | 占位，无入口 |
| 会话/消息 | 不显示单次成本 |

原因（来自 iOS-REMEDIATION-01 T02）：

- 没有已批准的真实成本读取接口；
- JMR-06 未接客户端；
- AP-08（CostGovernor 日/月维度）未批准；
- `/api/v1/p1/status` 的 `cost` 属于未启用的 P1 治理，不是普通 API 统计。

### 2.3 JME LLM 预算（另一套）

| 项 | 值 |
|---|---|
| 位置 | `jme/app/services/llm/budget.py` |
| 存储 | `system_settings.llm.spent_cny` / `llm.period_start` |
| 周期 | 滚动 30 天 |
| 默认上限 | `JME_LLM_BUDGET_CNY=0`（不限） |
| 用途 | JME 抽取/反思的 LLM 调用 |
| 当前 | 后端未配置 LLM Key，`llm_budget_cny=0.0`；实际抽取为 local |

### 2.4 JMR-06 离线成本策略（第三套）

| 项 | 值 |
|---|---|
| 位置 | `jme/app/jmr/cost_policy.py` |
| 性质 | 纯计算、离线、零副作用 |
| 能力 | 单次/累计/重试成本、日/月/任务预算、剩余、超限、降级建议、异常、结构化决策 |
| 测试 | 112 用例 |
| 接入 | **未接** `service.py` / `CostGovernor` / HTTP；AP-08 未批 |
| 状态 | CONDITIONAL |

---

## 3. 数据结构

### 3.1 App 表

| 表 | 作用 |
|---|---|
| `budget_periods` | 周期：dev `once`；runtime `YYYY-MM`（01–12） |
| `budget_reservations` | 在途预留：上限、价格快照、过期时间 |
| `api_usage_logs` | 流水：provider/model/tokens/金额/usage_source/request_status |
| `budget_overrides` | 80% 临时解除（预留，未用） |

### 3.2 金额字段

- `cost_micro_cny`：人民币 micro（1 元 = 1,000,000）。
- `original_amount_micro`：原币种 micro。
- `fx_usd_cny`：USD→CNY 汇率。
- `input_price_per_mtok` / `output_price_per_mtok`：每百万 token 原币种单价。
- 价格快照：`input_price_snapshot` / `cache_price_snapshot` / `output_price_snapshot`。

### 3.3 状态

- `request_status`：success / failed / aborted / interrupted。
- `usage_source`：provider / estimated / reserved / manual / none。
- `entry_source`：app / manual。
- `voided_at`：手动登记作废（当前无 UI）。

---

## 4. 费用公式

```text
billedInput = max(inputTokens - cachedInputTokens, 0)
cached      = min(cachedInputTokens, inputTokens)
cachePrice  = cacheHitPrice ?? inputPrice        // 缺失按输入价，宁高估

originalMicro = ceil(
  billedInput * inputPrice
  + cached * cachePrice
  + outputTokens * outputPrice
)

CNY: microCny = originalMicro
USD: microCny = ceil(originalMicro * fxRate)     // fx 必须 > 0
```

预留：`estimatedInputTokens + maxOutputTokens` 全额，零缓存命中。

---

## 5. 已完成 / 未完成

### 已完成

- 20 元预算、阈值、硬停。
- 预留 → 结算 → 流水。
- 失败/取消/过期预留结算。
- usage 缺失估算。
- 价格快照、USD 汇率、micro-CNY。
- Provider 页真实预算状态。
- 预算/费用/并发测试。
- JME LLM 预算（独立）。
- JMR-06 离线策略（独立）。

### 未完成

- 成本 Tab 真实数据。
- 流水明细 UI。
- 单次请求成本展示。
- 日/月维度、降级执行、重试成本上限（AP-08）。
- 三套账统一。
- 手动登记 UI / 作废 UI。
- runtime 月度账本启用。
- 预算 override UI（80% 解除）。
- 真机成本累计验证（iOS-TEST-01 G-2 NOT_TESTED）。

---

## 6. 已知风险

| 风险 | 级别 | 说明 |
|---|---|---|
| 三套成本账口径不一致 | 中 | App 20 元、JME 30 天、JMR-06 日/月；用户/开发易混淆 |
| 成本页空白被误认为 0 花费 | 中 | 页面明确“未接入”，但仍可能误解 |
| 价格/汇率错误 | 中 | 用户录入或第三方同步；汇率无 UI |
| 预留过期按上限入账 | 中 | 保守但不精确；需人工对账 |
| USD 汇率无 UI | 中 | seed 7.2；变化需改库 |
| 缓存价缺失按输入价 | 低 | 宁高估，不低估 |
| 成本账非原子 | 中 | JMR 编排层 `enforce`/`record` 分离；P1 已知风险 |
| 生产未验证 | 中 | 未接真实 provider 账单对账 |

---

## 7. 后续方向（未授权）

1. 先定义“唯一成本口径”：App 真实请求、JME LLM、JMR 任务分别归哪本账。
2. 批准 AP-08 后，接日/月维度与降级策略；不要先做 UI。
3. 成本 Tab 接已批准的真实读取接口；显示“provider usage / estimated / reserved”来源。
4. 单次请求成本显示（message 级）。
5. 汇率设置页。
6. 手动登记/作废 UI。
7. 与 provider 账单对账（离线）。

---

*成本事实以 `src/services/budget/*`、`jme/app/jmr/cost_policy.py`、`jme/app/services/llm/budget.py` 为准。*
