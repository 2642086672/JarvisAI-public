# COST-UI-01 成本中心真实数据接入报告

- 任务：`JARVIS-CORE-FINISH-01` / COST-UI-01
- 日期：2026-11-18
- 执行模型：DeepSeek V4.1 Flash 1017
- Provider：`opencode-go`（模型 ID `deepseek-v4.1-flash`）
- 结论：**PASS**（真机显示真实金额、流水与 20 元开发预算；无演示数据）

---

## 1. 目标与边界

把已有真实成本账本接入 iOS 成本 Tab：

- 数据源是本机 App SQLite，不是 JME 后端或前端估算；
- 不新增表、不迁移、不加字段；
- 不修改预算、不写流水、不绕过 `CostGovernor`/`BudgetGuard`；
- 没有数据的维度显示“暂无数据/未配置”，不显示虚假 0 元。

## 2. 真实数据源

### 2.1 `api_usage_logs`

过滤：

```sql
entry_source = 'app'
AND voided_at IS NULL
AND ledger = 'dev'
```

字段映射：

| 数据库字段 | 页面字段 |
|---|---|
| `created_at` | 时间 |
| `message_id`（缺失时 `id`） | 请求 ID |
| `provider_name` | Provider |
| `model_name` | 模型 |
| `input_tokens` | 输入 Token |
| `output_tokens` | 输出 Token |
| `input_tokens + output_tokens` | 总 Token |
| `cost_micro_cny` | 实际成本（micro CNY → CNY） |
| `usage_source` | 成本来源 |
| `request_status` | 请求状态 |

### 2.2 `budget_periods`

```sql
SELECT id, total_micro_cny
FROM budget_periods
WHERE ledger = 'dev' AND period_key = 'once'
LIMIT 1
```

开发预算真实读取，当前种子值 **20 CNY**（`20_000_000` micro CNY）。页面不修改该值。

### 2.3 `budget_reservations`

用于把“在途预留”纳入已用/剩余/百分比：

- 已用 = 全部 dev app 流水成本；
- 在途预留 = `period_id` 为 dev 周期且未过期的预留；
- 剩余 = `max(total - used - reserved, 0)`；
- 百分比 = `(used + reserved) / total`；
- 治理阈值与 `BudgetGuard` 一致：`ok / warn50 / warn80 / warn90 / exhausted`。

## 3. 页面结构

成本 Tab 四个分段：

1. **总览**：今日成本、本月累计、今日/本月请求数、输入/输出 Token、开发预算、已用、剩余、使用百分比、治理状态、预算预警、硬停止。
2. **流水**：今日/本月/全部筛选；最近 50 条；请求 ID、Provider、模型、Token、成本、来源、状态、时间。
3. **预算**：开发预算 20 元真实读取；日预算/月预算/单次调用预算明确“未配置”（本地账本无这些维度）；预算剩余/状态；JMR 日/月预算状态卡。
4. **治理**：当前级别、已用+在途预留、预算总额、进度条、硬停止/预警横幅、异常流水（失败、中断、`reserved` 等）、模型降级说明（当前不存在降级链，不虚构）。

金额统一按 CNY 展示；micro CNY 转换为元，保留可读精度。

## 4. 无数据/未配置行为

| 场景 | 页面行为 |
|---|---|
| 无任何 app 流水 | 今日/本月显示“暂无数据”，请求/Token 显示“暂无数据” |
| 无 dev 预算周期 | 预算总额、已用、剩余、百分比显示“未配置”，治理级别“无法判定” |
| 有预算但无流水 | 预算真实显示；已用 `¥0.00` 标注为真实读取结果 |
| JMR 日/月预算为 0 | 显示“未配置”，不按调用金额推算 |
| 后端/JMR 未连接 | 显示“未连接/暂无数据”，不伪造状态 |

## 5. 安全与治理

- 页面只读：不创建预算周期、不修改预算、不写流水、不清理预留；
- 不提供“恢复演示数据/清空”入口；
- 不使用 `createDemoCostSummary()`；
- `tests/unit/costScreen.test.tsx` 已改为断言真实页面，并确认旧演示金额、Token、模型名不再出现；
- 生产预算未修改，20 元开发预算门禁保持；
- 未启用 JMR 自动调度或自动执行。

## 6. JMR 成本状态卡

治理页新增只读卡，调用 `GET /api/v1/jmr/status`：

- 治理运行态；
- 日预算（0 → 未配置）；
- 日成本；
- 月预算（0 → 未配置）；
- 月成本；
- 熔断状态；
- 自动执行授权（当前 `false`）。

JME 未启用、Token 缺失或 JMR 不可用时显示“JMR 未连接或 JME 未启用；未显示任何推测预算”。

## 7. 测试

```powershell
npx jest --runInBand tests/unit/costCenter.test.ts tests/unit/costCenterScreen.test.tsx tests/unit/costScreen.test.tsx
```

结果：**3 suites / 22 tests PASS**（其中成本中心专用 20 个，页面回归 2 个）。

覆盖：

- 今日/本月边界与聚合；
- 最近 50 条限制与时间筛选；
- Provider/模型/Token/成本/来源/状态映射；
- 开发预算真实读取；
- 日/月/单次预算“未配置”；
- 治理级别（ok/warn50/warn80/warn90/exhausted）；
- 硬停止仅在 exhausted；
- 异常流水；
- 无数据/未配置/错误重试；
- 旧演示数据完全消失。

全量：前端 `517 passed / 4 skipped`；`tsc --noEmit` 0 错误。

## 8. 真机验收

设备：iPhone 14 Pro / iOS 27.0.1 / Expo Go 58.0.8。

用户确认：成本 Tab 显示真实调用成本、真实流水、20 元开发预算；页面正常打开，无演示金额。

未采集具体金额截图，因此本报告不记录任何未经核对的数字。

## 9. 已知限制（B 类）

1. 今日/本月边界按设备本地时区计算。
2. 只展示最近 50 条流水、最近 20 条异常记录，无分页。
3. 日/月/单次预算在本地账本无数据源，固定“未配置”，不做推算。
4. `BudgetGuard` 内部已用查询未排除 manual/voided；页面只统计 app 且未作废流水。当前无手动登记 UI，理论差异未发生。
5. JMR 状态卡读取 `/jmr/status`，不展示 JMR 自身流水明细。
6. 没有模型降级链；达到阈值只预警/硬停止，不自动切换模型。

## 10. 变更文件

新增：

- `src/services/cost/costCenterRepository.ts`
- `src/services/cost/costCenterMath.ts`
- `src/services/cost/costCenterProvider.ts`
- `src/services/cost/jmrCostStatus.ts`
- `tests/unit/costCenter.test.ts`
- `tests/unit/costCenterScreen.test.tsx`

修改：

- `src/types/cost.ts`
- `src/stores/costStore.ts`
- `app/(tabs)/budget.tsx`
- `tests/unit/costScreen.test.tsx`

未修改数据库 schema/迁移、预算配置、`src/services/budget/**`。
