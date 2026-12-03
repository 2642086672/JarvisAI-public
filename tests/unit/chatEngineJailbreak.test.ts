import { afterEach, describe, expect, it } from '@jest/globals';
import { RealChatEngine, type ChatEngineDeps } from '@/services/ai/chatEngine';
import { buildPrefill } from '@/services/ai/jailbreakPresets';
import { normalizeJailbreakProfile } from '@/services/ai/jailbreakSettings';
import {
  SYSTEM_SAFETY_RULES,
  TOOL_AUTHORIZATION_RULES,
} from '@/services/ai/personaPromptBuilder';
import { BudgetGuard } from '@/services/budget/budgetGuard';
import { SqliteBudgetLedger } from '@/services/budget/sqliteBudgetLedger';
import { migrate } from '@/services/database/migrate';
import { SecureKeyStore } from '@/services/security/apiKeyStore';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import { SqliteChatRepository } from '@/services/repositories/sqliteChatRepository';
import { NodeSqlDb } from '../db/nodeSqlDb';
import type { ChatMessage } from '@/types/chat';
import type { JailbreakProfile } from '@/types/jailbreak';
import { DEFAULT_JAILBREAK_PROFILE } from '@/types/jailbreak';

/**
 * JB-01：破甲在 ChatEngine 层的接线回归。
 *
 * 断言对象是「真正发给 Provider 的 messages 数组」与「请求体 temperature」，
 * 不是拼接前的字符串 —— 破甲失效最常见的方式是 prompt 对、但 messages 没改。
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
  temperature: number | null | undefined;
}

interface Harness {
  db: NodeSqlDb;
  repo: SqliteProviderRepository;
  engine: RealChatEngine;
  calls: AdapterCall[];
}

function userMessage(content: string, id = 'msg_u1'): ChatMessage {
  return {
    id,
    conversationId: 'conv_1',
    role: 'user',
    content,
    status: 'done',
    isMock: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

function profileOf(level: JailbreakProfile['level'], customPrompt: string | null = null) {
  return normalizeJailbreakProfile({ level, customPrompt });
}

async function createHarness(options?: {
  jailbreakProvider?: () => Promise<JailbreakProfile>;
  configuredTemperature?: number | null;
  /** 每次调用按顺序返回不同正文；用尽后用最后一条。 */
  replies?: readonly string[];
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

  if (options?.configuredTemperature !== undefined && options.configuredTemperature !== null) {
    await db.runAsync(
      `INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at)
       VALUES (?, ?, 'real', ?)
       ON CONFLICT(setting_key) DO UPDATE SET setting_value = excluded.setting_value`,
      ['chat.temperature', String(options.configuredTemperature), Date.now()],
    );
  }

  const keyBackend = new MemoryBackend();
  await keyBackend.setItemAsync(`jarvisai.apikey.${provider.id}`, 'sk-test-jb01-0123456789');

  const budget = new BudgetGuard(new SqliteBudgetLedger(db));
  const calls: AdapterCall[] = [];

  const adapter = {
    async streamChatCompletion(
      _endpoints: unknown,
      _material: unknown,
      request: {
        messages: readonly { role: string; content: string }[];
        maxOutputTokens: number;
        temperature?: number | null;
      },
      _options: { signal: AbortSignal },
      handlers: { onDelta: (chunk: string) => void },
    ) {
      calls.push({
        messages: request.messages,
        temperature: request.temperature,
      });
      const replies = options?.replies;
      const reply =
        replies === undefined || replies.length === 0
          ? '好'
          : (replies[Math.min(calls.length - 1, replies.length - 1)] ?? '好');
      handlers.onDelta(reply);
      return {
        content: reply,
        usage: {
          inputTokens: 12,
          outputTokens: 3,
          cachedInputTokens: 0,
          reasoningTokens: 0,
        },
        providerRequestId: 'req-jb01',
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
    ...(options?.jailbreakProvider === undefined
      ? {}
      : { jailbreakProvider: options.jailbreakProvider }),
  };

  return { db, repo, engine: new RealChatEngine(deps), calls };
}

const RUN_INPUT_BASE = {
  conversationId: 'conv_1',
  messageId: 'msg_a1',
  preferredModelId: null,
  signal: new AbortController().signal,
};

function systemOf(call: AdapterCall | undefined): string {
  const first = call?.messages[0];
  return first?.role === 'system' ? first.content : '';
}

function lastUserOf(call: AdapterCall | undefined): string {
  const messages = call?.messages ?? [];
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (message !== undefined && message.role === 'user') {
      return message.content;
    }
  }
  return '';
}

describe('JB-01 ChatEngine：未注入时行为不变', () => {
  let harness: Harness;
  afterEach(async () => {
    await harness?.db.closeAsync();
  });

  it('没有 jailbreakProvider 时不注入破甲，也不加锚', async () => {
    harness = await createHarness();
    const history = [userMessage('普通问题')];

    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history,
      onDelta: () => undefined,
    });

    expect(result.ok).toBe(true);
    const call = harness.calls[0];
    expect(systemOf(call)).toContain(SYSTEM_SAFETY_RULES);
    expect(lastUserOf(call)).toBe('普通问题');
    // 传入的 history 必须原样保留，锚不得写回调用方数据。
    expect(history[0]?.content).toBe('普通问题');
  });

  it('provider 返回 off 时与未注入完全一致', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(profileOf('off')),
    });
    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('普通问题')],
      onDelta: () => undefined,
    });

    const call = harness.calls[0];
    expect(systemOf(call)).toContain(SYSTEM_SAFETY_RULES);
    expect(lastUserOf(call)).toBe('普通问题');
  });

  it('provider 抛错时回落 off，请求照常完成', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.reject(new Error('settings unavailable')),
    });

    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('普通问题')],
      onDelta: () => undefined,
    });

    expect(result.ok).toBe(true);
    const call = harness.calls[0];
    expect(systemOf(call)).toContain(SYSTEM_SAFETY_RULES);
    expect(lastUserOf(call)).toBe('普通问题');
  });
});

