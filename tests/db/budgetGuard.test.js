const { afterEach, beforeEach, describe, expect, it } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { migrate } = require('@/services/database/migrate');
const {
  BudgetGuard,
  BudgetExhaustedError,
  BudgetStateError,
  TEST_BUDGET_TOTAL_MICRO_CNY,
} = require('@/services/budget/budgetGuard');
const { MissingFxRateError } = require('@/services/budget/costMath');
const { SqliteBudgetLedger } = require('@/services/budget/sqliteBudgetLedger');
const { NodeSqlDb } = require('./nodeSqlDb');

let directory;
let db;
let ledger;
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

const USD_PRICE = {
  ...CNY_PRICE,
  id: 'price_usd',
  currency: 'USD',
  inputPerMtok: 0.27,
  outputPerMtok: 1.1,
  cacheHitPerMtok: null,
};

function reserveInput(overrides = {}) {
  return {
    // provider_id / model_id 为 NULL 才不触发外键；名称保留文本。
    providerId: null,
    providerName: 'DeepSeek 官方',
    modelId: null,
    modelName: '对话模型',
    apiModelId: 'test-chat-model',
    price: CNY_PRICE,
    fxRate: null,
    estimatedInputTokens: 64,
    maxOutputTokens: 512,
    ...overrides,
  };
}

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'jarvis-budget-'));
  db = new NodeSqlDb(path.join(directory, 'budget.db'));
  await migrate(db);
  ledger = new SqliteBudgetLedger(db);
  nowMs = 1000;
  guard = new BudgetGuard(ledger, () => nowMs);
});

afterEach(async () => {
  await db.closeAsync();
  rmSync(directory, { force: true, recursive: true });
});

async function insertUsage(costMicroCny) {
  await db.runAsync(
    `INSERT INTO api_usage_logs
      (id, created_at, period_id, ledger, entry_source, request_status,
       usage_source, provider_id, provider_name, model_id, model_name,
       api_model_id, input_tokens, output_tokens, original_currency,
       original_amount_micro, cost_micro_cny)
     VALUES (?, ?, 'bp_dev_once', 'dev', 'app', 'success', 'provider',
             NULL, 'P', NULL, 'M', 'm', 1, 1, 'CNY', ?, ?)`,
    [`u_${costMicroCny}_${Math.random()}`, Date.now(), costMicroCny, costMicroCny],
  );
}

describe('20 元全局预算门禁', () => {
  it('测试预算总量固定为 20 元', async () => {
    expect(TEST_BUDGET_TOTAL_MICRO_CNY).toBe(20_000_000);
    const status = await guard.status();
    expect(status.totalMicroCny).toBe(20_000_000);
    expect(status.level).toBe('ok');
    expect(status.remainingMicroCny).toBe(20_000_000);
  });

  it('预留占用余量；第二次预留能看到第一次的占用（并发=1）', async () => {
    const [first, second] = await Promise.all([
      guard.reserve(reserveInput()),
      guard.reserve(reserveInput()),
    ]);
    // (64*2 + 512*8) = 4224 micro 每次预留
    expect(first.reservedMicroCny).toBe(4224);
    expect(second.reservedMicroCny).toBe(4224);
    const status = await guard.status();
    // 串行队列保证第二个预留看到第一个（used+reserved=8448，而非两者同时看到 0）
    expect(status.reservedMicroCny).toBe(8448);
    expect(status.level).toBe('ok');
  });

  it('余量不足时拒绝预留且不发请求', async () => {
    await insertUsage(19_999_999);
    await expect(guard.reserve(reserveInput())).rejects.toThrow(
      BudgetExhaustedError,
    );
    const status = await guard.status();
    // 99.999% 仍属于 90% 区间（warn90）；只有 >=100% 才判 exhausted。
    expect(status.level).toBe('warn90');
  });

  it('exhausted 硬停止后不能通过换 Provider 绕过', async () => {
    await insertUsage(20_500_000);
    await expect(
      guard.reserve(reserveInput({ providerId: 'prv_other', providerName: '另一家' })),
    ).rejects.toThrow(BudgetExhaustedError);
  });

  it('价格未知（全 0）拒绝预留', async () => {
    await expect(
      guard.reserve(
        reserveInput({
          price: { ...CNY_PRICE, inputPerMtok: 0, outputPerMtok: 0, cacheHitPerMtok: null },
        }),
      ),
    ).rejects.toThrow(BudgetStateError);
  });

  it('USD 价格缺汇率拒绝；有汇率正常预留', async () => {
    await expect(guard.reserve(reserveInput({ price: USD_PRICE, fxRate: null }))).rejects.toThrow(
      MissingFxRateError,
    );
    const handle = await guard.reserve(
      reserveInput({
        price: USD_PRICE,
        fxRate: { rate: 7.2, source: 'manual', updatedAt: 0 },
      }),
    );
    expect(handle.reservedMicroCny).toBe(4184);
    // 581 micro USD × 7.2 = 4183.2 → ceil = 4184 micro CNY
    const logs = await db.getAllAsync('SELECT * FROM budget_reservations');
    expect(logs).toHaveLength(1);
    expect(Number(logs[0].fx_usd_cny)).toBeCloseTo(7.2);
  });
});

