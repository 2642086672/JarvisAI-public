import type {
  ChatEngine,
  ChatEngineRunInput,
  ChatEngineRunResult,
  ChatPreflightResult,
  ChatSelectionInfo,
} from '@/services/ai/chatEngine';
import type { BudgetStatus } from '@/services/budget/budgetGuard';
import type { ReasoningEffort } from '@/types/chat';
import type { ToolCallTrace } from '@/types/tools';

/**
 * 测试用 ChatEngine：不触网、不碰数据库，按固定分片回调 delta。
 * 预算/结算逻辑由 RealChatEngine 的专项测试覆盖，这里只验证 Store/UI 接线。
 */

export const TEST_SELECTION: ChatSelectionInfo = {
  providerId: 'prv_test',
  providerName: '测试 Provider',
  serviceType: 'pay_as_you_go',
  modelId: 'mdl_test',
  modelName: '测试模型',
  apiModelId: 'test-model',
  currency: 'CNY',
  inputPerMtok: 1,
  outputPerMtok: 2,
};

export const TEST_BUDGET: BudgetStatus = {
  totalMicroCny: 20_000_000,
  usedMicroCny: 0,
  reservedMicroCny: 0,
  remainingMicroCny: 20_000_000,
  level: 'ok',
  thresholds: [50, 80, 90],
  hardStopEnabled: true,
};

export const FAKE_REPLY_TEXT = '测试模型回复：好的，这是流式内容。';

export interface FakeEngineOptions {
  chunks?: readonly string[];
  chunkDelayMs?: number;
  fail?: {
    phase: 'http' | 'network' | 'timeout' | 'aborted' | 'stream_parse' | 'budget';
    message: string;
    httpStatus?: number | null;
    providerCode?: string | null;
  };
  preflightFail?: {
    reason: 'no_provider' | 'no_model' | 'no_api_key' | 'price_missing' | 'fx_missing' | 'budget';
    message: string;
  };
  /** AGENT-TOOLS-01：按顺序回放的工具轨迹事件。 */
  toolEvents?: readonly ToolCallTrace[];
}

export interface FakeChatEngine extends ChatEngine {
  runCalls: number;
  preflightCalls: number;
  lastHistoryLength: number;
  lastReasoningEffort: ReasoningEffort | undefined;
  /** AGENT-TOOLS-01：最近一次 run 是否开启联网。 */
  lastWebSearchEnabled: boolean | undefined;
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function createFakeChatEngine(
  options: FakeEngineOptions = {},
): FakeChatEngine {
  const content = (options.chunks ?? [FAKE_REPLY_TEXT]).join('');
  const chunks =
    options.chunks ??
    [
      content.slice(0, Math.ceil(content.length / 2)),
      content.slice(Math.ceil(content.length / 2)),
    ];
  const chunkDelayMs = options.chunkDelayMs ?? 5;

  const engine: FakeChatEngine = {
    runCalls: 0,
    preflightCalls: 0,
    lastHistoryLength: 0,
    lastReasoningEffort: undefined,
    lastWebSearchEnabled: undefined,

    async preflight(): Promise<ChatPreflightResult> {
      engine.preflightCalls += 1;
      if (options.preflightFail !== undefined) {
        return {
          ok: false,
          reason: options.preflightFail.reason,
          message: options.preflightFail.message,
        };
      }
      return { ok: true, selection: TEST_SELECTION, budget: TEST_BUDGET };
    },

    async run(input: ChatEngineRunInput): Promise<ChatEngineRunResult> {
      engine.runCalls += 1;
      engine.lastHistoryLength = input.history.length;
      engine.lastReasoningEffort = input.reasoningEffort;
      engine.lastWebSearchEnabled = input.webSearchEnabled;
      for (const trace of options.toolEvents ?? []) {
        input.onToolEvent?.(trace);
      }
      for (const chunk of chunks) {
        if (input.signal.aborted) {
          return {
            ok: false,
            phase: 'aborted',
            message: '请求已取消。',
            httpStatus: null,
            providerCode: null,
            settledCostMicroCny: 1,
            selection: TEST_SELECTION,
            toolTraces: [],
          };
        }
        await delay(chunkDelayMs);
        input.onDelta(chunk);
      }

      if (options.fail !== undefined) {
        return {
          ok: false,
          phase: options.fail.phase,
          message: options.fail.message,
          httpStatus: options.fail.httpStatus ?? null,
          providerCode: options.fail.providerCode ?? null,
          settledCostMicroCny: 12,
          selection: TEST_SELECTION,
          toolTraces: [],
        };
      }

      return {
        ok: true,
        content,
        usage: {
          inputTokens: 12,
          outputTokens: 8,
          cachedInputTokens: 0,
          reasoningTokens: 0,
        },
        usageSource: 'provider',
        costMicroCny: 20,
        providerRequestId: 'req-fake-1',
        finishReason: 'stop',
        latencyMs: 12,
        selection: TEST_SELECTION,
        toolTraces: [],
      };
    },
  };

  return engine;
}
