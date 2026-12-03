import { afterEach, describe, expect, it } from '@jest/globals';
import {
  RealChatEngine,
  type ChatEngineDeps,
  type ChatEngineRunInput,
} from '@/services/ai/chatEngine';
import { BudgetGuard } from '@/services/budget/budgetGuard';
import { SqliteBudgetLedger } from '@/services/budget/sqliteBudgetLedger';
import { migrate } from '@/services/database/migrate';
import { SqliteChatRepository } from '@/services/repositories/sqliteChatRepository';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import { SecureKeyStore } from '@/services/security/apiKeyStore';
import {
  ProviderRequestError,
  type ChatCompletionRequestSpec,
} from '@/services/providers/openAICompatibleAdapter';
import { ToolRegistry } from '@/services/tools/registry';
import {
  MAX_TOOL_ROUNDS,
  ToolExecutionError,
  type AgentTool,
  type ToolCallTrace,
} from '@/types/tools';
import type { ChatMessage } from '@/types/chat';
import { NodeSqlDb } from '../db/nodeSqlDb';

/**
 * AGENT-TOOLS-01：Agent 工具循环。
 * 覆盖多轮消息、4 轮硬上限、逐轮预算、无工具不下发、Abort 与工具失败降级。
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

interface RoundScript {
  content: string;
  /** AGENT-TOOLS-02：该轮以指定 HTTP 状态码失败（用于原生 enable_search 400 降级测试）。 */
  throwHttp?: number;
  toolCalls: readonly {
    id: string;
    name: string;
    arguments: string;
  }[];
  usage?: {
    inputTokens: number;
    outputTokens: number;
    cachedInputTokens: number;
    reasoningTokens: number;
  };
}

interface Harness {
  db: NodeSqlDb;
  repo: SqliteProviderRepository;
  budget: BudgetGuard;
  engine: RealChatEngine;
  registry: ToolRegistry;
  calls: ChatCompletionRequestSpec[];
  toolEvents: ToolCallTrace[];
  getToolExecutions: () => number;
}

function userMessage(content: string): ChatMessage {
  return {
    id: 'msg_u1',
    conversationId: 'conv_tools',
    role: 'user',
    content,
    status: 'done',
    isMock: false,
    createdAt: 1,
    updatedAt: 1,
  };
}

const TOOL_DEF: AgentTool = {
  name: 'web_search',
  description: 'search',
  parameters: {
    type: 'object',
    properties: { query: { type: 'string' } },
    required: ['query'],
  },
  execute: async () => ({
    content: '<web-tool-result trust="untrusted-data">结果</web-tool-result>',
    sources: [{ title: '来源一', url: 'https://source.example/1' }],
    summary: '1 条来源',
  }),
};

