import { afterEach, describe, expect, it } from '@jest/globals';
import { RealChatEngine, type ChatEngineDeps } from '@/services/ai/chatEngine';
import { BudgetGuard } from '@/services/budget/budgetGuard';
import { SqliteBudgetLedger } from '@/services/budget/sqliteBudgetLedger';
import { migrate } from '@/services/database/migrate';
import { SecureKeyStore } from '@/services/security/apiKeyStore';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import { SqliteChatRepository } from '@/services/repositories/sqliteChatRepository';
import { ProviderRequestError } from '@/services/providers/openAICompatibleAdapter';
import { NodeSqlDb } from '../db/nodeSqlDb';
import type { ChatMessage } from '@/types/chat';
import type { PriceEntry } from '@/types/provider';

/**
 * RealChatEngine 全链路测试（mock adapter，不发真实请求）。
 * 验证：预留→流式→结算 的账本一致性、错误映射、usage 估算、上下文构造。
 */

class MemoryBackend {
  storage = new Map<string, string>();
  async getItemAsync(key: string): Promise<string | null> {
    return this.storage.get(key) ?? null;
  }
  async setItemAsync(key: string, value: string): Promise<void> {
    this.storage.set(key, value);
  }
  async deleteItemAsync(key: string): Promise<void> {
    this.storage.delete(key);
  }
}

interface AdapterCall {
  messages: readonly { role: string; content: string }[];
  maxOutputTokens: number;
  stream: boolean;
  reasoningEffort?: 'low' | 'medium' | 'high';
}

interface Harness {
  db: NodeSqlDb;
  repo: SqliteProviderRepository;
  providerId: string;
  modelId: string;
  engine: RealChatEngine;
  ledger: SqliteBudgetLedger;
  budget: BudgetGuard;
  keyBackend: MemoryBackend;
  calls: AdapterCall[];
}

