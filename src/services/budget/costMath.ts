import type { FxRate, PriceEntry } from '@/types/provider';

/**
 * 成本计算（纯函数）。
 *
 * 需要 FxRate 的是美元价格：无效或缺省汇率时抛 MissingFxRateError，
 * 不允许把外币成本当作 0 人民币成本放行（指令第九节 13）。
 *
 * 单价单位：原币种 / 百万 token；金额单位：micro（1 元 = 1,000,000 micro）。
 * 分子不引入浮点累积误差：tokens × per-Mtok 单价恰为 micro 级金额。
 */

export interface TokenUsageForCost {
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}

export class MissingFxRateError extends Error {
  constructor() {
    super('未配置有效的 USD→CNY 汇率，无法结算美元计价请求。');
    this.name = 'MissingFxRateError';
  }
}

export interface CostBreakdown {
  /** 请求计价使用的币种。 */
  currency: 'CNY' | 'USD';
  /** 原币种金额（micro 单位，向上取整）。 */
  originalMicro: number;
  /** 折算人民币金额（micro 单位，向上取整）。 */
  microCny: number;
  /** 本次使用的汇率；CNY 计价为 null。 */
  fxRateUsed: number | null;
}

function effectiveCachePrice(price: PriceEntry): number {
  // 未配置缓存价时按输入价入账，宁可高估不允许低估。
  return price.cacheHitPerMtok ?? price.inputPerMtok;
}

function tokensToMicro(price: PriceEntry, usage: TokenUsageForCost): number {
  const billedInput = Math.max(usage.inputTokens - usage.cachedInputTokens, 0);
  const cached = Math.min(usage.cachedInputTokens, usage.inputTokens);
  const cachePrice = effectiveCachePrice(price);
  const inputMicro = billedInput * price.inputPerMtok;
  const cachedMicro = cached * cachePrice;
  const outputMicro = usage.outputTokens * price.outputPerMtok;
  return Math.ceil(inputMicro + cachedMicro + outputMicro);
}

export function computeCostMicroCny(
  price: PriceEntry,
  fxRate: FxRate | null,
  usage: TokenUsageForCost,
): CostBreakdown {
  const originalMicro = tokensToMicro(price, usage);
  if (price.currency === 'CNY') {
    return {
      currency: 'CNY',
      originalMicro,
      microCny: originalMicro,
      fxRateUsed: null,
    };
  }
  if (fxRate === null || !Number.isFinite(fxRate.rate) || fxRate.rate <= 0) {
    throw new MissingFxRateError();
  }
  return {
    currency: 'USD',
    originalMicro,
    microCny: Math.ceil(originalMicro * fxRate.rate),
    fxRateUsed: fxRate.rate,
  };
}

/**
 * 预留金额估算：假设零缓存命中、输出按 maxOutputTokens 全额计费。
 * 该值是上限（用于门禁），不是结算值。
 */
export function estimateReservationMicroCny(
  price: PriceEntry,
  fxRate: FxRate | null,
  estimatedInputTokens: number,
  maxOutputTokens: number,
): CostBreakdown {
  return computeCostMicroCny(
    price,
    fxRate,
    {
      inputTokens: Math.max(estimatedInputTokens, 0),
      cachedInputTokens: 0,
      outputTokens: Math.max(maxOutputTokens, 0),
    },
  );
}
