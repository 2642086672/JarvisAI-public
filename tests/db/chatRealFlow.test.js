const { afterEach, beforeEach, describe, expect, it } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { migrate } = require('@/services/database/migrate');
const {
  SqliteChatRepository,
} = require('@/services/repositories/sqliteChatRepository');
const {
  SqliteProviderRepository,
} = require('@/services/repositories/sqliteProviderRepository');
const {
  setChatRepository,
} = require('@/services/repositories/chatRepositoryProvider');
const {
  setProviderRepository,
} = require('@/services/repositories/providerRepositoryProvider');
const {
  setSecureKeyStore,
  SecureKeyStore,
} = require('@/services/security/apiKeyStore');
const {
  setChatEngine,
} = require('@/services/ai/chatEngineProvider');
const { RealChatEngine } = require('@/services/ai/chatEngine');
const { BudgetGuard } = require('@/services/budget/budgetGuard');
const { SqliteBudgetLedger } = require('@/services/budget/sqliteBudgetLedger');
const {
  ProviderRequestError,
} = require('@/services/providers/openAICompatibleAdapter');
const { useChatStore } = require('@/stores/chatStore');
const { NodeSqlDb } = require('./nodeSqlDb');

/**
 * T1.6 Store → RealChatEngine → SQLite 全链路（adapter 为 mock，
 * 不发真实请求）。验证流式落库、预算结算、失败重试、预算拒绝。
 */

let directory;
let databasePath;
let db;
let chatRepository;
let providerRepository;
let providerId;
let modelId;
let keyBackend;
let adapterCalls;
let adapterImpl;

async function openDatabase() {
  db = new NodeSqlDb(databasePath);
  await migrate(db);
  chatRepository = new SqliteChatRepository(db);
  providerRepository = new SqliteProviderRepository(db);
  setChatRepository(chatRepository);
  setProviderRepository(providerRepository);
}

async function seedProviderAndModel() {
  const provider = await providerRepository.createProvider({
    name: 'DeepSeek 官方',
    vendorPreset: 'deepseek',
    baseUrl: 'https://api.deepseek.example',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
  });
  providerId = provider.id;
  const model = await providerRepository.createModel({
    providerId,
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
  modelId = model.id;
  await providerRepository.appendPrice({
    modelId,
    currency: 'CNY',
    inputPerMtok: 2,
    outputPerMtok: 8,
    cacheHitPerMtok: null,
    effectiveFrom: Date.now(),
    sourceType: 'manual',
    sourceNote: null,
  });
  await keyBackend.setItemAsync(
    `jarvisai.apikey.${providerId}`,
    'sk-test-flow0123456789',
  );
  await providerRepository.setDefaultModelId(modelId);
}

function installEngine() {
  adapterCalls = [];
  const adapter = {
    async streamChatCompletion(_endpoints, _material, request, options, handlers) {
      adapterCalls.push(request);
      return adapterImpl(handlers.onDelta, options.signal);
    },
  };
  const engine = new RealChatEngine({
    providerRepo: providerRepository,
    keyStore: new SecureKeyStore(keyBackend),
    budget: new BudgetGuard(new SqliteBudgetLedger(db)),
    adapter,
  });
  setChatEngine(engine);
  return engine;
}

const defaultAdapterImpl = async (onDelta) => {
  onDelta('真实流式回复');
  return {
    content: '真实流式回复',
    usage: {
      inputTokens: 10,
      outputTokens: 5,
      cachedInputTokens: 0,
      reasoningTokens: 0,
    },
    providerRequestId: 'req-flow-1',
    finishReason: 'stop',
    latencyMs: 12,
    toolCalls: [],
  };
};

async function waitFor(predicate, timeoutMs = 5000) {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (predicate()) {
      return;
    }
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('Timed out waiting for condition');
}

async function waitForGenerationDone() {
  await waitFor(() => useChatStore.getState().isGenerating === false);
}

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'jarvis-chat-real-'));
  databasePath = path.join(directory, 'jarvisai.db');

  keyBackend = {
    storage: new Map(),
    async getItemAsync(key) {
      return keyBackend.storage.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      keyBackend.storage.set(key, value);
    },
    async deleteItemAsync(key) {
      keyBackend.storage.delete(key);
    },
  };
  setSecureKeyStore(new SecureKeyStore(keyBackend));
  adapterImpl = defaultAdapterImpl;

  await openDatabase();
  await seedProviderAndModel();
  installEngine();
  useChatStore.getState().reset();
  await useChatStore.getState().hydrate();
});