function userMessage(content: string): ChatMessage {
  return {
    id: 'msg_u1',
    conversationId: 'conv_1',
    role: 'user',
    content,
    status: 'done',
    isMock: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

async function createHarness(options?: {
  withKey?: boolean;
  price?: Partial<PriceEntry> | null;
  streamImpl?: (
    call: AdapterCall,
    onDelta: (chunk: string) => void,
    signal: AbortSignal,
  ) => Promise<{
    content: string;
    usage: {
      inputTokens: number;
      outputTokens: number;
      cachedInputTokens: number;
      reasoningTokens: number;
    } | null;
    providerRequestId: string | null;
    finishReason: string | null;
    latencyMs: number;
  }>;
}): Promise<Harness> {
  const db = new NodeSqlDb(':memory:');
  await migrate(db);
  const repo = new SqliteProviderRepository(db);

  // 生产一致性：预算流水引用 conversations/messages，先落真实行。
  const chatRepo = new SqliteChatRepository(db);
  await chatRepo.insertConversation({
    id: 'conv_1',
    title: '测试会话',
    modelId: null,
    createdAt: 1,
    updatedAt: 1,
    lastMessageAt: null,
  });
  await chatRepo.insertMessage(userMessage('你好'));
  await chatRepo.insertMessage({
    id: 'msg_a1',
    conversationId: 'conv_1',
    role: 'assistant',
    content: '',
    status: 'streaming',
    isMock: false,
    createdAt: 2,
    updatedAt: 2,
  });

  const provider = await repo.createProvider({
    name: 'DeepSeek 官方',
    vendorPreset: 'deepseek',
    baseUrl: 'https://api.deepseek.example',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
  });
  const model = await repo.createModel({
    providerId: provider.id,
    apiModelId: 'test-chat-model',
    displayName: '测试对话模型',
    roleTag: null,
    enabled: true,
    contextWindowTokens: 8192,
    maxOutputTokens: 1024,
    maxTokensField: 'max_tokens',
    thinkingMode: 'omit',
    supportsTemperature: true,
    firstReplyDelayMs: 60000,
    idleTimeoutMs: 45000,
  });

  if (options?.price !== null) {
    await repo.appendPrice({
      modelId: model.id,
      currency: 'CNY',
      inputPerMtok: 2,
      outputPerMtok: 8,
      cacheHitPerMtok: null,
      effectiveFrom: Date.now(),
      sourceType: 'manual',
      sourceNote: null,
      ...options?.price,
    });
  }

  const keyBackend = new MemoryBackend();
  if (options?.withKey ?? true) {
    await keyBackend.setItemAsync(
      `jarvisai.apikey.${provider.id}`,
      'sk-test-engine012345',
    );
  }

  const ledger = new SqliteBudgetLedger(db);
  const budget = new BudgetGuard(ledger);
  const calls: AdapterCall[] = [];

  const adapter = {
    async streamChatCompletion(
      _endpoints: unknown,
      _material: unknown,
      request: {
        messages: readonly { role: string; content: string }[];
        maxOutputTokens: number;
        reasoningEffort?: 'low' | 'medium' | 'high';
      },
      options_: { signal: AbortSignal },
      handlers: { onDelta: (chunk: string) => void },
    ) {
      const call: AdapterCall = {
        messages: request.messages,
        maxOutputTokens: request.maxOutputTokens,
        stream: true,
        reasoningEffort: request.reasoningEffort,
      };
      calls.push(call);
      const impl =
        options?.streamImpl ??
        (async (
          _call: AdapterCall,
          onDelta: (chunk: string) => void,
        ) => {
          onDelta('你好');
          onDelta('，世界');
          return {
            content: '你好，世界',
            usage: {
              inputTokens: 12,
              outputTokens: 3,
              cachedInputTokens: 2,
              reasoningTokens: 1,
            },
            providerRequestId: 'req-engine-1',
            finishReason: 'stop',
            latencyMs: 30,
            toolCalls: [],
          };
        });
      return impl(call, handlers.onDelta, options_.signal);
    },
  };

  const deps: ChatEngineDeps = {
    providerRepo: repo,
    keyStore: new SecureKeyStore(keyBackend),
    budget,
    adapter: adapter as unknown as ChatEngineDeps['adapter'],
  };

  return {
    db,
    repo,
    providerId: provider.id,
    modelId: model.id,
    engine: new RealChatEngine(deps),
    ledger,
    budget,
    keyBackend,
    calls,
  };
}

const RUN_INPUT_BASE = {
  conversationId: 'conv_1',
  messageId: 'msg_a1',
  preferredModelId: null,
  signal: new AbortController().signal,
};

describe('RealChatEngine', () => {
  let harness: Harness;

  afterEach(async () => {
    if (harness !== undefined) {
      await harness.db.closeAsync();
    }
  });

  it('成功路径：预留→流式→官方 usage 结算，流水带会话/模型/快照', async () => {
    harness = await createHarness();
    const deltas: string[] = [];
    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('你好')],
      onDelta: (chunk) => deltas.push(chunk),
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(deltas).toEqual(['你好', '，世界']);
    expect(result.usageSource).toBe('provider');
    expect(result.providerRequestId).toBe('req-engine-1');
    // (12-2)*2 + 2*2(无缓存价回退输入价) + 3*8 = 20+4+24 = 48 micro
    expect(result.costMicroCny).toBe(48);

    const logs = await harness.db.getAllAsync(
      'SELECT * FROM api_usage_logs WHERE voided_at IS NULL',
    );
    expect(logs).toHaveLength(1);
    const log = logs[0];
    expect(log.conversation_id).toBe('conv_1');
    expect(log.provider_name).toBe('DeepSeek 官方');
    expect(log.model_name).toBe('测试对话模型');
    expect(log.api_model_id).toBe('test-chat-model');
    expect(log.usage_source).toBe('provider');
    expect(log.input_tokens).toBe(12);
    expect(log.output_tokens).toBe(3);
    expect(log.cached_input_tokens).toBe(2);
    expect(log.reasoning_tokens).toBe(1);
    expect(log.provider_request_id).toBe('req-engine-1');
    expect(log.input_price_per_mtok_snapshot).toBe(2);
    expect(log.output_price_per_mtok_snapshot).toBe(8);
    expect(Number(log.cost_micro_cny)).toBe(48);

    const reservations = await harness.db.getAllAsync(
      'SELECT * FROM budget_reservations',
    );
    expect(reservations).toHaveLength(0);

    const status = await harness.budget.status();
    expect(status.usedMicroCny).toBe(48);
  });

  it('请求体：system prompt 在最前、历史消息、maxOutput 来自模型配置', async () => {
    harness = await createHarness();
    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('第一条'), userMessage('第二条')],
      onDelta: () => undefined,
    });
    const call = harness.calls[0];
    expect(call).toBeDefined();
    if (call === undefined) {
      return;
    }
    expect(call.stream).toBe(true);
    expect(call.maxOutputTokens).toBe(1024);
    expect(call.messages[0]?.role).toBe('system');
    expect(call.messages.slice(1).map((item) => item.content)).toEqual([
      '第一条',
      '第二条',
    ]);
  });

  it('reasoningEffort 透传：默认/未设置不下发，三档原样传给适配器', async () => {
    harness = await createHarness();

    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('默认档')],
      onDelta: () => undefined,
    });
    expect(harness.calls[0]?.reasoningEffort).toBeUndefined();

    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('默认档')],
      reasoningEffort: 'default',
      onDelta: () => undefined,
    });
    expect(harness.calls[1]?.reasoningEffort).toBeUndefined();

    for (const [index, effort] of (['low', 'medium', 'high'] as const).entries()) {
      await harness.engine.run({
        ...RUN_INPUT_BASE,
        history: [userMessage(effort)],
        reasoningEffort: effort,
        onDelta: () => undefined,
      });
      expect(harness.calls[index + 2]?.reasoningEffort).toBe(effort);
    }
  });

  it('usage 缺失时按估算结算（estimated），输出 token 由内容估算', async () => {
    harness = await createHarness({
      streamImpl: async (_call, onDelta) => {
        onDelta('一段没有 usage 的回复');
        return {
          content: '一段没有 usage 的回复',
          usage: null,
          providerRequestId: null,
          finishReason: 'stop',
          latencyMs: 20,
          toolCalls: [],
        };
      },
    });
    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('你好')],
      onDelta: () => undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.usageSource).toBe('estimated');
    const log = (
      await harness.db.getAllAsync('SELECT * FROM api_usage_logs')
    )[0];
    expect(log.usage_source).toBe('estimated');
    expect(Number(log.output_tokens)).toBeGreaterThan(0);
    expect(Number(log.cost_micro_cny)).toBeGreaterThan(0);
  });

  it('401 失败：failed 流水按估算入账，错误保留 HTTP 状态与厂商 code', async () => {
    harness = await createHarness({
      streamImpl: async () => {
        throw new ProviderRequestError(
          '鉴权失败。',
          'http',
          401,
          'invalid_api_key',
        );
      },
    });
    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('你好')],
      onDelta: () => undefined,
    });
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.phase).toBe('http');
    expect(result.httpStatus).toBe(401);
    expect(result.providerCode).toBe('invalid_api_key');
    expect(result.settledCostMicroCny).toBeGreaterThan(0);

    const log = (
      await harness.db.getAllAsync('SELECT * FROM api_usage_logs')
    )[0];
    expect(log.request_status).toBe('failed');
    expect(String(log.usage_source)).toBe('estimated');
  });

  it('用户取消：aborted 结算，保留已生成内容的估算成本', async () => {
    harness = await createHarness({
      streamImpl: async (_call, onDelta, signal) =>
        await new Promise((_resolve, reject) => {
          // 先注册取消监听，再回调 delta（delta 内会触发 abort）。
          signal.addEventListener('abort', () => {
            reject(new ProviderRequestError('请求已取消。', 'aborted'));
          });
          onDelta('已经开始输出');
        }),
    });
    const controller = new AbortController();
    const promise = harness.engine.run({
      ...RUN_INPUT_BASE,
      signal: controller.signal,
      history: [userMessage('你好')],
      onDelta: () => {
        // 首个 delta 后模拟用户点“停止”
        controller.abort();
      },
    });
    const result = await promise;
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.phase).toBe('aborted');
    const log = (
      await harness.db.getAllAsync('SELECT * FROM api_usage_logs')
    )[0];
    expect(log.request_status).toBe('aborted');
    expect(Number(log.cost_micro_cny)).toBeGreaterThan(0);
  });

  it('前置失败（无 Key / 无价格 / 预算耗尽）不调用 adapter', async () => {
    harness = await createHarness({ withKey: false });
    const noKey = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('你好')],
      onDelta: () => undefined,
    });
    expect(noKey.ok).toBe(false);
    if (!noKey.ok) {
      expect(noKey.phase).toBe('no_api_key');
    }
    expect(harness.calls).toHaveLength(0);
  });

  it('价格缺失：price_missing 且不调用 adapter', async () => {
    harness = await createHarness({ price: null });
    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('你好')],
      onDelta: () => undefined,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('price_missing');
    }
    expect(harness.calls).toHaveLength(0);
  });

  it('预算耗尽：budget 拒绝且不发请求', async () => {
    harness = await createHarness();
    await harness.db.runAsync(
      `INSERT INTO api_usage_logs
        (id, created_at, period_id, ledger, entry_source, request_status,
         usage_source, provider_name, model_name, api_model_id,
         original_currency, original_amount_micro, cost_micro_cny)
       VALUES ('u_big', ?, 'bp_dev_once', 'dev', 'app', 'success', 'provider',
               'P', 'M', 'm', 'CNY', 21000000, 21000000)`,
      [Date.now()],
    );
    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('你好')],
      onDelta: () => undefined,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('budget');
    }
    expect(harness.calls).toHaveLength(0);
  });

  it('硬停关闭时预算已用尽仍放行，与 reserve 口径一致（UI-POLISH-02）', async () => {
    harness = await createHarness();
    await harness.db.runAsync(
      `INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at)
       VALUES ('budget.config.v1', ?, 'json', ?)`,
      [
        JSON.stringify({
          limitMicroCny: 20000000,
          thresholds: [50, 80, 90],
          hardStopEnabled: false,
        }),
        Date.now(),
      ],
    );
    await harness.db.runAsync(
      `INSERT INTO api_usage_logs
        (id, created_at, period_id, ledger, entry_source, request_status,
         usage_source, provider_name, model_name, api_model_id,
         original_currency, original_amount_micro, cost_micro_cny)
       VALUES ('u_big_soft', ?, 'bp_dev_once', 'dev', 'app', 'success', 'provider',
               'P', 'M', 'm', 'CNY', 21000000, 21000000)`,
      [Date.now()],
    );
    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('你好')],
      onDelta: () => undefined,
    });
    if (!result.ok) {
      expect(result.phase).not.toBe('budget');
    }
    expect(harness.calls.length).toBeGreaterThan(0);
  });

  it('preflight 与 run 同样拒绝未配置状态', async () => {
    harness = await createHarness({ withKey: false });
    const preflight = await harness.engine.preflight({
      preferredModelId: null,
    });
    expect(preflight.ok).toBe(false);
    if (!preflight.ok) {
      expect(preflight.reason).toBe('no_api_key');
    }
  });

  it('请求期间预算处于“预留”状态，结束后转为已用', async () => {
    const harnessRef: { current?: Harness } = {};
    let reservedDuringRequest = -1;
    harness = await createHarness({
      streamImpl: async (_call, onDelta) => {
        const rows = (await harnessRef.current?.db.getAllAsync(
          'SELECT COUNT(*) AS count FROM budget_reservations',
        )) as Array<{ count: number }> | undefined;
        reservedDuringRequest = rows?.[0]?.count ?? -1;
        onDelta('ok');
        return {
          content: 'ok',
          usage: {
            inputTokens: 4,
            outputTokens: 1,
            cachedInputTokens: 0,
            reasoningTokens: 0,
          },
          providerRequestId: null,
          finishReason: 'stop',
          latencyMs: 5,
          toolCalls: [],
        };
      },
    });
    harnessRef.current = harness;

    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('你好')],
      onDelta: () => undefined,
    });
    expect(result.ok).toBe(true);
    expect(reservedDuringRequest).toBe(1);

    const after = await harness.db.getAllAsync(
      'SELECT COUNT(*) AS count FROM budget_reservations',
    );
    expect(after[0]?.count).toBe(0);
    const status = await harness.budget.status();
    expect(status.usedMicroCny).toBeGreaterThan(0);
  });
});
