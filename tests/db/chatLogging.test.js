const { afterEach, beforeEach, describe, expect, it, jest } = require('@jest/globals');
const { RealChatEngine } = require('@/services/ai/chatEngine');
const { BudgetGuard } = require('@/services/budget/budgetGuard');
const { SqliteBudgetLedger } = require('@/services/budget/sqliteBudgetLedger');
const { migrate } = require('@/services/database/migrate');
const { SecureKeyStore } = require('@/services/security/apiKeyStore');
const { SqliteProviderRepository } = require('@/services/repositories/sqliteProviderRepository');
const { SqliteChatRepository } = require('@/services/repositories/sqliteChatRepository');
const { ProviderRequestError } = require('@/services/providers/openAICompatibleAdapter');
const { logger } = require('@/utils/logger');
const { NodeSqlDb } = require('./nodeSqlDb');

/**
 * T05 聊天链路日志埋点专项测试。
 * 验证：三类日志（开始/完成/失败）存在且携带耗时、失败类型；
 * 日志元数据不含 API Key、用户消息正文、模型输出正文。
 */

const SECRET_KEY = 'sk-test-logging-secret-9876';
const USER_TEXT = '这是一段私密的用户正文_UNIQUE_MARKER_42';
const REPLY_TEXT = '这是模型输出正文_REPLY_MARKER_77';

class MemoryBackend {
  storage = new Map();
  async getItemAsync(key) {
    return this.storage.get(key) ?? null;
  }
  async setItemAsync(key, value) {
    this.storage.set(key, value);
  }
  async deleteItemAsync(key) {
    this.storage.delete(key);
  }
}

function userMessage(content) {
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

async function createEngine(streamImpl) {
  const db = new NodeSqlDb(':memory:');
  await migrate(db);
  const repo = new SqliteProviderRepository(db);
  const chatRepo = new SqliteChatRepository(db);
  await chatRepo.insertConversation({
    id: 'conv_1',
    title: '测试会话',
    modelId: null,
    createdAt: 1,
    updatedAt: 1,
    lastMessageAt: null,
  });
  await chatRepo.insertMessage(userMessage(USER_TEXT));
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
  await repo.appendPrice({
    modelId: model.id,
    currency: 'CNY',
    inputPerMtok: 2,
    outputPerMtok: 8,
    cacheHitPerMtok: null,
    effectiveFrom: Date.now(),
    sourceType: 'manual',
    sourceNote: null,
  });
  const keyBackend = new MemoryBackend();
  await keyBackend.setItemAsync(`jarvisai.apikey.${provider.id}`, SECRET_KEY);

  const ledger = new SqliteBudgetLedger(db);
  const budget = new BudgetGuard(ledger);
  const adapter = {
    async streamChatCompletion(_endpoints, _material, _request, _options, handlers) {
      return streamImpl(handlers);
    },
  };
  const engine = new RealChatEngine({
    providerRepo: repo,
    personaRepo: null,
    chatRepo,
    keyStore: new SecureKeyStore(keyBackend),
    adapter,
    budget,
  });
  return { db, engine, conversationId: 'conv_1' };
}

function run(engine, conversationId) {
  return engine.run({
    conversationId,
    history: [userMessage(USER_TEXT)],
    messageId: 'msg_a1',
    preferredModelId: null,
    signal: new AbortController().signal,
    onDelta: () => undefined,
  });
}

function allLogPayloads(spy) {
  return spy.mock.calls.map((call) => JSON.stringify(call));
}

describe('chat request logging (T05)', () => {
  let infoSpy;
  let warnSpy;
  let handles = [];

  beforeEach(() => {
    infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
  });

  afterEach(async () => {
    infoSpy.mockRestore();
    warnSpy.mockRestore();
    for (const handle of handles) {
      await handle.db.closeAsync();
    }
    handles = [];
  });

  it('logs request start and completion with timing and no sensitive text', async () => {
    const handle = await createEngine(async (handlers) => {
      handlers.onDelta(REPLY_TEXT);
      return {
        content: REPLY_TEXT,
        usage: { inputTokens: 10, outputTokens: 5, cachedInputTokens: 0, reasoningTokens: 0 },
        providerRequestId: 'req_1',
        finishReason: 'stop',
        latencyMs: 123,
        toolCalls: [],
      };
    });
    handles.push(handle);

    await run(handle.engine, handle.conversationId);

    const started = infoSpy.mock.calls.find((c) => c[0] === 'chat request started');
    const completed = infoSpy.mock.calls.find((c) => c[0] === 'chat request completed');
    expect(started).toBeDefined();
    expect(completed).toBeDefined();
    expect(completed[1].latencyMs).toBe(123);
    expect(typeof completed[1].totalMs).toBe('number');
    expect(completed[1].usageSource).toBe('provider');

    const payloads = allLogPayloads(infoSpy);
    expect(payloads.join('\n')).not.toContain(SECRET_KEY);
    expect(payloads.join('\n')).not.toContain(USER_TEXT);
    expect(payloads.join('\n')).not.toContain(REPLY_TEXT);
  });

  it('logs failure with phase and HTTP status but not the raw message', async () => {
    const handle = await createEngine(async () => {
      throw new ProviderRequestError(
        `服务端返回原文 ${USER_TEXT}`,
        'http',
        503,
        'service_unavailable',
      );
    });
    handles.push(handle);

    await run(handle.engine, handle.conversationId);

    const failed = warnSpy.mock.calls.find((c) => c[0] === 'chat request failed');
    expect(failed).toBeDefined();
    expect(failed[1].phase).toBe('http');
    expect(failed[1].httpStatus).toBe(503);
    expect(failed[1].providerCode).toBe('service_unavailable');
    expect(typeof failed[1].totalMs).toBe('number');

    const payloads = allLogPayloads(warnSpy);
    expect(payloads.join('\n')).not.toContain(USER_TEXT);
    expect(payloads.join('\n')).not.toContain(SECRET_KEY);
  });

  it('replaces non-code provider error text with a placeholder', async () => {
    const handle = await createEngine(async () => {
      throw new ProviderRequestError(
        'boom',
        'http',
        500,
        `这是一段很长的服务端原文 ${USER_TEXT} 不应进入日志`,
      );
    });
    handles.push(handle);

    await run(handle.engine, handle.conversationId);

    const failed = warnSpy.mock.calls.find((c) => c[0] === 'chat request failed');
    expect(failed[1].providerCode).toBe('[non_code_text]');
    expect(allLogPayloads(warnSpy).join('\n')).not.toContain(USER_TEXT);
  });

  it('does not change the run outcome when logging is silenced', async () => {
    infoSpy.mockRestore();
    warnSpy.mockRestore();
    const handle = await createEngine(async (handlers) => {
      handlers.onDelta(REPLY_TEXT);
      return {
        content: REPLY_TEXT,
        usage: null,
        providerRequestId: null,
        finishReason: 'stop',
        latencyMs: 1,
        toolCalls: [],
      };
    });
    handles.push(handle);

    const result = await run(handle.engine, handle.conversationId);

    expect(result.ok).toBe(true);
    expect(result.content).toBe(REPLY_TEXT);
    infoSpy = jest.spyOn(logger, 'info').mockImplementation(() => undefined);
    warnSpy = jest.spyOn(logger, 'warn').mockImplementation(() => undefined);
  });
});
