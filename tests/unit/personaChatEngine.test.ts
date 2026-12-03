import { afterEach, describe, expect, it } from '@jest/globals';
import type { Id } from '@/types/jarvis-contracts';
import type { ChatMessage } from '@/types/chat';
import {
  RealChatEngine,
  type ChatEngineDeps,
  type ChatEngineRunResult,
} from '@/services/ai/chatEngine';
import { BudgetGuard } from '@/services/budget/budgetGuard';
import { SqliteBudgetLedger } from '@/services/budget/sqliteBudgetLedger';
import { migrate } from '@/services/database/migrate';
import { SecureKeyStore } from '@/services/security/apiKeyStore';
import { SqliteChatRepository } from '@/services/repositories/sqliteChatRepository';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import { SqlitePersonaRepository } from '@/services/repositories/sqlitePersonaRepository';
import type { AdapterEndpoints } from '@/services/providers/openAICompatibleAdapter';
import { OPENCODE_GO_PRESET_KEY } from '@/services/providers/providerCatalog';
import { BUILTIN_PERSONA_IDS } from '@/types/persona';
import type { UsageStats } from '@/services/providers/openAICompatibleAdapter';
import { NodeSqlDb } from '../db/nodeSqlDb';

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

interface CapturedCall {
  endpoints: AdapterEndpoints;
  messages: readonly { role: string; content: string }[];
  maxOutputTokens: number;
  signal: AbortSignal | undefined;
}

interface Harness {
  db: NodeSqlDb;
  engine: RealChatEngine;
  calls: CapturedCall[];
  modelId: Id;
  providerId: Id;
  personaRepo: SqlitePersonaRepository;
  run: (
    conversationId: Id,
    messageId: Id,
    options?: {
      preferredModelId?: Id | null;
      signal?: AbortSignal;
      history?: readonly ChatMessage[];
      onDelta?: (chunk: string) => void;
    },
  ) => Promise<ChatEngineRunResult>;
}

function history(conversationId: Id): ChatMessage[] {
  return [
    {
      id: 'msg_u1',
      conversationId,
      role: 'user',
      content: '你好',
      status: 'done',
      isMock: false,
      createdAt: 1,
      updatedAt: 1,
    },
  ];
}

