const { afterEach, beforeEach, describe, expect, it } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { migrate } = require('@/services/database/migrate');
const {
  BudgetGuard,
  BudgetExhaustedError,
  budgetLevelFor,
} = require('@/services/budget/budgetGuard');
const { SqliteBudgetLedger } = require('@/services/budget/sqliteBudgetLedger');
const {
  DEFAULT_BUDGET_CONFIG,
  parseBudgetConfig,
  validateBudgetConfig,
} = require('@/services/budget/budgetSettings');
const {
  SqliteCostCenterRepository,
} = require('@/services/cost/costCenterRepository');
const { NodeSqlDb } = require('./nodeSqlDb');

let directory;
let db;
let guard;
let nowMs;

const CNY_PRICE = {
  id: 'price_cny',
  modelId: 'mdl_1',
  timeBand: 'all_day',
  currency: 'CNY',
  inputPerMtok: 2,
  outputPerMtok: 8,
  cacheHitPerMtok: 1,
  effectiveFrom: 0,
  sourceType: 'manual',
  sourceNote: null,
  createdAt: 0,
};

function reserveInput() {
  return {
    providerId: null,
    providerName: 'DeepSeek 官方',
    modelId: null,
    modelName: '对话模型',
    apiModelId: 'test-chat-model',
    price: CNY_PRICE,
    fxRate: null,
    estimatedInputTokens: 64,
    maxOutputTokens: 512,
  };
}

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'jarvis-budget-settings-'));
  db = new NodeSqlDb(path.join(directory, 'budget.db'));
  await migrate(db);
  nowMs = new Date(2026, 10, 20, 12, 0, 0).getTime();
  guard = new BudgetGuard(new SqliteBudgetLedger(db), () => nowMs);
});

afterEach(async () => {
  await db.closeAsync();
  rmSync(directory, { force: true, recursive: true });
});

async function insertUsageAt(createdAt, costMicroCny) {
  await db.runAsync(
    `INSERT INTO api_usage_logs
      (id, created_at, period_id, ledger, entry_source, request_status,
       usage_source, provider_id, provider_name, model_id, model_name,
       api_model_id, input_tokens, output_tokens, original_currency,
       original_amount_micro, cost_micro_cny)
     VALUES (?, ?, 'bp_dev_once', 'dev', 'app', 'success', 'provider',
             NULL, 'P', NULL, 'M', 'm', 1, 1, 'CNY', ?, ?)`,
    [`u_${createdAt}_${Math.random()}`, createdAt, costMicroCny, costMicroCny],
  );
}

describe('预算配置校验（UI-POLISH-02）', () => {
  it('非法金额被拦截：0、负数、NaN、Infinity、超过上限', () => {
    for (const limitCny of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 100001]) {
      const result = validateBudgetConfig({
        limitCny,
        thresholds: [50, 80, 90],
        hardStopEnabled: true,
      });
      expect(result.ok).toBe(false);
    }
  });

  it('乱序、重复、越界的预警阈值被拦截', () => {
    for (const thresholds of [
      [80, 50, 90],
      [50, 50, 90],
      [0, 80, 90],
      [50, 80, 100],
      [50, 80],
      [50.5, 80, 90],
    ]) {
      const result = validateBudgetConfig({
        limitCny: 20,
        thresholds,
        hardStopEnabled: true,
      });
      expect(result.ok).toBe(false);
    }
  });

  it('合法输入转换为 micro CNY 整数并保留阈值', () => {
    const result = validateBudgetConfig({
      limitCny: 12.5,
      thresholds: [40, 70, 85],
      hardStopEnabled: false,
    });
    expect(result).toEqual({
      ok: true,
      config: {
        limitMicroCny: 12_500_000,
        thresholds: [40, 70, 85],
        hardStopEnabled: false,
      },
    });
  });

  it('损坏的存储值回落到默认配置，不会得到 0 元预算', () => {
    expect(parseBudgetConfig('{not json')).toEqual(DEFAULT_BUDGET_CONFIG);
    expect(parseBudgetConfig('{"limitMicroCny":0,"thresholds":[50,80,90]}')).toEqual(
      DEFAULT_BUDGET_CONFIG,
    );
    expect(parseBudgetConfig(null)).toEqual(DEFAULT_BUDGET_CONFIG);
  });
});

describe('预算配置持久化与守护联动', () => {
  it('保存后重启（新建守护）仍可读回，并同步预算周期上限', async () => {
    const config = {
      limitMicroCny: 5_000_000,
      thresholds: [40, 70, 85],
      hardStopEnabled: true,
    };
    await guard.saveConfig(config);

    const restarted = new BudgetGuard(new SqliteBudgetLedger(db), () => nowMs);
    expect(await restarted.config()).toEqual(config);
    const status = await restarted.status();
    expect(status.totalMicroCny).toBe(5_000_000);
    expect(status.thresholds).toEqual([40, 70, 85]);
  });

  it('自定义阈值参与等级判定，且与整数口径一致', () => {
    const total = 10_000_000;
    expect(budgetLevelFor(4_000_000, total, [40, 70, 85])).toBe('warn50');
    expect(budgetLevelFor(7_000_000, total, [40, 70, 85])).toBe('warn80');
    expect(budgetLevelFor(8_500_000, total, [40, 70, 85])).toBe('warn90');
    expect(budgetLevelFor(3_999_999, total, [40, 70, 85])).toBe('ok');
    expect(budgetLevelFor(10_000_000, total, [40, 70, 85])).toBe('exhausted');
  });

  it('硬停开启时超额预留被拒绝', async () => {
    await guard.saveConfig({
      limitMicroCny: 1000,
      thresholds: [50, 80, 90],
      hardStopEnabled: true,
    });
    await expect(guard.reserve(reserveInput())).rejects.toBeInstanceOf(
      BudgetExhaustedError,
    );
  });

  it('硬停关闭时超额预留仍被放行，状态里可见开关为关闭', async () => {
    await guard.saveConfig({
      limitMicroCny: 1000,
      thresholds: [50, 80, 90],
      hardStopEnabled: false,
    });
    const handle = await guard.reserve(reserveInput());
    expect(handle.reservedMicroCny).toBeGreaterThan(1000);
    const status = await guard.status();
    expect(status.hardStopEnabled).toBe(false);
  });
});

describe('成本趋势口径（90 条流水 vs 0 天）', () => {
  it('按日趋势不受时间范围与 50 条明细上限影响，只返回有流水的日', async () => {
    const DAY = 24 * 60 * 60 * 1000;
    await guard.status();
    await insertUsageAt(nowMs, 100);
    await insertUsageAt(nowMs - DAY, 200);
    await insertUsageAt(nowMs - 3 * DAY, 300);
    await insertUsageAt(nowMs - 40 * DAY, 400);
    for (let index = 0; index < 60; index += 1) {
      await insertUsageAt(nowMs - index, 1);
    }

    const repository = new SqliteCostCenterRepository(db);
    const snapshot = await repository.loadSnapshot({ range: 'today', nowMs });

    expect(snapshot.records.length).toBeLessThanOrEqual(50);
    expect(snapshot.total.requests).toBe(64);
    const trend = snapshot.dailyTrend;
    expect(trend.length).toBeGreaterThanOrEqual(3);
    expect(trend.every((point) => point.requests > 0)).toBe(true);
    const sumCost = trend.reduce((sum, point) => sum + point.costMicroCny, 0);
    expect(sumCost).toBe(100 + 200 + 300 + 60);
    expect(trend.reduce((sum, point) => sum + point.requests, 0)).toBe(63);
  });
});