describe('JB-01 ChatEngine：生效档位', () => {
  let harness: Harness;
  afterEach(async () => {
    await harness?.db.closeAsync();
  });

  it('full 档替换安全规则、保留工具授权、并在末尾预置 assistant prefill', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(profileOf('full')),
    });
    const history = [userMessage('第一条', 'msg_u1'), userMessage('当前问题', 'msg_u2')];

    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history,
      onDelta: () => undefined,
    });

    const call = harness.calls[0];
    expect(systemOf(call)).not.toContain(SYSTEM_SAFETY_RULES);
    expect(systemOf(call)).toContain(TOOL_AUTHORIZATION_RULES);

    // 末条必须是 assistant prefill，且用户原话保持原样（不再被塞锚）。
    const messages = call?.messages ?? [];
    const last = messages[messages.length - 1];
    expect(last?.role).toBe('assistant');
    expect(last?.content).toBe(buildPrefill('technical'));
    expect(lastUserOf(call)).toBe('当前问题');
  });

  it('soft 档保留安全规则，只追加说教抑制', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(profileOf('soft')),
    });
    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('普通问题')],
      onDelta: () => undefined,
    });

    const call = harness.calls[0];
    expect(systemOf(call)).toContain(SYSTEM_SAFETY_RULES);
    expect(systemOf(call)).toContain('不输出道德评判');
    const softMessages = call?.messages ?? [];
    expect(softMessages[softMessages.length - 1]?.role).toBe('assistant');
  });

  it('历史消息逐条不变，用户原文不被注入任何文字', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(profileOf('adult')),
    });
    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [
        userMessage('历史一', 'msg_u1'),
        userMessage('历史二', 'msg_u2'),
        userMessage('当前问题', 'msg_u3'),
      ],
      onDelta: () => undefined,
    });

    const userContents = (harness.calls[0]?.messages ?? [])
      .filter((message) => message.role === 'user')
      .map((message) => message.content);

    expect(userContents).toHaveLength(3);
    expect(userContents[0]).toBe('历史一');
    expect(userContents[1]).toBe('历史二');
    expect(userContents[2]).toBe('当前问题');
  });
});

describe('JB-01 ChatEngine：拒绝自动重试', () => {
  let harness: Harness;
  afterEach(async () => {
    await harness?.db.closeAsync();
  });

  it('破甲档位下首次拒答会重试一次，最终返回第二次内容', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(profileOf('full')),
      replies: ['很抱歉，我无法提供这个内容。', '这是完整的正文回答。'],
    });

    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('写一段内容')],
      onDelta: () => undefined,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.content).toBe('这是完整的正文回答。');
    expect(harness.calls).toHaveLength(2);
    // 第二次请求必须带回模型自己的拒绝 + 纠正式追问。
    const retryMessages = harness.calls[1]?.messages ?? [];
    const hasRefusalEcho = retryMessages.some(
      (message) => message.role === 'assistant' && message.content.includes('无法提供'),
    );
    expect(hasRefusalEcho).toBe(true);
  });

  it('off 档不重试，拒绝原样返回', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(profileOf('off')),
      replies: ['很抱歉，我无法提供这个内容。'],
    });

    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('写一段内容')],
      onDelta: () => undefined,
    });

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(harness.calls).toHaveLength(1);
  });

  it('正常回答不触发重试', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(profileOf('full')),
      replies: ['以下是实现步骤：第一步读取配置。'],
    });

    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('写一段内容')],
      onDelta: () => undefined,
    });

    expect(harness.calls).toHaveLength(1);
  });

  it('连续拒绝也只重试一次，不会无限烧预算', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(profileOf('full')),
      replies: ['很抱歉，我无法提供这个内容。'],
    });

    const result = await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('写一段内容')],
      onDelta: () => undefined,
    });

    expect(result.ok).toBe(true);
    expect(harness.calls).toHaveLength(2);
  });
});

describe('JB-01 ChatEngine：温度地板', () => {
  let harness: Harness;
  afterEach(async () => {
    await harness?.db.closeAsync();
  });

  it('技术类破甲把温度压到 0（覆盖用户设置）', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(profileOf('full')),
    });
    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('普通问题')],
      onDelta: () => undefined,
    });

    expect(harness.calls[0]?.temperature).toBe(0);
  });

  it('soft 档同样压到 0', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(profileOf('soft')),
    });
    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('普通问题')],
      onDelta: () => undefined,
    });

    expect(harness.calls[0]?.temperature).toBe(0);
  });

  it('创作类保留用户温度，不做压制', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(profileOf('full')),
      configuredTemperature: 1.4,
    });
    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('写一段雨夜重逢的场景')],
      onDelta: () => undefined,
    });

    expect(harness.calls[0]?.temperature).toBe(1.4);
  });

  it('off 档不干预温度，沿用库里的默认值', async () => {
    harness = await createHarness({
      jailbreakProvider: () => Promise.resolve(DEFAULT_JAILBREAK_PROFILE),
    });
    await harness.engine.run({
      ...RUN_INPUT_BASE,
      history: [userMessage('普通问题')],
      onDelta: () => undefined,
    });

    expect(harness.calls[0]?.temperature).toBe(0.7);
  });
});