async function createHarness(options?: {
  withPersona?: boolean;
  presetKey?: string | null;
}): Promise<Harness> {
  const db = new NodeSqlDb(':memory:');
  await migrate(db);
  const chatRepo = new SqliteChatRepository(db);
  const providerRepo = new SqliteProviderRepository(db);
  const personaRepo = new SqlitePersonaRepository(db);

  const provider = await providerRepo.createProvider({
    name: options?.presetKey === OPENCODE_GO_PRESET_KEY ? 'OpenCode Go' : '测试 Provider',
    vendorPreset: 'custom',
    baseUrl: 'https://api.persona.example',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
    presetKey: options?.presetKey ?? null,
  });
  const model = await providerRepo.createModel({
    providerId: provider.id,
    apiModelId: 'persona-test-model',
    displayName: 'Persona 测试模型',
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
  await providerRepo.appendPrice({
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
    'sk-test-persona012345',
  );

  const calls: CapturedCall[] = [];
  const adapter = {
    async streamChatCompletion(
      endpoints: AdapterEndpoints,
      _material: unknown,
      request: {
        apiModelId: string;
        messages: readonly { role: string; content: string }[];
        maxOutputTokens: number;
      },
      callOptions: { signal?: AbortSignal },
      handlers: { onDelta: (chunk: string) => void },
    ) {
      calls.push({
        endpoints,
        messages: request.messages,
        maxOutputTokens: request.maxOutputTokens,
        signal: callOptions.signal,
      });
      handlers.onDelta('OK');
      const usage: UsageStats = {
        inputTokens: 12,
        outputTokens: 2,
        cachedInputTokens: 0,
        reasoningTokens: 0,
      };
      return {
        content: 'OK',
        usage,
        providerRequestId: 'req-persona-1',
        finishReason: 'stop',
        latencyMs: 5,
        toolCalls: [],
      };
    },
  };

  const deps: ChatEngineDeps = {
    providerRepo,
    keyStore: new SecureKeyStore(keyBackend),
    budget: new BudgetGuard(new SqliteBudgetLedger(db)),
    adapter: adapter as unknown as ChatEngineDeps['adapter'],
    personaRepo: options?.withPersona === false ? undefined : personaRepo,
    streamTimeoutMs: 10_000,
  };
  const engine = new RealChatEngine(deps);
  const insertedConversations = new Set<Id>();
  const insertedMessages = new Set<Id>();

  const run: Harness['run'] = async (
    conversationId,
    messageId,
    runOptions = {},
  ) => {
    if (!insertedConversations.has(conversationId)) {
      insertedConversations.add(conversationId);
      await chatRepo.insertConversation({
        id: conversationId,
        title: 'Persona 测试',
        modelId: null,
        createdAt: 1,
        updatedAt: 1,
        lastMessageAt: null,
      });
    }
    if (!insertedMessages.has(messageId)) {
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
    }
    return engine.run({
      conversationId,
      messageId,
      history: runOptions.history ?? history(conversationId),
      preferredModelId: runOptions.preferredModelId ?? null,
      signal: runOptions.signal ?? new AbortController().signal,
      onDelta: runOptions.onDelta ?? (() => undefined),
    });
  };

  return {
    db,
    engine,
    calls,
    modelId: model.id,
    providerId: provider.id,
    personaRepo,
    run,
  };
}

function systemPromptOf(call: CapturedCall): string {
  return call.messages.find((message) => message.role === 'system')?.content ?? '';
}

describe('Persona 接入 ChatEngine', () => {
  let harness: Harness | null = null;

  afterEach(async () => {
    if (harness !== null) {
      await harness.db.closeAsync();
      harness = null;
    }
  });

  it('真实 AI 请求注入当前 Persona，且只有一条 system 消息', async () => {
    harness = await createHarness();
    const result = await harness.run('conv_persona_1', 'msg_persona_1');

    expect(result.ok).toBe(true);
    expect(harness.calls).toHaveLength(1);
    const call = harness.calls[0]!;
    const systemMessages = call.messages.filter(
      (message) => message.role === 'system',
    );
    expect(systemMessages).toHaveLength(1);
    const system = systemPromptOf(call);
    expect(system).toContain('[当前人格设定]');
    expect(system).toContain('JARVIS');
    expect(system).toContain('不得虚构执行结果');
  });

  it('切换 Persona 后下一次请求立即使用新人格', async () => {
    harness = await createHarness();
    await harness.run('conv_persona_1', 'msg_persona_1');
    const firstSystem = systemPromptOf(harness.calls[0]!);

    await harness.personaRepo.setActivePersona(BUILTIN_PERSONA_IDS.technical);
    await harness.run('conv_persona_1', 'msg_persona_2');

    const secondSystem = systemPromptOf(harness.calls[1]!);
    expect(firstSystem).toContain('JARVIS');
    expect(secondSystem).toContain('技术专家');
    expect(secondSystem).not.toBe(firstSystem);
  });

  it('Persona 缺失时请求仍成功且不伪造人格', async () => {
    harness = await createHarness({ withPersona: false });
    const result = await harness.run('conv_persona_1', 'msg_persona_1');

    expect(result.ok).toBe(true);
    const system = systemPromptOf(harness.calls[0]!);
    expect(system).toContain('不得虚构执行结果');
    expect(system).not.toContain('[当前人格设定]');
  });

  it('切换模型不会导致 Persona 丢失', async () => {
    harness = await createHarness();
    await harness.run('conv_persona_1', 'msg_persona_1');
    const first = systemPromptOf(harness.calls[0]!);

    await harness.run('conv_persona_1', 'msg_persona_2', {
      preferredModelId: harness.modelId,
    });
    const second = systemPromptOf(harness.calls[1]!);

    expect(second).toBe(first);
    expect(second).toContain('JARVIS');
  });

  it('Persona 不改变 SSE 流式回调与停止生成语义', async () => {
    harness = await createHarness();
    const deltas: string[] = [];
    const result = await harness.run('conv_persona_1', 'msg_persona_1', {
      onDelta: (chunk) => deltas.push(chunk),
    });
    expect(result.ok).toBe(true);
    expect(deltas).toEqual(['OK']);

    // 停止生成仍由原 AbortSignal / SSE 层处理，Persona 不绕过取消。
    const controller = new AbortController();
    const abortResult = await harness.run('conv_persona_1', 'msg_persona_2', {
      signal: controller.signal,
    });
    expect(abortResult.ok).toBe(true);
    expect(harness.calls[1]?.signal).toBe(controller.signal);
  });

  it('重试/重新生成仍使用同一 Persona 与预算结算', async () => {
    harness = await createHarness();
    const first = await harness.run('conv_persona_1', 'msg_retry');
    const second = await harness.run('conv_persona_1', 'msg_retry_2');

    expect(first.ok).toBe(true);
    expect(second.ok).toBe(true);
    expect(systemPromptOf(harness.calls[0]!)).toBe(
      systemPromptOf(harness.calls[1]!),
    );
  });

  it('OpenCode Go Session Header 在 Persona 请求中仍存在', async () => {
    harness = await createHarness({ presetKey: OPENCODE_GO_PRESET_KEY });
    const result = await harness.run('conv_persona_1', 'msg_persona_1');

    expect(result.ok).toBe(true);
    expect(harness.calls[0]?.endpoints.sessionId).toBe('conv_persona_1');
  });

  it('Persona 请求仍经过预算结算并返回 usage 来源', async () => {
    harness = await createHarness();
    const result = await harness.run('conv_persona_1', 'msg_persona_1');

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.usageSource).toBe('provider');
    expect(result.costMicroCny).toBeGreaterThan(0);
    const logs = await harness.db.getAllAsync(
      'SELECT * FROM api_usage_logs WHERE voided_at IS NULL',
    );
    expect(logs).toHaveLength(1);
  });
});