afterEach(async () => {
  useChatStore.getState().reset();
  setChatEngine(null);
  setChatRepository(null);
  setProviderRepository(null);
  setSecureKeyStore(null);
  await db.closeAsync();
  rmSync(directory, { force: true, recursive: true });
});

describe('T1.6 真实对话全链路', () => {
  it('发送 → 流式 → 落库 → 预算结算（官方 usage）', async () => {
    const result = await useChatStore.getState().sendMessage('你好');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    await waitForGenerationDone();
    await useChatStore.getState().flushPersistence();

    const messages = await chatRepository.listMessages(result.conversationId);
    expect(messages).toHaveLength(2);
    expect(messages[1].role).toBe('assistant');
    expect(messages[1].status).toBe('done');
    expect(messages[1].content).toBe('真实流式回复');

    const logs = await db.getAllAsync('SELECT * FROM api_usage_logs');
    expect(logs).toHaveLength(1);
    expect(logs[0].request_status).toBe('success');
    expect(logs[0].usage_source).toBe('provider');
    expect(logs[0].provider_name).toBe('DeepSeek 官方');
    expect(logs[0].api_model_id).toBe('test-chat-model');
    expect(logs[0].provider_request_id).toBe('req-flow-1');
    expect(logs[0].conversation_id).toBe(result.conversationId);
    expect(Number(logs[0].input_tokens)).toBe(10);
    // (10)*2 + 5*8 = 60 micro
    expect(Number(logs[0].cost_micro_cny)).toBe(60);

    const reservations = await db.getAllAsync(
      'SELECT * FROM budget_reservations',
    );
    expect(reservations).toHaveLength(0);
    expect(adapterCalls).toHaveLength(1);
    const systemPrompt = adapterCalls[0].messages[0];
    expect(systemPrompt.role).toBe('system');
  });

  it('404/401 失败：消息 error 落库、lastChatError 可见、失败也已结算', async () => {
    adapterImpl = async () => {
      throw new ProviderRequestError('鉴权失败。', 'http', 401, 'invalid_api_key');
    };
    installEngine();

    const result = await useChatStore.getState().sendMessage('你好');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    await waitForGenerationDone();
    await useChatStore.getState().flushPersistence();

    const messages = await chatRepository.listMessages(result.conversationId);
    expect(messages[1].status).toBe('error');
    expect(messages[1].errorCode).toBe('http');
    expect(messages[1].content).toContain('鉴权失败');

    const state = useChatStore.getState();
    expect(state.lastChatError).not.toBeNull();
    expect(state.lastChatError.phase).toBe('http');
    expect(state.lastChatError.httpStatus).toBe(401);

    const logs = await db.getAllAsync('SELECT * FROM api_usage_logs');
    expect(logs).toHaveLength(1);
    expect(logs[0].request_status).toBe('failed');
    expect(Number(logs[0].cost_micro_cny)).toBeGreaterThan(0);
  });

  it('失败后重新生成 = 新请求 + 新预留，产生第二条流水', async () => {
    let callCount = 0;
    adapterImpl = async (onDelta) => {
      callCount += 1;
      if (callCount === 1) {
        throw new ProviderRequestError('限流。', 'http', 429, 'rate_limit_exceeded');
      }
      onDelta('第二次成功');
      return {
        content: '第二次成功',
        usage: {
          inputTokens: 6,
          outputTokens: 4,
          cachedInputTokens: 0,
          reasoningTokens: 0,
        },
        providerRequestId: 'req-flow-2',
        finishReason: 'stop',
        latencyMs: 9,
        toolCalls: [],
      };
    };
    installEngine();

    const result = await useChatStore.getState().sendMessage('你好');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    await waitForGenerationDone();
    const messages = await chatRepository.listMessages(result.conversationId);
    expect(messages[1].status).toBe('error');

    const regenerated = useChatStore.getState().regenerateMessage(messages[1].id);
    expect(regenerated).toBe(true);
    await waitForGenerationDone();
    await useChatStore.getState().flushPersistence();

    const after = await chatRepository.listMessages(result.conversationId);
    expect(after).toHaveLength(2);
    expect(after[1].status).toBe('done');
    expect(after[1].content).toBe('第二次成功');

    const logs = await db.getAllAsync(
      'SELECT * FROM api_usage_logs ORDER BY created_at ASC',
    );
    expect(logs).toHaveLength(2);
    expect(logs[0].request_status).toBe('failed');
    expect(logs[1].request_status).toBe('success');
    const reservations = await db.getAllAsync(
      'SELECT * FROM budget_reservations',
    );
    expect(reservations).toHaveLength(0);
  });

  it('预算耗尽时拒绝发送：不建会话、不进用户消息、不调用 adapter', async () => {
    await db.runAsync(
      `INSERT INTO api_usage_logs
        (id, created_at, period_id, ledger, entry_source, request_status,
         usage_source, provider_id, provider_name, model_id, model_name,
         api_model_id, original_currency, original_amount_micro, cost_micro_cny)
       VALUES ('u_exhausted', ?, 'bp_dev_once', 'dev', 'app', 'success',
               'provider', ?, 'P', ?, 'M', 'm', 'CNY', 25000000, 25000000)`,
      [Date.now(), providerId, modelId],
    );

    const result = await useChatStore.getState().sendMessage('你好');
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.reason).toBe('budget');
    expect(useChatStore.getState().conversations).toHaveLength(0);
    expect(adapterCalls).toHaveLength(0);
    expect(useChatStore.getState().lastChatError?.phase).toBe('budget');
  });

  it('未配置 Provider 时拒绝发送并给出跳转原因', async () => {
    await providerRepository.deleteProvider(providerId);
    const result = await useChatStore.getState().sendMessage('你好');
    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.reason).toBe('no_provider');
    expect(useChatStore.getState().conversations).toHaveLength(0);
  });

  it('会话模型选择持久化，重启 hydrate 后仍保留并用于请求', async () => {
    const result = await useChatStore.getState().sendMessage('你好');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    await waitForGenerationDone();
    await useChatStore.getState().flushPersistence();

    await useChatStore.getState().setPreferredModel(modelId);
    await useChatStore.getState().flushPersistence();

    const stored = await chatRepository.getConversation(result.conversationId);
    expect(stored.modelId).toBe(modelId);

    // 重开数据库 + 重新 hydrate
    useChatStore.getState().reset();
    setChatRepository(null);
    setProviderRepository(null);
    await db.closeAsync();
    await openDatabase();
    installEngine();
    await useChatStore.getState().hydrate();

    const conversations = useChatStore.getState().conversations;
    expect(conversations).toHaveLength(1);
    expect(conversations[0].modelId).toBe(modelId);
  });

  it('多轮对话：第二条消息携带历史，assistant 历史参与上下文', async () => {
    const first = await useChatStore.getState().sendMessage('第一问');
    expect(first.ok).toBe(true);
    await waitForGenerationDone();

    const second = await useChatStore.getState().sendMessage('第二问');
    expect(second.ok).toBe(true);
    await waitForGenerationDone();
    await useChatStore.getState().flushPersistence();

    expect(adapterCalls).toHaveLength(2);
    const secondCall = adapterCalls[1];
    const contents = secondCall.messages.map((item) => item.content);
    expect(contents).toContain('第一问');
    expect(contents).toContain('真实流式回复');
    expect(contents).toContain('第二问');
    // 不应把第二条的 assistant 占位（空内容）发出去
    expect(contents).not.toContain('');
  });

  it('停止生成：消息 stopped 落库，预算仍按估算结算', async () => {
    adapterImpl = async (onDelta, signal) =>
      await new Promise((resolve, reject) => {
        signal.addEventListener('abort', () => {
          reject(new ProviderRequestError('请求已取消。', 'aborted'));
        });
        onDelta('部分内容');
      });
    installEngine();

    const result = await useChatStore.getState().sendMessage('停止测试');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    await waitFor(
      () =>
        (useChatStore.getState().messagesByConversation[result.conversationId] ?? [])[1]
          ?.content === '部分内容',
    );
    useChatStore.getState().stopGeneration();
    await waitForGenerationDone();
    await useChatStore.getState().flushPersistence();

    const messages = await chatRepository.listMessages(result.conversationId);
    expect(messages[1].status).toBe('stopped');
    expect(messages[1].content).toBe('部分内容');

    const pollsStart = Date.now();
    let logs = [];
    while (Date.now() - pollsStart < 4000) {
      logs = await db.getAllAsync('SELECT * FROM api_usage_logs');
      if (logs.length === 1) {
        break;
      }
      await new Promise((resolve) => setTimeout(resolve, 20));
    }
    expect(logs).toHaveLength(1);
    expect(logs[0].request_status).toBe('aborted');
  });
});
