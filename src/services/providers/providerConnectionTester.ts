import type { ProviderRepository } from '@/services/repositories/contracts';
import type { BudgetGuard, ReservationHandle } from '@/services/budget/budgetGuard';
import { BudgetExhaustedError } from '@/services/budget/budgetGuard';
import { BudgetStateError } from '@/services/budget/budgetGuard';
import { MissingFxRateError } from '@/services/budget/costMath';
import type { FxRate, ModelConfig, PriceEntry, ProviderConfig } from '@/types/provider';
import type { SecureKeyStore } from '@/services/security/apiKeyStore';
import { logger } from '@/utils/logger';
import {
  OpenAICompatibleAdapter,
  ProviderRequestError,
  type AdapterCallOptions,
} from './openAICompatibleAdapter';
import {
  preflightConnection,
  validateProviderConfig,
} from './providerValidator';

/**
 * 连接测试编排（指令第八节流程）。
 *
 * 顺序：配置完整性 → API Key 存在 → HTTPS（HTTP 需显式放行）→ 模型 →
 * 价格 → 预算预留 → 一次极短真实请求（max_output ≤ 512）→ 解析 usage →
 * 结算真实或估算成本 → 写健康状态与成本流水（流水由 BudgetGuard.Settle 写入）。
 *
 * 不自动重试，不自动连续调用；真实请求仅在 UI 明确触发时发起一次。
 */

export const CONNECTION_TEST_MAX_OUTPUT_TOKENS = 512;
/** 连接测试的超时略短于聊天：测试请求极小。 */
export const CONNECTION_TEST_TIMEOUT_MS = 30_000;
/** 预留的输入 token 估算：极短提示 + 系统开销余量。 */
const CONNECTION_TEST_INPUT_TOKEN_ESTIMATE = 64;

export type TestFailurePhase =
  | 'preflight'
  | 'invalid'
  | 'http'
  | 'network'
  | 'timeout'
  | 'aborted'
  | 'parse'
  | 'budget';

export type ConnectionTestResult =
  | {
      ok: true;
      latencyMs: number;
      content: string;
      usage: {
        inputTokens: number;
        outputTokens: number;
        cachedInputTokens: number;
        reasoningTokens: number;
      } | null;
      usageSource: 'provider' | 'estimated';
      costMicroCny: number;
      providerRequestId: string | null;
    }
  | {
      ok: false;
      field: string | null;
      phase: TestFailurePhase;
      httpStatus: number | null;
      providerCode: string | null;
      message: string;
    };

export interface ConnectionTestDeps {
  provider: ProviderConfig;
  model: ModelConfig;
  price: PriceEntry | null;
  fxRate: FxRate | null;
  keyStore: SecureKeyStore;
  budget: BudgetGuard;
  providerRepo: Pick<ProviderRepository, 'recordProviderHealth'>;
  adapter?: Pick<OpenAICompatibleAdapter, 'chatCompletion'>;
  now?: () => number;
}

function preflightResult(
  field: string,
  message: string,
): ConnectionTestResult {
  return {
    ok: false,
    field,
    phase: 'preflight',
    httpStatus: null,
    providerCode: null,
    message,
  };
}

