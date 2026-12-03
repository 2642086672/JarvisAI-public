import type { Id } from '@/types/jarvis-contracts';
import type { FxRate, PriceEntry } from '@/types/provider';
import { createId } from '@/utils/id';
import {
  DEFAULT_BUDGET_LIMIT_MICRO_CNY,
  DEFAULT_BUDGET_THRESHOLDS,
  type BudgetConfig,
  type BudgetThresholds,
} from './budgetSettings';
import {
  computeCostMicroCny,
  estimateReservationMicroCny,
  type TokenUsageForCost,
} from './costMath';
import {
  RESERVATION_TTL_MS,
  SqliteBudgetLedger,
} from './sqliteBudgetLedger';

/**
 * 全局 20 元测试预算守护（指令第九节）。
 *
 * - 总预算 20 CNY，50% / 80% / 90% 预警，100% 硬停止；
 * - 所有 Provider 共用同一预算；切换 Provider 不能绕过；
 * - 每次真实请求必须先预留（上限估算），结算按实际 usage 修正；
 * - 预留、请求、结算全程状态明确；并发 = 1（内部串行队列）；
 * - 不自动重试；手动重试 = 新请求 + 新预留；
 * - 预留过期 = 请求未完成，按预留上限入账（usage_source='reserved'），
 *   不允许静默归零。
 */

export const TEST_BUDGET_TOTAL_MICRO_CNY = DEFAULT_BUDGET_LIMIT_MICRO_CNY; // 20 CNY（默认值，用户可在成本页修改）

export type BudgetLevel = 'ok' | 'warn50' | 'warn80' | 'warn90' | 'exhausted';

export class BudgetExhaustedError extends Error {
  constructor(
    readonly level: BudgetLevel,
    readonly remainingMicroCny: number,
    readonly requiredMicroCny: number,
  ) {
    super(
      level === 'exhausted'
        ? '开发预算已用尽，禁止发起新的真实请求。'
        : `预算余量不足：剩余 ${formatMicroCny(remainingMicroCny)}，本次预估需要 ${formatMicroCny(requiredMicroCny)}。`,
    );
    this.name = 'BudgetExhaustedError';
  }
}

export class BudgetStateError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BudgetStateError';
  }
}

export function formatMicroCny(microCny: number): string {
  return `¥${(microCny / 1_000_000).toFixed(4)}`;
}

export interface BudgetStatus {
  totalMicroCny: number;
  usedMicroCny: number;
  reservedMicroCny: number;
  remainingMicroCny: number;
  level: BudgetLevel;
  thresholds: BudgetThresholds;
  hardStopEnabled: boolean;
}

export interface ReserveInput {
  /** T1.6：真实对话请求需把会话/模型上下文带入流水与预留。 */
  conversationId?: Id | null;
  providerId: Id | null;
  providerName: string;
  modelId: Id | null;
  modelName: string;
  apiModelId: string;
  price: PriceEntry;
  fxRate: FxRate | null;
  estimatedInputTokens: number;
  maxOutputTokens: number;
}

export interface ReservationHandle {
  id: Id;
  reservedMicroCny: number;
  periodId: Id;
}

export type SettleOutcomeUsage = TokenUsageForCost & {
  /** 供应商回归的 reasoning token 数（OpenAI completion_tokens_details）。 */
  reasoningTokens?: number;
};

export type SettleOutcome = {
  requestStatus: 'success' | 'failed' | 'aborted' | 'interrupted';
  /** T1.6：消息级流水关联。 */
  messageId?: Id | null;
  usage: SettleOutcomeUsage | null;
  usageSource: 'provider' | 'estimated';
  latencyMs: number | null;
  providerRequestId: string | null;
  note: string | null;
};

/**
 * thresholds 为 [第一档, 第二档, 第三档] 百分比，分别对应 warn50 / warn80 / warn90 槽位。
 * 使用整数乘法比较，避免浮点误差；默认 [50,80,90] 与原行为完全一致。
 */