async function createHarness(
  scripts: readonly RoundScript[],
  options: {
    tool?: AgentTool;
    withRegistry?: boolean;
    baseUrl?: string;
    apiModelId?: string;
  } = {},
): Promise<Harness> {
  const db = new NodeSqlDb(':memory:');
  await migrate(db);
  const repo = new SqliteProviderRepository(db);
  const chatRepo = new SqliteChatRepository(db);

  await chatRepo.insertConversation({
    id: 'conv_tools',
    title: '工具测试',
    modelId: null,
    createdAt: 1,
    updatedAt: 1,
    lastMessageAt: null,
  });
  await chatRepo.insertMessage(userMessage('北京天气怎么样'));
  await chatRepo.insertMessage({
    id: 'msg_a1',
    conversationId: 'conv_tools',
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
    baseUrl: options.baseUrl ?? 'https://api.example.com/v1',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
  });
  const model = await repo.createModel({
    providerId: provider.id,
    apiModelId: options.apiModelId ?? 'test-model',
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
  await keyBackend.setItemAsync(`jarvisai.apikey.${provider.id}`, 'sk-test-tools0123');
  const keyStore = new SecureKeyStore(keyBackend);
  const ledger = new SqliteBudgetLedger(db);
  const budget = new BudgetGuard(ledger);

  const calls: ChatCompletionRequestSpec[] = [];
  const toolEvents: ToolCallTrace[] = [];
  let index = 0;
  let toolExecutions = 0;

  const adapter: ChatEngineDeps['adapter'] = {
    streamChatCompletion: async (_endpoints, _bearer, request, _options, handlers) => {
      calls.push(request);
      const script = scripts[Math.min(index, scripts.length - 1)];
      index += 1;
      if (script === undefined) {
        throw new Error('no script');
      }
      if (script.throwHttp !== undefined) {
        throw new ProviderRequestError('参数错误。', 'http', script.throwHttp, 'invalid_parameter');
      }
      for (const char of script.content) {
        handlers.onDelta(char);
      }
      return {
        content: script.content,
        finishReason: script.toolCalls.length > 0 ? 'tool_calls' : 'stop',
        usage: script.usage ?? {
          inputTokens: 10,
          outputTokens: 5,
          cachedInputTokens: 0,
          reasoningTokens: 0,
        },
        providerRequestId: `req_${index}`,
        latencyMs: 10,
        toolCalls: script.toolCalls.map((call) => ({
          id: call.id,
          type: 'function' as const,
          function: { name: call.name, arguments: call.arguments },
        })),
      };
    },
  };

  const registry = new ToolRegistry();
  if (options.withRegistry !== false) {
    const baseTool = options.tool ?? TOOL_DEF;
    registry.register({
      ...baseTool,
      execute: async (args, context) => {
        toolExecutions += 1;
        return baseTool.execute(args, context);
      },
    });
  }

  const engine = new RealChatEngine({
    providerRepo: repo,
    keyStore,
    budget,
    adapter,
    toolRegistry: registry,
  });

  return {
    db,
    repo,
    budget,
    engine,
    registry,
    calls,
    toolEvents,
    getToolExecutions: () => toolExecutions,
  };
}

function runInput(
  harness: Harness,
  overrides: Partial<ChatEngineRunInput> = {},
): ChatEngineRunInput {
  return {
    conversationId: 'conv_tools',
    messageId: 'msg_a1',
    history: [userMessage('北京天气怎么样')],
    preferredModelId: null,
    signal: new AbortController().signal,
    onDelta: () => undefined,
    webSearchEnabled: true,
    onToolEvent: (trace) => {
      harness.toolEvents.push(trace);
    },
    ...overrides,
  };
}

describe('Agent 工具循环', () => {
  afterEach(() => {
    // 每个用例独立内存库；无需额外清理。
  });

  it('两轮：执行工具 → role=tool 回传 → 生成最终答案', async () => {
    const harness = await createHarness([
      {
        content: '',
        toolCalls: [
          { id: 'call_1', name: 'web_search', arguments: '{"query":"北京天气"}' },
        ],
      },
      { content: '今天北京晴，25℃。', toolCalls: [] },
    ]);

    const result = await harness.engine.run(runInput(harness));

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.content).toBe('今天北京晴，25℃。');
    expect(harness.calls).toHaveLength(2);
    expect(harness.getToolExecutions()).toBe(1);
    expect(result.toolTraces).toHaveLength(1);
    expect(result.toolTraces[0]).toMatchObject({
      id: 'call_1',
      name: 'web_search',
      status: 'success',
      summary: '1 条来源',
    });

    const first = harness.calls[0];
    expect(first?.tools).toHaveLength(1);
    expect(first?.toolChoice).toBe('auto');

    const second = harness.calls[1];
    const assistant = second?.messages.find(
      (message) => message.role === 'assistant' && message.tool_calls !== undefined,
    );
    expect(assistant?.tool_calls?.[0]?.id).toBe('call_1');
    const toolMessage = second?.messages.find((message) => message.role === 'tool');
    expect(toolMessage?.tool_call_id).toBe('call_1');
    expect(toolMessage?.content).toContain('<web-tool-result');
    expect(toolMessage?.content).toContain('trust="untrusted-data"');

    // 2 轮 = 2 条独立结算流水，成本累计。
    const logs = (await harness.db.getAllAsync(
      'SELECT cost_micro_cny FROM api_usage_logs',
    )) as { cost_micro_cny: number }[];
    expect(logs).toHaveLength(2);
    expect(result.costMicroCny).toBe(
      logs.reduce((sum, row) => sum + Number(row.cost_micro_cny), 0),
    );
  });

  it('联网关闭时不下发 tools，也不执行工具', async () => {
    const harness = await createHarness([
      { content: '普通回答', toolCalls: [] },
    ]);

    const result = await harness.engine.run(
      runInput(harness, { webSearchEnabled: false }),
    );

    expect(result.ok).toBe(true);
    expect(harness.calls).toHaveLength(1);
    expect(harness.calls[0]?.tools).toBeUndefined();
    expect(harness.calls[0]?.toolChoice).toBeUndefined();
    expect(harness.getToolExecutions()).toBe(0);
  });

  it(`最多执行 ${MAX_TOOL_ROUNDS} 轮工具，第 5 次模型调用后诚实收口`, async () => {
    const harness = await createHarness([
      {
        content: '',
        toolCalls: [
          { id: 'call_x', name: 'web_search', arguments: '{"query":"循环"}' },
        ],
      },
    ]);

    const result = await harness.engine.run(runInput(harness));

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(harness.calls).toHaveLength(MAX_TOOL_ROUNDS + 1);
    expect(harness.getToolExecutions()).toBe(MAX_TOOL_ROUNDS);
    expect(result.content).toContain('工具调用轮数上限');
    expect(result.toolTraces).toHaveLength(MAX_TOOL_ROUNDS + 1);
    expect(result.toolTraces.at(-1)).toMatchObject({
      status: 'error',
      errorMessage: '已达到工具调用轮数上限',
    });
  });

  it('每一轮都预检预算：跨轮消耗触发硬停，已发生成本如实结算', async () => {
    const harness = await createHarness([
      {
        content: '',
        toolCalls: [
          { id: 'call_1', name: 'web_search', arguments: '{"query":"a"}' },
        ],
        usage: {
          inputTokens: 1_000_000,
          outputTokens: 1_000_000,
          cachedInputTokens: 0,
          reasoningTokens: 0,
        },
      },
      {
        content: '',
        toolCalls: [
          { id: 'call_2', name: 'web_search', arguments: '{"query":"b"}' },
        ],
        usage: {
          inputTokens: 1_000_000,
          outputTokens: 1_000_000,
          cachedInputTokens: 0,
          reasoningTokens: 0,
        },
      },
      { content: '不应到达', toolCalls: [] },
    ]);
    await harness.budget.saveConfig({
      limitMicroCny: 12_000_000,
      thresholds: [50, 80, 90],
      hardStopEnabled: true,
    });

    const result = await harness.engine.run(runInput(harness));

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.phase).toBe('budget');
    expect(harness.calls).toHaveLength(2);
    expect(harness.getToolExecutions()).toBe(2);
    expect(result.settledCostMicroCny).toBe(20_000_000);
  });

  it('工具抛错不中断对话：错误正文回传模型后继续生成', async () => {
    const failingTool: AgentTool = {
      ...TOOL_DEF,
      execute: async () => {
        throw new ToolExecutionError('上游 500', 'upstream_error');
      },
    };
    const harness = await createHarness(
      [
        {
          content: '',
          toolCalls: [
            { id: 'call_f', name: 'web_search', arguments: '{"query":"x"}' },
          ],
        },
        { content: '搜索暂时失败，请稍后再试。', toolCalls: [] },
      ],
      { tool: failingTool },
    );

    const result = await harness.engine.run(runInput(harness));

    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.content).toContain('搜索暂时失败');
    expect(result.toolTraces[0]).toMatchObject({
      status: 'error',
      errorMessage: '上游 500',
    });
    const toolMessage = harness.calls[1]?.messages.find(
      (message) => message.role === 'tool',
    );
    expect(toolMessage?.content).toContain('upstream_error');
  });

  it('未知工具返回错误正文而不是崩溃', async () => {
    const harness = await createHarness([
      {
        content: '',
        toolCalls: [
          { id: 'call_u', name: 'shell_exec', arguments: '{"cmd":"rm -rf"}' },
        ],
      },
      { content: '无法执行该工具。', toolCalls: [] },
    ]);

    const result = await harness.engine.run(runInput(harness));

    expect(result.ok).toBe(true);
    expect(result.toolTraces[0]).toMatchObject({ name: 'shell_exec', status: 'error' });
  });

  it('用户停止：AbortSignal 中断工具并返回 aborted', async () => {
    const controller = new AbortController();
    const abortingTool: AgentTool = {
      ...TOOL_DEF,
      execute: async (_args, context) => {
        controller.abort();
        expect(context.signal.aborted).toBe(true);
        throw new ToolExecutionError('已取消', 'aborted');
      },
    };
    const harness = await createHarness(
      [
        {
          content: '',
          toolCalls: [
            { id: 'call_abort', name: 'web_search', arguments: '{"query":"x"}' },
          ],
        },
        { content: '不应到达', toolCalls: [] },
      ],
      { tool: abortingTool },
    );

    const result = await harness.engine.run(
      runInput(harness, { signal: controller.signal }),
    );

    expect(result.ok).toBe(false);
    if (result.ok) {
      return;
    }
    expect(result.phase).toBe('aborted');
    expect(result.toolTraces[0]?.status).toBe('aborted');
    expect(harness.calls).toHaveLength(1);
  });

  it('onToolEvent 先报运行态再报完成态', async () => {
    const harness = await createHarness([
      {
        content: '',
        toolCalls: [
          { id: 'call_e', name: 'web_search', arguments: '{"query":"事件"}' },
        ],
      },
      { content: '完成', toolCalls: [] },
    ]);

    await harness.engine.run(runInput(harness));

    expect(harness.toolEvents.map((trace) => trace.status)).toEqual([
      'running',
      'success',
    ]);
    expect(harness.toolEvents[0]?.argsSummary).toBe('事件');
    expect(harness.toolEvents[1]?.durationMs).not.toBeNull();
  });
});
describe('阿里云原生联网（Beta）引擎分支', () => {
  it('dashscope_native + 联网开启：请求携带 enableSearch，不下发客户端 tools，并记录原生轨迹', async () => {
    const harness = await createHarness([{ content: '好的', toolCalls: [] }]);
    await harness.repo.setWebSearchSettings({ provider: 'dashscope_native', maxResults: 5 });

    const result = await harness.engine.run(runInput(harness));

    expect(result.ok).toBe(true);
    expect(harness.calls).toHaveLength(1);
    expect(harness.calls[0]?.enableSearch).toBe(true);
    expect(harness.calls[0]?.tools).toBeUndefined();
    expect(harness.toolEvents.map((trace) => trace.name)).toContain('dashscope_native_search');
  });

  it('其他搜索源：不设置 enableSearch，仍按客户端工具循环下发 tools', async () => {
    const harness = await createHarness([{ content: '好的', toolCalls: [] }]);
    await harness.repo.setWebSearchSettings({ provider: 'duckduckgo', maxResults: 5 });

    const result = await harness.engine.run(runInput(harness));

    expect(result.ok).toBe(true);
    expect(harness.calls[0]?.enableSearch).toBeFalsy();
    expect(harness.calls[0]?.tools?.length ?? 0).toBeGreaterThan(0);
  });
});