export async function testProviderConnection(
  deps: ConnectionTestDeps,
): Promise<ConnectionTestResult> {
  const { provider, model, price, keyStore, budget, providerRepo } = deps;
  const adapter = deps.adapter ?? new OpenAICompatibleAdapter();

  // 1. 配置完整性
  const issues = validateProviderConfig(provider);
  if (issues.length > 0) {
    const [first] = issues;
    if (first === undefined) {
      return preflightResult('name', 'Provider 配置缺少必要项。');
    }
    return preflightResult(first.field, first.message);
  }

  // 2. API Key 是否存在（读取失败按未配置处理，不输出密钥内容）
  let hasKey = false;
  try {
    hasKey = await keyStore.hasApiKey(provider.id);
  } catch (error) {
    logger.error('API Key 读取失败（SecureStore）', error);
    return preflightResult(
      'apiKey',
      '读取 API Key 失败（SecureStore 不可用），未发起网络请求。',
    );
  }

  // 3-5. HTTPS / 模型 / 价格
  const preflight = preflightConnection({
    hasName: true,
    hasBaseUrl: provider.baseUrl.trim().length > 0,
    hasChatPath: provider.chatCompletionsPath.trim().length > 0,
    hasModelId: model.apiModelId.trim().length > 0,
    hasKeySaved: hasKey,
    baseUrlIsHttps: provider.baseUrl.startsWith('https://'),
    allowInsecureHttp: provider.allowInsecureHttp,
    hasPrice: price !== null,
  });
  if (!preflight.ok) {
    return preflightResult(preflight.field, preflight.message);
  }

  // 6. 预算预留（20 元全局硬顶，50/80/90 预警）
  let reservation: ReservationHandle;
  try {
    reservation = await budget.reserve({
      providerId: provider.id,
      providerName: provider.name,
      modelId: model.id,
      modelName: model.displayName,
      apiModelId: model.apiModelId,
      price: price as PriceEntry,
      fxRate: deps.fxRate,
      estimatedInputTokens: CONNECTION_TEST_INPUT_TOKEN_ESTIMATE,
      maxOutputTokens: Math.min(
        model.maxOutputTokens,
        CONNECTION_TEST_MAX_OUTPUT_TOKENS,
      ),
    });
  } catch (error) {
    if (error instanceof BudgetExhaustedError) {
      return {
        ok: false,
        field: 'budget',
        phase: 'budget',
        httpStatus: null,
        providerCode: null,
        message: error.message,
      };
    }
    if (error instanceof BudgetStateError) {
      return {
        ok: false,
        field: 'price',
        phase: 'budget',
        httpStatus: null,
        providerCode: null,
        message: error.message,
      };
    }
    if (error instanceof MissingFxRateError) {
      return {
        ok: false,
        field: 'fx',
        phase: 'budget',
        httpStatus: null,
        providerCode: null,
        message: error.message,
      };
    }
    throw error;
  }

  // 7-8. 一次极短的真实请求（不重试）
  const callOptions: AdapterCallOptions = {
    timeoutMs: CONNECTION_TEST_TIMEOUT_MS,
  };
  try {
    const bearerKey = (await keyStore.readApiKey(provider.id)) ?? '';
    const result = await adapter.chatCompletion(
      {
        baseUrl: provider.baseUrl,
        chatCompletionsPath: provider.chatCompletionsPath,
        extraHeaders: {},
      },
      { bearerKey },
      {
        apiModelId: model.apiModelId,
        messages: [{ role: 'user', content: '连接测试：请直接回复 OK。' }],
        maxOutputTokens: CONNECTION_TEST_MAX_OUTPUT_TOKENS,
        // 测试请求固定省略 temperature：不影响连通性判定。
        temperature: null,
        maxTokensField:
          model.maxTokensField === 'max_completion_tokens'
            ? 'max_completion_tokens'
            : 'max_tokens',
      },
      callOptions,
    );

    // 9-10. usage 与真实/估算成本结算
    const settleSummary = await budget.settle(reservation, {
      requestStatus: 'success',
      usage: result.usage,
      usageSource: result.usage === null ? 'estimated' : 'provider',
      latencyMs: result.latencyMs,
      providerRequestId: result.providerRequestId,
      note: '连接测试',
    });

    // 11. 健康状态落库
    await providerRepo.recordProviderHealth(provider.id, {
      status: 'ok',
      checkedAt: Date.now(),
      latencyMs: result.latencyMs,
      errorCode: null,
    });

    return {
      ok: true,
      latencyMs: result.latencyMs,
      content: result.content,
      usage:
        result.usage === null
          ? null
          : {
              inputTokens: result.usage.inputTokens,
              outputTokens: result.usage.outputTokens,
              cachedInputTokens: result.usage.cachedInputTokens,
              reasoningTokens: result.usage.reasoningTokens,
            },
      usageSource: settleSummary.usageSource,
      costMicroCny: settleSummary.costMicroCny,
      providerRequestId: result.providerRequestId,
    };
  } catch (error) {
    const detail = normalizeRequestError(error);
    // 失败路径同样必须结算：按估算入账，不把未完成请求当 0 成本。
    await safeSettle(budget, reservation, detail);
    await providerRepo
      .recordProviderHealth(provider.id, {
        status: 'failed',
        checkedAt: Date.now(),
        latencyMs: null,
        errorCode: detail.providerCode ?? detail.phase,
      })
      .catch((error) => {
        logger.error('健康状态写入失败', error);
      });
    return {
      ok: false,
      field: null,
      phase: detail.phase,
      httpStatus: detail.httpStatus,
      providerCode: detail.providerCode,
      message: detail.message,
    };
  }
}

interface RequestFailureDetail {
  phase: TestFailurePhase;
  httpStatus: number | null;
  providerCode: string | null;
  message: string;
}

function normalizeRequestError(error: unknown): RequestFailureDetail {
  if (error instanceof ProviderRequestError) {
    return {
      phase: error.phase,
      httpStatus: error.httpStatus,
      providerCode: error.providerCode,
      message: error.message,
    };
  }
  return {
    phase: 'network',
    httpStatus: null,
    providerCode: null,
    message: error instanceof Error ? error.message : '未知网络错误。',
  };
}

async function safeSettle(
  budget: BudgetGuard,
  reservation: ReservationHandle,
  detail: RequestFailureDetail,
): Promise<void> {
  try {
    await budget.settle(reservation, {
      requestStatus: detail.phase === 'aborted' ? 'aborted' : 'failed',
      usage: null,
      usageSource: 'estimated',
      latencyMs: null,
      providerRequestId: null,
      note: `连接测试失败：${detail.phase}`,
    });
  } catch (error) {
    logger.error('连接测试失败路径结算异常', error);
  }
}