export function budgetLevelFor(
  consumedMicroCny: number,
  totalMicroCny: number,
  thresholds: BudgetThresholds = DEFAULT_BUDGET_THRESHOLDS,
): BudgetLevel {
  if (totalMicroCny <= 0) {
    return 'exhausted';
  }
  if (consumedMicroCny >= totalMicroCny) {
    return 'exhausted';
  }
  if (consumedMicroCny * 100 >= totalMicroCny * thresholds[2]) {
    return 'warn90';
  }
  if (consumedMicroCny * 100 >= totalMicroCny * thresholds[1]) {
    return 'warn80';
  }
  if (consumedMicroCny * 100 >= totalMicroCny * thresholds[0]) {
    return 'warn50';
  }
  return 'ok';
}

export class BudgetGuard {
  /** 串行队列：预留→请求→结算同一时刻只有一条链路在写账本。 */
  private chain: Promise<unknown> = Promise.resolve();

  constructor(
    private readonly ledger: SqliteBudgetLedger,
    private readonly clock: () => number = Date.now,
  ) {}

  /** 所有账本操作经此排队，天然满足“并发限制为 1”。 */
  private enqueue<T>(task: () => Promise<T>): Promise<T> {
    const next = this.chain.then(task, task);
    this.chain = next.catch(() => undefined);
    return next;
  }

  async status(): Promise<BudgetStatus> {
    return this.enqueue(() => this.statusInternal());
  }

  /** 读取当前预算配置（上限、预警阈值、硬停开关）。 */
  async config(): Promise<BudgetConfig> {
    return this.enqueue(() => this.ledger.readBudgetConfig());
  }

  /** 保存预算配置。调用方须先通过 validateBudgetConfig；与预留/结算串行互斥。 */
  async saveConfig(config: BudgetConfig): Promise<void> {
    return this.enqueue(async () => {
      await this.ledger.ensureDevPeriod(config.limitMicroCny);
      await this.ledger.saveBudgetConfig(config);
    });
  }

  private async statusInternal(): Promise<BudgetStatus> {
    const now = this.clock();
    const period = await this.ledger.ensureDevPeriod(
      TEST_BUDGET_TOTAL_MICRO_CNY,
    );
    const [used, reserved] = await Promise.all([
      this.ledger.getUsedMicroCny(),
      this.ledger.getReservedMicroCny(now),
    ]);
    const config = await this.ledger.readBudgetConfig();
    const remaining = Math.max(period.total_micro_cny - used - reserved, 0);
    return {
      totalMicroCny: period.total_micro_cny,
      usedMicroCny: used,
      reservedMicroCny: reserved,
      remainingMicroCny: remaining,
      level: budgetLevelFor(
        used + reserved,
        period.total_micro_cny,
        config.thresholds,
      ),
      thresholds: config.thresholds,
      hardStopEnabled: config.hardStopEnabled,
    };
  }