describe('AGENT-TOOLS-02：自动路由与收口修复', () => {
  const DASHSCOPE_URL = 'https://dashscope.aliyuncs.com/compatible-mode/v1';

  it('auto + 百炼通道：自动走原生 enable_search，不下发客户端 tools', async () => {
    const harness = await createHarness([{ content: '好的', toolCalls: [] }], {
      baseUrl: DASHSCOPE_URL,
      apiModelId: 'qwen-plus',
    });

    const result = await harness.engine.run(runInput(harness));

    expect(result).toMatchObject({ ok: true, content: '好的' });
    expect(harness.calls[0]?.enableSearch).toBe(true);
    expect(harness.calls[0]?.tools).toBeUndefined();
    expect(
      harness.toolEvents.some(
        (trace) =>
          trace.name === 'dashscope_native_search' &&
          trace.summary === '已自动启用阿里云原生联网',
      ),
    ).toBe(true);
  });

  it('auto + 百炼例外模型（qwen-long）：不走原生，改用客户端搜索工具', async () => {
    const harness = await createHarness([{ content: '好的', toolCalls: [] }], {
      baseUrl: DASHSCOPE_URL,
      apiModelId: 'qwen-long',
    });

    await harness.engine.run(runInput(harness));

    expect(harness.calls[0]?.enableSearch).toBeFalsy();
    expect(harness.calls[0]?.tools?.length ?? 0).toBeGreaterThan(0);
  });

  it('auto + 百炼：原生返回 400 时静默降级一次到客户端搜索，不中断对话', async () => {
    const harness = await createHarness(
      [
        { content: '', toolCalls: [], throwHttp: 400 },
        { content: '好的', toolCalls: [] },
      ],
      { baseUrl: DASHSCOPE_URL, apiModelId: 'qwen-plus' },
    );

    const result = await harness.engine.run(runInput(harness));

    expect(result).toMatchObject({ ok: true, content: '好的' });
    expect(harness.calls).toHaveLength(2);
    expect(harness.calls[0]?.enableSearch).toBe(true);
    expect(harness.calls[1]?.enableSearch).toBeFalsy();
    expect(harness.calls[1]?.tools?.length ?? 0).toBeGreaterThan(0);
    const nativeTrace = harness.toolEvents
      .filter((trace) => trace.name === 'dashscope_native_search')
      .at(-1);
    expect(nativeTrace?.status).toBe('error');
  });

  it('工具轮过渡语不进入最终回答，回复只取最后一轮正文', async () => {
    const harness = await createHarness([
      {
        content: '我来查一下，搜索超时了，我再试一次。',
        toolCalls: [{ id: 'c1', name: 'web_search', arguments: '{"query":"a"}' }],
      },
      { content: '最终答案：北京晴，25℃。', toolCalls: [] },
    ]);

    const result = await harness.engine.run(runInput(harness));

    expect(result).toMatchObject({ ok: true, content: '最终答案：北京晴，25℃。' });
  });

  it('第 5 次收口轮不下发 tools，并追加收口提示，最终回答完整保留', async () => {
    const toolCall = (id: string) => ({
      id,
      name: 'web_search',
      arguments: '{"query":"a"}',
    });
    const harness = await createHarness([
      { content: '第一次查询。', toolCalls: [toolCall('c1')] },
      { content: '第二次查询。', toolCalls: [toolCall('c2')] },
      { content: '第三次查询。', toolCalls: [toolCall('c3')] },
      { content: '第四次查询。', toolCalls: [toolCall('c4')] },
      { content: '最终回答：北京晴。', toolCalls: [] },
    ]);

    const result = await harness.engine.run(runInput(harness));

    expect(result).toMatchObject({ ok: true, content: '最终回答：北京晴。' });
    expect(harness.calls).toHaveLength(5);
    expect(harness.calls[4]?.tools).toBeUndefined();
    expect(harness.calls[4]?.toolChoice).toBeUndefined();
    expect(harness.calls[4]?.messages.at(-1)?.content).toContain('已达到工具调用次数上限');
    expect(harness.getToolExecutions()).toBe(MAX_TOOL_ROUNDS);
  });
});
