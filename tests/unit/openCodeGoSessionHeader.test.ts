import { afterEach, describe, expect, it } from '@jest/globals';
import { RealChatEngine, type ChatEngineDeps } from '@/services/ai/chatEngine';
import { BudgetGuard } from '@/services/budget/budgetGuard';
import { SqliteBudgetLedger } from '@/services/budget/sqliteBudgetLedger';
import { migrate } from '@/services/database/migrate';
import { OpenAICompatibleAdapter } from '@/services/providers/openAICompatibleAdapter';
import {
  JARVIS_USER_AGENT,
  OPENCODE_SESSION_HEADER,
} from '@/services/providers/openAICompatibleAdapter';
import {
  OPENCODE_GO_PRESET_KEY,
} from '@/services/providers/providerCatalog';
import { SecureKeyStore } from '@/services/security/apiKeyStore';
import { SqliteChatRepository } from '@/services/repositories/sqliteChatRepository';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import type { Id } from '@/types/jarvis-contracts';
import type { ChatMessage } from '@/types/chat';
import { NodeSqlDb } from '../db/nodeSqlDb';

/**
 * OpenCode Go 会话头（x-opencode-session）定向测试。
 *
 * 全部 mock fetch，不发真实网络请求；会话 ID 来自持久化 Conversation ID。
 */

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

interface CapturedRequest {
  url: string;
  headers: Record<string, string>;
  body: Record<string, unknown>;
}

const SSE_BODY = [
  'data: {"choices":[{"delta":{"content":"OK"}}]}\n\n',
  'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
  'data: {"choices":[],"usage":{"prompt_tokens":8,"completion_tokens":1}}\n\n',
  'data: [DONE]\n\n',
].join('');

const API_KEY = 'sk-test-opencode-session012345';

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
  chatRepo: SqliteChatRepository;
  engine: RealChatEngine;
  newEngine: () => RealChatEngine;
  calls: CapturedRequest[];
  openCodeModelId: Id;
  openCodeModelBId: Id;
  otherModelId: Id;
  run: (
    conversationId: Id,
    messageId: Id,
    preferredModelId?: Id | null,
  ) => Promise<ReturnType<RealChatEngine['run']> extends Promise<infer R> ? R : never>;
  seedMessage: (conversationId: Id, messageId: Id) => Promise<void>;
}