  /** 请求前调用。返回预留句柄；预算不足时抛 BudgetExhaustedError。 */
  async reserve(input: ReserveInput): Promise<ReservationHandle> {
    return this.enqueue(async () => {
      if (input.price.inputPerMtok <= 0 && input.price.outputPerMtok <= 0) {
        // 价格未知（全 0）时不允许预留：真实消费不能按 0 成本放行。
        throw new BudgetStateError(
          '模型价格未配置（输入/输出价均为 0）；请先录入价格再发起真实请求。',
        );
      }
      const now = this.clock();
      const period = await this.ledger.ensureDevPeriod(
        TEST_BUDGET_TOTAL_MICRO_CNY,
      );
      const estimate = estimateReservationMicroCny(
        input.price,
        input.fxRate,
        input.estimatedInputTokens,
        input.maxOutputTokens,
      );

      const [used, reserved] = await Promise.all([
        this.ledger.getUsedMicroCny(),
        this.ledger.getReservedMicroCny(now),
      ]);
      const consumed = used + reserved;
      const config = await this.ledger.readBudgetConfig();
      const level = budgetLevelFor(
        consumed,
        period.total_micro_cny,
        config.thresholds,
      );
      const required = estimate.microCny;

      // 硬停关闭为用户显式选择：超额时仍允许请求，但会在状态卡明确提示。
      if (
        config.hardStopEnabled &&
        (level === 'exhausted' || consumed + required > period.total_micro_cny)
      ) {
        throw new BudgetExhaustedError(
          level,
          Math.max(period.total_micro_cny - consumed, 0),
          required,
        );
      }

      const reservationId = `resv_${now.toString(36)}_${Math.floor(
        Math.random() * 0xffff,
      )
        .toString(16)
        .padStart(4, '0')}`;
      await this.ledger.insertReservation({
        id: reservationId,
        period_id: period.id,
        ledger: 'dev',
        provider_id: input.providerId,
        provider_name: input.providerName,
        model_id: input.modelId,
        model_name: input.modelName,
        api_model_id: input.apiModelId,
        conversation_id: input.conversationId ?? null,
        price_id: input.price.id,
        time_band: 'all_day',
        price_currency: input.price.currency,
        input_price_per_mtok: input.price.inputPerMtok,
        cache_hit_price_per_mtok: input.price.cacheHitPerMtok ?? input.price.inputPerMtok,
        output_price_per_mtok: input.price.outputPerMtok,
        fx_usd_cny: estimate.fxRateUsed,
        reserved_micro_cny: required,
        input_tokens_estimated: Math.max(input.estimatedInputTokens, 0),
        max_output_tokens: input.maxOutputTokens,
        attempt_no: 1,
        created_at: now,
        expires_at: now + RESERVATION_TTL_MS,
      });

      return {
        id: reservationId,
        reservedMicroCny: required,
        periodId: period.id,
      };
    });
  }

  /**
   * 请求结束后调用（成功 / 失败 / 取消都必须调用，路径互斥）。
   * usage 为 null 时按估算入账（输入按预留估算值、输出按 0），
   * 绝不记 0 成本伪装。返回结算摘要供调用方展示。
   */
  async settle(
    handle: ReservationHandle,
    outcome: SettleOutcome,
  ): Promise<{
    costMicroCny: number;
    originalCurrency: 'CNY' | 'USD';
    originalAmountMicro: number;
    usageSource: SettleOutcome['usageSource'];
    requestStatus: SettleOutcome['requestStatus'];
  }> {
    return this.enqueue(async () => {
      const reservation = await this.ledger.getReservation(handle.id);
      if (reservation === null) {
        throw new BudgetStateError(
          '预算预留不存在或已过期回收，无法结算；请检查预留 TTL。',
        );
      }

      const price: PriceEntry = {
        id: reservation.price_id ?? reservation.id,
        modelId: reservation.model_id ?? '',
        timeBand: 'all_day',
        currency: reservation.price_currency === 'USD' ? 'USD' : 'CNY',
        inputPerMtok: reservation.input_price_per_mtok,
        outputPerMtok: reservation.output_price_per_mtok,
        cacheHitPerMtok: reservation.cache_hit_price_per_mtok,
        cacheWritePerMtok: null,
        effectiveFrom: reservation.created_at,
        sourceType: 'manual',
        sourceNote: null,
        priceSource: null,
        priceStatus: null,
        createdAt: reservation.created_at,
      };
      const fxRate: FxRate | null =
        reservation.fx_usd_cny !== null
          ? { rate: reservation.fx_usd_cny, source: 'reserved', updatedAt: 0 }
          : null;

      const usage: TokenUsageForCost =
        outcome.usage !== null
          ? {
              inputTokens: outcome.usage.inputTokens,
              cachedInputTokens: outcome.usage.cachedInputTokens,
              outputTokens: outcome.usage.outputTokens,
            }
          : {
              inputTokens: reservation.input_tokens_estimated,
              cachedInputTokens: 0,
              outputTokens: 0,
            };

      const cost = computeCostMicroCny(price, fxRate, usage);

      // 先删预留再写流水：两步之间泄漏会表现为短时余量回补，不会双扣。
      await this.ledger.deleteReservation(reservation.id);
      await this.ledger.insertUsageLog({
        id: createId('usage'),
        period_id: reservation.period_id,
        ledger: 'dev',
        request_status: outcome.requestStatus,
        // usageSource 显式区分官方 usage（provider）与本地估算（estimated）。
        usage_source: outcome.usageSource,
        provider_id: reservation.provider_id,
        provider_name: reservation.provider_name,
        model_id: reservation.model_id,
        model_name: reservation.model_name,
        api_model_id: reservation.api_model_id,
        conversation_id: reservation.conversation_id,
        message_id: outcome.messageId ?? null,
        input_tokens: usage.inputTokens,
        cached_input_tokens: usage.cachedInputTokens,
        output_tokens: usage.outputTokens,
        reasoning_tokens: outcome.usage?.reasoningTokens ?? 0,
        original_currency: cost.currency,
        original_amount_micro: cost.originalMicro,
        fx_usd_cny: cost.fxRateUsed,
        cost_micro_cny: cost.microCny,
        reserved_micro_cny: reservation.reserved_micro_cny,
        input_price_snapshot: price.inputPerMtok,
        cache_price_snapshot: price.cacheHitPerMtok,
        output_price_snapshot: price.outputPerMtok,
        provider_request_id: outcome.providerRequestId,
        latency_ms: outcome.latencyMs,
        note: outcome.note,
      });

      return {
        costMicroCny: cost.microCny,
        originalCurrency: cost.currency,
        originalAmountMicro: cost.originalMicro,
        usageSource: outcome.usageSource,
        requestStatus: outcome.requestStatus,
      };
    });
  }

