import { describe, expect, it } from '@jest/globals';

const {
  computeCostMicroCny,
  estimateReservationMicroCny,
  MissingFxRateError,
} = require('@/services/budget/costMath') as typeof import('@/services/budget/costMath');
const { budgetLevelFor } = require('@/services/budget/budgetGuard') as typeof import('@/services/budget/budgetGuard');
const { maskKey } = require('@/services/security/apiKeyStore') as typeof import('@/services/security/apiKeyStore');

import type { PriceEntry } from '@/types/provider';

const CNY_PRICE: PriceEntry = {
  id: 'price_cny',
  modelId: 'mdl_1',
  timeBand: 'all_day',
  currency: 'CNY',
  inputPerMtok: 2, // ¥2 / Mtok
  outputPerMtok: 8,
  cacheHitPerMtok: 1,
  cacheWritePerMtok: null,
  effectiveFrom: 0,
  sourceType: 'manual',
  sourceNote: null,
  priceSource: null,
  priceStatus: null,
  createdAt: 0,
};

const USD_PRICE: PriceEntry = {
  ...CNY_PRICE,
  id: 'price_usd',
  currency: 'USD',
  inputPerMtok: 0.27,
  outputPerMtok: 1.1,
  cacheHitPerMtok: null,
};

describe('成本计算', () => {
  it('CNY 价格：tokens × 单价即为 micro 金额', () => {
    const cost = computeCostMicroCny(CNY_PRICE, null, {
      inputTokens: 1_000_000,
      cachedInputTokens: 0,
      outputTokens: 500_000,
    });
    expect(cost.currency).toBe('CNY');
    // 1M * 2 + 0.5M * 8 = 6 元 = 6，000，000 micro
    expect(cost.microCny).toBe(6_000_000);
    expect(cost.originalMicro).toBe(6_000_000);
    expect(cost.fxRateUsed).toBeNull();
  });

  it('缓存 token 按缓存价计费', () => {
    const cost = computeCostMicroCny(CNY_PRICE, null, {
      inputTokens: 1_000_000,
      cachedInputTokens: 400_000,
      outputTokens: 0,
    });
    // 600k * 2 + 400k * 1 = 1.6 元
    expect(cost.originalMicro).toBe(1_600_000);
  });

  it('未配置缓存价时按输入价保守计费', () => {
    const price = { ...CNY_PRICE, cacheHitPerMtok: null };
    const cost = computeCostMicroCny(price, null, {
      inputTokens: 100,
      cachedInputTokens: 100,
      outputTokens: 0,
    });
    expect(cost.originalMicro).toBe(200);
  });

  it('USD 价格必须提供有效汇率，缺失时拒绝', () => {
    expect(() =>
      computeCostMicroCny(USD_PRICE, null, {
        inputTokens: 1_000_000,
        cachedInputTokens: 0,
        outputTokens: 0,
      }),
    ).toThrow(MissingFxRateError);

    const cost = computeCostMicroCny(
      USD_PRICE,
      { rate: 7.2, source: 'manual', updatedAt: 0 },
      {
        inputTokens: 1_000_000,
        cachedInputTokens: 0,
        outputTokens: 0,
      },
    );
    expect(cost.currency).toBe('USD');
    // 1M * 0.27 USD = 0.27 USD = 270,000 micro → ×7.2 = 1,944,000 micro CNY
    expect(cost.originalMicro).toBe(270_000);
    expect(cost.microCny).toBe(1_944_000);
    expect(cost.fxRateUsed).toBe(7.2);
  });

  it('无效汇率（<=0）视为未配置', () => {
    expect(() =>
      computeCostMicroCny(
        USD_PRICE,
        { rate: 0, source: 'manual', updatedAt: 0 },
        { inputTokens: 10, cachedInputTokens: 0, outputTokens: 0 },
      ),
    ).toThrow(MissingFxRateError);
  });

  it('预留估算按零缓存、输出打满计算', () => {
    const estimate = estimateReservationMicroCny(CNY_PRICE, null, 64, 512);
    expect(estimate.originalMicro).toBe(64 * 2 + 512 * 8);
  });
});

describe('预算水位判定', () => {
  it('50% / 80% / 90% / 100% 阈值', () => {
    expect(budgetLevelFor(0, 20_000_000)).toBe('ok');
    expect(budgetLevelFor(10_000_000, 20_000_000)).toBe('warn50');
    expect(budgetLevelFor(16_000_000, 20_000_000)).toBe('warn80');
    expect(budgetLevelFor(18_000_000, 20_000_000)).toBe('warn90');
    expect(budgetLevelFor(20_000_000, 20_000_000)).toBe('exhausted');
    expect(budgetLevelFor(21_000_000, 20_000_000)).toBe('exhausted');
  });

  it('总预算 <=0 直接判定耗尽（防御分支）', () => {
    expect(budgetLevelFor(0, 0)).toBe('exhausted');
  });
});

describe('密钥脱敏（成本日志路径防御）', () => {
  it('maskKey 输出不含完整密钥', () => {
    const key = 'sk-test-abcdef123456';
    const masked = maskKey(key);
    expect(masked).not.toBe(key);
    expect(masked.startsWith('sk-t')).toBe(true);
  });
});
