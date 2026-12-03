# JarvisAI — 成本与预算

## 1. 两本账

| 账本 | budget_type | period_key | 额度 |
|---|---|---|---:|
| 开发 | `dev` | `once` | 200 元 |
| 运行 | `runtime` | `2026-11` 形式，每月一行 | 100 元 |

两本账各自有 `budget_periods` 行，各自统计，互不抵扣。每笔 `api_usage_logs.usage_type` 决定记入哪本。

OpenCode / 编辑器直连产生的费用 App 看不到。用户在成本中心手动登记（`usage_type='manual_import'`），或在导入账单时批量写入。UI 必须区分显示「App 自动记录」与「手动登记」，不得混算成同一数字。

## 2. 费用计算

```ts
// src/services/budget/cost.ts
export interface PriceRow {
  input_price: number;        // 每 1M token，币种见 currency
  output_price: number;
  cache_read_price: number | null;
  currency: 'CNY' | 'USD';
}

export interface CostInput {
  inputTokens: number;
  outputTokens: number;
  cachedTokens: number;
  price: PriceRow;
  fxUsdCny: number;           // 汇率快照
}

export interface CostResult {
  amountCny: number;
  breakdown: { input: number; output: number; cache: number };
}

export function computeCost(i: CostInput): CostResult {
  const { inputTokens, outputTokens, cachedTokens, price, fxUsdCny } = i;
  // 缓存命中部分按缓存价，未命中部分按普通输入价，两者不重叠
  const billableInput = Math.max(0, inputTokens - cachedTokens);
  const cachePrice = price.cache_read_price ?? price.input_price;

  const rawInput  = (billableInput / 1_000_000) * price.input_price;
  const rawCache  = (cachedTokens  / 1_000_000) * cachePrice;
  const rawOutput = (outputTokens  / 1_000_000) * price.output_price;

  const fx = price.currency === 'USD' ? fxUsdCny : 1;
  return {
    amountCny: (rawInput + rawCache + rawOutput) * fx,
    breakdown: { input: rawInput * fx, output: rawOutput * fx, cache: rawCache * fx },
  };
}

// 保留 6 位小数入库，展示时保留 2 位。避免浮点累积误差导致余额漂移
export const roundCost = (v: number) => Math.round(v * 1e6) / 1e6;
```

汇率 `fx.usd_cny` 存在 `app_settings`，默认 7.2，用户可改。每笔流水写入当时的 `fx_rate` 快照，历史金额不随汇率变动而改写。

## 3. 预算检查与原子预留

### 3.1 状态计算

```sql
-- 某账本已花金额（含在途预留）
SELECT
  (SELECT COALESCE(SUM(COALESCE(actual_cost, estimated_cost)), 0)
     FROM api_usage_logs
    WHERE usage_type = :type AND created_at >= :start
      AND (:end IS NULL OR created_at < :end)
      AND request_status IN ('success','failed')) +
  (SELECT COALESCE(SUM(amount), 0)
     FROM budget_reservations
    WHERE period_id = :periodId AND expires_at > :now)
  AS spent;
```

在途预留算进已花，否则并发请求会各自看到充足余额同时放行。

### 3.2 预留