function userMessage(conversationId: Id, id = 'msg_u1'): ChatMessage {
  return {
    id,
    conversationId,
    role: 'user',
    content: '你好',
    status: 'done',
    isMock: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

async function createHarness(): Promise<Harness> {
  const db = new NodeSqlDb(':memory:');
  await migrate(db);
  const repo = new SqliteProviderRepository(db);
  const chatRepo = new SqliteChatRepository(db);

  for (const conversationId of ['conv_same', 'conv_other']) {
    await chatRepo.insertConversation({
      id: conversationId,
      title: '测试会话',
      modelId: null,
      createdAt: 1,
      updatedAt: 1,
      lastMessageAt: null,
    });
  }

  const openCode = await repo.createProvider({
    name: 'OpenCode Go',
    vendorPreset: 'custom',
    baseUrl: 'https://api.opencode.example',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
    presetKey: OPENCODE_GO_PRESET_KEY,
  });
  const other = await repo.createProvider({
    name: 'DeepSeek 官方',
    vendorPreset: 'deepseek',
    baseUrl: 'https://api.deepseek.example',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
  });

  const makeModel = async (
    providerId: Id,
    apiModelId: string,
    displayName: string,
  ) => {
    const model = await repo.createModel({
      providerId,
      apiModelId,
      displayName,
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
    return model;
  };

  const openCodeModel = await makeModel(
    openCode.id,
    'opencode-coder',
    'OpenCode Coder',
  );
  const openCodeModelB = await makeModel(
    openCode.id,
    'opencode-coder-pro',
    'OpenCode Coder Pro',
  );
  const otherModel = await makeModel(
    other.id,
    'deepseek-chat',
    'DeepSeek Chat',
  );

  const keyBackend = new MemoryBackend();
  await keyBackend.setItemAsync(`jarvisai.apikey.${openCode.id}`, API_KEY);
  await keyBackend.setItemAsync(`jarvisai.apikey.${other.id}`, 'sk-test-other012345');

  const budget = new BudgetGuard(new SqliteBudgetLedger(db));
  const calls: CapturedRequest[] = [];
  const fetchImpl: FetchFn = async (url, init) => {
    calls.push({
      url,
      headers: (init?.headers ?? {}) as Record<string, string>,
      body: JSON.parse((init?.body ?? '{}') as string) as Record<string, unknown>,
    });
    return new Response(SSE_BODY, {
      status: 200,
      headers: { 'Content-Type': 'text/event-stream' },
    });
  };
  const adapter = new OpenAICompatibleAdapter(fetchImpl);
  const deps: ChatEngineDeps = {
    providerRepo: repo,
    keyStore: new SecureKeyStore(keyBackend),
    budget,
    adapter,
  };
  const engine = new RealChatEngine(deps);

  const insertedMessages = new Set<Id>();
  const seedMessage = async (
    conversationId: Id,
    messageId: Id,
  ): Promise<void> => {
    if (insertedMessages.has(messageId)) {
      return;
    }
    insertedMessages.add(messageId);
    await chatRepo.insertMessage({
      id: messageId,
      conversationId,
      role: 'assistant',
      content: '',
      status: 'streaming',
      isMock: false,
      createdAt: 2,
      updatedAt: 2,
    });
  };

  const run: Harness['run'] = async (
    conversationId,
    messageId,
    preferredModelId = null,
  ) => {
    await seedMessage(conversationId, messageId);
    return engine.run({
      conversationId,
      messageId,
      history: [userMessage(conversationId)],
      preferredModelId,
      signal: new AbortController().signal,
      onDelta: () => undefined,
    });
  };

  return {
    db,
    chatRepo,
    engine,
    newEngine: () => new RealChatEngine(deps),
    calls,
    openCodeModelId: openCodeModel.id,
    openCodeModelBId: openCodeModelB.id,
    otherModelId: otherModel.id,
    run,
    seedMessage,
  };
}

function lastHeaders(harness: Harness): Record<string, string> {
  const call = harness.calls[harness.calls.length - 1];
  if (call === undefined) {
    throw new Error('没有捕获到请求');
  }
  return call.headers;
}

function sessionHeader(harness: Harness): string | undefined {
  return lastHeaders(harness)[OPENCODE_SESSION_HEADER];
}

describe('OpenCode Go x-opencode-session', () => {
  let harness: Harness;

  afterEach(async () => {
    if (harness !== undefined) {
      await harness.db.closeAsync();
    }
  });

  it('OpenCode Go 请求包含来自 Conversation ID 的 x-opencode-session', async () => {
    harness = await createHarness();
    const result = await harness.run('conv_same', 'msg_1', harness.openCodeModelId);

    expect(result.ok).toBe(true);
    expect(sessionHeader(harness)).toBe('conv_same');
  });

  it('同一会话连续请求的 Header 值保持不变', async () => {
    harness = await createHarness();
    await harness.run('conv_same', 'msg_1', harness.openCodeModelId);
    const first = sessionHeader(harness);
    await harness.run('conv_same', 'msg_2', harness.openCodeModelId);

    expect(first).toBe('conv_same');
    expect(sessionHeader(harness)).toBe(first);
  });

  it('不同会话使用不同的 Header 值', async () => {
    harness = await createHarness();
    await harness.run('conv_same', 'msg_1', harness.openCodeModelId);
    const first = sessionHeader(harness);
    await harness.run('conv_other', 'msg_2', harness.openCodeModelId);

    expect(first).toBe('conv_same');
    expect(sessionHeader(harness)).toBe('conv_other');
    expect(sessionHeader(harness)).not.toBe(first);
  });

  it('重建引擎（模拟应用重启）后仍在原会话使用原 ID', async () => {
    harness = await createHarness();
    await harness.run('conv_same', 'msg_1', harness.openCodeModelId);
    const beforeRestart = sessionHeader(harness);

    const persisted = (await harness.db.getFirstAsync(
      'SELECT id FROM conversations WHERE id = ?',
      ['conv_same'],
    )) as { id: string } | null;
    expect(persisted?.id).toBe('conv_same');

    const restarted = harness.newEngine();
    await harness.seedMessage('conv_same', 'msg_restart');
    const result = await restarted.run({
      conversationId: 'conv_same',
      messageId: 'msg_restart',
      history: [userMessage('conv_same')],
      preferredModelId: harness.openCodeModelId,
      signal: new AbortController().signal,
      onDelta: () => undefined,
    });

    expect(result.ok).toBe(true);
    expect(sessionHeader(harness)).toBe(beforeRestart);
    expect(sessionHeader(harness)).toBe('conv_same');
  });

  it('同一会话切换模型后 Header 值不变', async () => {
    harness = await createHarness();
    await harness.run('conv_same', 'msg_1', harness.openCodeModelId);
    const first = sessionHeader(harness);
    await harness.run('conv_same', 'msg_2', harness.openCodeModelBId);

    expect(harness.calls[0]?.body.model).toBe('opencode-coder');
    expect(harness.calls[1]?.body.model).toBe('opencode-coder-pro');
    expect(first).toBe('conv_same');
    expect(sessionHeader(harness)).toBe(first);
  });

  it('其他 Provider 不添加 x-opencode-session', async () => {
    harness = await createHarness();
    const result = await harness.run('conv_same', 'msg_1', harness.otherModelId);

    expect(result.ok).toBe(true);
    expect(sessionHeader(harness)).toBeUndefined();
    expect(OPENCODE_SESSION_HEADER in lastHeaders(harness)).toBe(false);
  });

  it('重试同一请求时保留相同的会话 ID', async () => {
    harness = await createHarness();
    await harness.run('conv_same', 'msg_retry', harness.openCodeModelId);
    const first = sessionHeader(harness);
    await harness.run('conv_same', 'msg_retry', harness.openCodeModelId);

    expect(harness.calls).toHaveLength(2);
    expect(first).toBe('conv_same');
    expect(sessionHeader(harness)).toBe(first);
  });

  it('Header 不包含 API Key、模型 ID 或其他敏感信息', async () => {
    harness = await createHarness();
    await harness.run('conv_same', 'msg_1', harness.openCodeModelId);
    const headers = lastHeaders(harness);
    const session = headers[OPENCODE_SESSION_HEADER] ?? '';
    const serialized = JSON.stringify(headers);

    expect(session).toBe('conv_same');
    expect(session).not.toContain(API_KEY);
    expect(session).not.toContain('opencode-coder');
    expect(session).not.toContain('Bearer');
    // 值只为持久化会话 ID，不携带消息 ID 等易变字段。
    expect(session).not.toContain('msg_1');
    expect(headers.Authorization).toBe(`Bearer ${API_KEY}`);
    expect(headers['User-Agent']).toBe(JARVIS_USER_AGENT);
    expect(headers['User-Agent']).not.toContain('OpenCode');
    expect(serialized).not.toContain(`x-opencode-session":"${API_KEY}`);
  });
});