  /** 启动/App 回前台时调用：过期预留按预留上限入账，不允许静默归零。 */
  async recoverExpiredReservations(): Promise<number> {
    return this.enqueue(async () => {
      const now = this.clock();
      const expired = await this.ledger.listExpiredReservations(now);
      for (const reservation of expired) {
        await this.ledger.deleteReservation(reservation.id);
        // USD 预留需反算原币种金额（预留值已是 CNY micro 上限）。
        const originalMicroUsd =
          reservation.price_currency === 'USD' && reservation.fx_usd_cny !== null
            ? Math.ceil(reservation.reserved_micro_cny / reservation.fx_usd_cny)
            : reservation.reserved_micro_cny;
        await this.ledger.insertUsageLog({
          id: createId('usage'),
          period_id: reservation.period_id,
          ledger: 'dev',
          request_status: 'interrupted',
          usage_source: 'reserved',
          provider_id: reservation.provider_id,
          provider_name: reservation.provider_name,
          model_id: reservation.model_id,
          model_name: reservation.model_name,
          api_model_id: reservation.api_model_id,
          conversation_id: reservation.conversation_id,
          message_id: null,
          input_tokens: 0,
          cached_input_tokens: 0,
          output_tokens: 0,
          reasoning_tokens: 0,
          original_currency:
            reservation.price_currency === 'USD' ? 'USD' : 'CNY',
          original_amount_micro: originalMicroUsd,
          fx_usd_cny: reservation.fx_usd_cny,
          cost_micro_cny: reservation.reserved_micro_cny,
          reserved_micro_cny: reservation.reserved_micro_cny,
          input_price_snapshot: reservation.input_price_per_mtok,
          cache_price_snapshot: reservation.cache_hit_price_per_mtok,
          output_price_snapshot: reservation.output_price_per_mtok,
          provider_request_id: null,
          latency_ms: null,
          note: '请求未完成：预留超时，按预留上限入账，待人工对账。',
        });
      }
      return expired.length;
    });
  }
}
