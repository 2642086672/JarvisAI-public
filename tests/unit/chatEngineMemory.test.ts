import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { RealChatEngine, type ChatEngineDeps } from '@/services/ai/chatEngine';
import { BudgetGuard } from '@/services/budget/budgetGuard';
import { SqliteBudgetLedger } from '@/services/budget/sqliteBudgetLedger';
import { migrate } from '@/services/database/migrate';
import { SecureKeyStore } from '@/services/security/apiKeyStore';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import { SqliteChatRepository } from '@/services/repositories/sqliteChatRepository';
import type { ChatMemoryProvider } from '@/services/jme/jmeProvider';
import { NodeSqlDb } from '../db/nodeSqlDb';
import type { ChatMessage } from '@/types/chat';

/**
 * JME-6：ChatEngine 记忆上下文注入。
 *
 * 验证：memoryContext 追加在系统提示词尾部（不覆盖安全规则）；
 * 检索失败或缺省时不阻断请求。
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

interface Harness {
  db: NodeSqlDb;
  engine: RealChatEngine;
  calls: Array<{ messages: readonly { role: string; content: string }[] }>;
}

async function createHarness(options: {
  retrieve: ChatMemoryProvider['retrieve'];
  includeMemoryProvider?: boolean;
}): Promise<Harness> {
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
  await chatRepo.insertMessage({
    id: 'msg_u1',
    conversationId: 'conv_1',
    role: 'user',
    content: '你好',
    status: 'done',
    isMock: false,
    createdAt: 1,
    updatedAt: 1,
  });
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
    name: '测试 Provider',
    vendorPreset: 'deepseek',
    baseUrl: 'https://api.example.com/v1',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
  });
  const model = await repo.createModel({
    providerId: provider.id,
    apiModelId: 'test-model',
    displayName: '测试模型',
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
  await keyBackend.setItemAsync(
    `jarvisai.apikey.${provider.id}`,
    'sk-test-engine012345',
  );

  const ledger = new SqliteBudgetLedger(db);
  const budget = new BudgetGuard(ledger);
  const calls: Harness['calls'] = [];
  const adapter = {
    async streamChatCompletion(
      _endpoints: unknown,
      _material: unknown,
      request: { messages: readonly { role: string; content: string }[] },
      _options: { signal: AbortSignal },
      handlers: { onDelta: (chunk: string) => void },
    ) {
      calls.push({ messages: request.messages });
      handlers.onDelta('你好，世界');
      return {
        content: '你好，世界',
        usage: {
          inputTokens: 12,
          outputTokens: 3,
          cachedInputTokens: 0,
          reasoningTokens: 0,
        },
        providerRequestId: 'req-1',
        finishReason: 'stop',
        latencyMs: 20,
        toolCalls: [],
      };
    },
  };

  const deps: ChatEngineDeps = {
    providerRepo: repo,
    keyStore: new SecureKeyStore(keyBackend),
    budget,
    adapter: adapter as unknown as ChatEngineDeps['adapter'],
  };
  if (options.includeMemoryProvider !== false) {
    deps.memoryProvider = { retrieve: options.retrieve };
  }
  return { db, engine: new RealChatEngine(deps), calls };
}

const HISTORY: readonly ChatMessage[] = [
  {
    id: 'msg_u1',
    conversationId: 'conv_1',
    role: 'user',
    content: '我最近在做哪个项目？',
    status: 'done',
    isMock: false,
    createdAt: 1,
    updatedAt: 1,
  },
];

const RUN_INPUT = {
  conversationId: 'conv_1',
  messageId: 'msg_a1',
  preferredModelId: null,
  signal: new AbortController().signal,
};

describe('ChatEngine memory injection', () => {
  let harness: Harness | undefined;

  afterEach(async () => {
    if (harness !== undefined) {
      await harness.db.closeAsync();
    }
  });

  it('检索成功时把记忆上下文注入系统提示词，且安全规则仍在最前', async () => {
    harness = await createHarness({
      retrieve: async () => ({
        context: '## 项目上下文\n- 项目使用 SQLite 存储',
        items: [],
        truncated: false,
      }),
    });
    const result = await harness.engine.run({
      ...RUN_INPUT,
      history: HISTORY,
      onDelta: () => undefined,
    });
    expect(result.ok).toBe(true);
    const system = harness.calls[0]?.messages[0];
    expect(system?.role).toBe('system');
    expect(system?.content).toContain('系统安全规则');
    expect(system?.content).toContain('JME 长期记忆上下文');
    expect(system?.content).toContain('项目使用 SQLite 存储');
    expect(system?.content.indexOf('系统安全规则')).toBeLessThan(
      system?.content.indexOf('JME 长期记忆上下文') ?? 0,
    );
  });

  it('检索失败时普通聊天照常进行', async () => {
    harness = await createHarness({
      retrieve: async () => {
        throw new Error('JME 不可用');
      },
    });
    const result = await harness.engine.run({
      ...RUN_INPUT,
      history: HISTORY,
      onDelta: () => undefined,
    });
    expect(result.ok).toBe(true);
    const system = harness.calls[0]?.messages[0];
    expect(system?.content).not.toContain('JME 长期记忆上下文');
  });

  it('未注入 memoryProvider 时不检索、不注入', async () => {
    harness = await createHarness({
      retrieve: async () => ({ context: '不应出现', items: [], truncated: false }),
      includeMemoryProvider: false,
    });
    const result = await harness.engine.run({
      ...RUN_INPUT,
      history: HISTORY,
      onDelta: () => undefined,
    });
    expect(result.ok).toBe(true);
    const system = harness.calls[0]?.messages[0];
    expect(system?.content).not.toContain('JME 长期记忆上下文');
    expect(system?.content).not.toContain('不应出现');
  });

  it('会话关闭记忆时不检索、不返回来源', async () => {
    const retrieve = jest.fn(async () => ({
      context: '不应出现',
      items: [],
      truncated: false,
    })) as unknown as jest.Mock;
    harness = await createHarness({
      retrieve: retrieve as unknown as ChatMemoryProvider['retrieve'],
    });
    const result = await harness.engine.run({
      ...RUN_INPUT,
      history: HISTORY,
      onDelta: () => undefined,
      memoryContextEnabled: false,
    });
    expect(result.ok).toBe(true);
    expect(retrieve).not.toHaveBeenCalled();
    const system = harness.calls[0]?.messages[0];
    expect(system?.content).not.toContain('JME 长期记忆上下文');
    expect(result.ok && result.memoryUsage).toBeNull();
  });

  it('检索成功时把来源与 token 预算一并返回', async () => {
    harness = await createHarness({
      retrieve: async () => ({
        context: '## 项目上下文\n- 项目使用 SQLite 存储',
        items: [],
        truncated: false,
        used: [
          {
            memoryId: 'm1',
            memoryType: 'PROJECT',
            content: '项目使用 SQLite 存储',
            summary: null,
            relevance: 0.9,
            updatedAt: '2026-11-01T00:00:00Z',
            source: 'user_memory',
          },
        ],
        droppedBySafety: 1,
        tokens: 64,
      }),
    });
    const result = await harness.engine.run({
      ...RUN_INPUT,
      history: HISTORY,
      onDelta: () => undefined,
    });
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.memoryUsage?.items).toHaveLength(1);
    expect(result.memoryUsage?.tokens).toBe(64);
    expect(result.memoryUsage?.dropped).toBe(1);
  });
});