describe('预留 → 请求 → 结算状态一致性', () => {
  it('成功结算：预留删除、流水带官方 usage 与价格快照', async () => {
    const handle = await guard.reserve(reserveInput());
    await guard.settle(handle, {
      requestStatus: 'success',
      usage: {
        inputTokens: 12,
        cachedInputTokens: 4,
        outputTokens: 15,
        reasoningTokens: 2,
      },
      usageSource: 'provider',
      latencyMs: 411,
      providerRequestId: 'chatcmpl-1',
      note: '连接测试',
    });

    const reservations = await db.getAllAsync('SELECT * FROM budget_reservations');
    expect(reservations).toHaveLength(0);

    const logs = await db.getAllAsync('SELECT * FROM api_usage_logs');
    expect(logs).toHaveLength(1);
    const log = logs[0];
    expect(log.request_status).toBe('success');
    expect(log.usage_source).toBe('provider');
    expect(log.input_tokens).toBe(12);
    expect(log.output_tokens).toBe(15);
    expect(log.reasoning_tokens).toBe(2);
    expect(log.provider_request_id).toBe('chatcmpl-1');
    expect(log.input_price_per_mtok_snapshot).toBe(2);
    expect(log.output_price_per_mtok_snapshot).toBe(8);
    // 成本：(12-4)*2 + 4*1 + 15*8 = 16+4+120 = 140 micro
    expect(Number(log.cost_micro_cny)).toBe(140);
    // 结算后只占 used
    const status = await guard.status();
    expect(status.usedMicroCny).toBe(140);
    expect(status.reservedMicroCny).toBe(0);
  });

  it('usage 缺失时按估算入账并标记 estimated，不记 0 成本', async () => {
    const handle = await guard.reserve(reserveInput());
    await guard.settle(handle, {
      requestStatus: 'failed',
      usage: null,
      usageSource: 'estimated',
      latencyMs: null,
      providerRequestId: null,
      note: '连接测试失败：http',
    });
    const log = (await db.getAllAsync('SELECT * FROM api_usage_logs'))[0];
    expect(log.usage_source).toBe('estimated');
    expect(log.request_status).toBe('failed');
    // 输入按预留估算 64*2=128
    expect(Number(log.cost_micro_cny)).toBe(128);
  });

  it('重复结算被状态机拒绝（避免双扣）', async () => {
    const handle = await guard.reserve(reserveInput());
    await guard.settle(handle, {
      requestStatus: 'success',
      usage: null,
      usageSource: 'estimated',
      latencyMs: null,
      providerRequestId: null,
      note: null,
    });
    await expect(
      guard.settle(handle, {
        requestStatus: 'success',
        usage: null,
        usageSource: 'estimated',
        latencyMs: null,
        providerRequestId: null,
        note: null,
      }),
    ).rejects.toThrow(BudgetStateError);
  });

  it('过期预留回收为 reserved 流水，不静默归零', async () => {
    const handle = await guard.reserve(reserveInput());
    nowMs += 11 * 60 * 1000; // 越过 10 分钟 TTL
    const recovered = await guard.recoverExpiredReservations();
    expect(recovered).toBe(1);
    const log = (await db.getAllAsync('SELECT * FROM api_usage_logs'))[0];
    expect(log.request_status).toBe('interrupted');
    expect(log.usage_source).toBe('reserved');
    expect(Number(log.cost_micro_cny)).toBe(4224);
    const status = await guard.status();
    expect(status.reservedMicroCny).toBe(0);
    expect(handle.id.length).toBeGreaterThan(0);
  });
});

describe('不同来源的成本独立计数', () => {
  it('50% / 80% / 90% 预警按“已用 + 在途”计算', async () => {
    await insertUsage(10_000_000); // 50%
    let status = await guard.status();
    expect(status.level).toBe('warn50');

    await guard.reserve(reserveInput());
    status = await guard.status();
    expect(status.level).toBe('warn50'); // 10M + 4224 ≈ 50%

    await insertUsage(6_000_000); // 达 16M+，80%
    status = await guard.status();
    expect(status.level).toBe('warn80');

    await insertUsage(2_000_000); // 18M+，90%
    status = await guard.status();
    expect(status.level).toBe('warn90');
  });
});