```ts
// src/services/budget/reserve.ts
export async function reserve(
  db: SQLiteDatabase,
  periodId: string,
  type: 'dev' | 'runtime',
  amount: number,
  modelPk: string,
  timeoutMs: number
): Promise<{ ok: true; reservationId: string } | { ok: false; reason: 'BUDGET' | 'DISABLED'; spent: number; total: number }> {
  // IMMEDIATE 事务拿写锁，读-判-写在锁内完成，杜绝并发穿透
  return db.withExclusiveTransactionAsync(async (txn) => {
    const p = await txn.getFirstAsync<BudgetPeriod>(
      'SELECT * FROM budget_periods WHERE id = ? AND enabled = 1', periodId);
    if (!p) return { ok: false, reason: 'DISABLED', spent: 0, total: 0 };

    const { spent } = await txn.getFirstAsync<{ spent: number }>(
      `SELECT
        (SELECT COALESCE(SUM(COALESCE(actual_cost, estimated_cost)),0) FROM api_usage_logs
          WHERE usage_type = ? AND created_at >= ? AND request_status IN ('success','failed'))
        + (SELECT COALESCE(SUM(amount),0) FROM budget_reservations
          WHERE period_id = ? AND expires_at > ?) AS spent`,
      [type, p.period_start, p.id, Date.now() / 1000]
    ).then(r => r ?? { spent: 0 });

    if (spent + amount > p.total_budget * p.hard_cap_ratio) {
      return { ok: false, reason: 'BUDGET', spent, total: p.total_budget };
    }

    const id = uuid();
    await txn.runAsync(
      `INSERT INTO budget_reservations (id, period_id, amount, model_pk, created_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
      [id, periodId, amount, modelPk, Date.now() / 1000, Date.now() / 1000 + timeoutMs / 1000 + 15]
    );
    return { ok: true, reservationId: id };
  });
}
```

`withExclusiveTransactionAsync` 是串行队列，10 个并发请求排队判预算，不会同时读到同一个 spent。这是 P4 验收项「并发 10 请求不越预算」的实现依据。

### 3.3 结算

请求结束（成功 / 失败 / 中止）必走 `settle`，用 `try/finally` 保证：

```ts
export async function settle(
  db: SQLiteDatabase,
  reservationId: string,
  log: UsageLogInput
): Promise<void> {
  await db.withExclusiveTransactionAsync(async (txn) => {
    await txn.runAsync(
      `INSERT INTO api_usage_logs
       (id, provider_id, model_pk, message_id, usage_type, input_tokens, output_tokens,
        cached_tokens, estimated_cost, actual_cost, currency, fx_rate, request_status,
        is_estimated, latency_ms, created_at)
       VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      [uuid(), log.providerId, log.modelPk, log.messageId, log.usageType,
       log.inputTokens, log.outputTokens, log.cachedTokens,
       log.estimatedCost, log.actualCost ?? null, log.currency, log.fxRate,
       log.status, log.isEstimated ? 1 : 0, log.latencyMs, Date.now() / 1000]
    );
    await txn.runAsync('DELETE FROM budget_reservations WHERE id = ?', [reservationId]);
  });
}
```

失败请求：服务商可能仍计费（例如已产出部分 token 后断开）。有 usage 就按 usage 记 `actual_cost`，无 usage 且请求已发出则按预估记 `estimated_cost`，`request_status='failed'`，UI 标注「可能计费，请与服务商账单核对」。

## 4. 预警阈值

| 比例 | 状态 | 行为 |
|---|---|---|
| < 50% | 正常 | 无 |
| ≥ 50% | 提示 | 首页与成本中心显示黄色提示条 |
| ≥ 80% | 限制 | 自动路由禁止选 `role_tag` 含 `reasoning`/`review` 的模型；手动模式仍允许，但弹确认 |
| ≥ 90% | 严格 | 仅允许用户显式确认的请求；每条请求单独确认 |
| ≥ 100% | 停止 | 拒绝新请求，返回 `BUDGET_EXHAUSTED` |

手动解除：设置页「临时解除限制」，选择解除时长（本次 / 1 小时 / 本周期）。解除时展示：已花金额、剩余金额、按当前模型单价预估的可用次数。解除记录写入 `app_settings` 的 `budget.override.<period_id>`，含解除时间、到期时间、当时余额。

## 5. 请求前拦截顺序

```
1. 取价（无价 → PRICE_NOT_FOUND，中止，提示补价格）
2. 估算成本（prompt token + maxOutputTokens）
3. 读预算状态
   - 100% → BUDGET_EXHAUSTED
   - 90% → 需确认
   - 80% → 检查模型 role_tag 是否受限
4. 原子预留
   - 失败 → BUDGET_EXHAUSTED（附 spent / total）
5. 发请求
6. finally 结算 + 释放预留
```

估算成本高于剩余预算时，尝试把 `maxOutputTokens` 降到「剩余预算能买到的量」再判一次；仍不够则拒绝。不允许把 `maxOutputTokens` 降到低于 256（会产出截断回答，浪费钱）。

## 6. 统计口径

成本中心展示的数字必须说明来源：

| 指标 | 口径 |
|---|---|
| 今日消费 | `created_at` 落在设备本地时区今日 00:00 之后 |
| 本月消费 | 当前 `budget_periods.period_key` 对应的区间 |
| 开发消费 | `usage_type='dev'` + `manual_import` |
| 运行消费 | `usage_type='runtime'` |
| 单模型消费 | 按 `model_pk` 聚合 |
| 趋势 | 按天聚合，缺失日补 0 |

估算与实测分开统计：`is_estimated=1` 的部分在页面单独一行显示「其中估算 ¥X.XX」。服务商账单核对周期建议每月一次，差异写进 `api_usage_logs` 的备注（V2 加 `reconcile_note` 字段）。

## 7. 已知偏差

- 预估用字符数估 token，中文误差约 ±20%。预留按最坏情况（满 `maxOutputTokens`），实际结算通常远低于预留，表现为「在途金额偏高」而非超支。这是有意选择的方向。
- 汇率手工维护，不接汇率 API（避免多一个外部依赖和一个 Key）。
- 服务商的缓存计价规则不统一，`cache_read_price` 需用户按文档填写，留空则按普通输入价计。
