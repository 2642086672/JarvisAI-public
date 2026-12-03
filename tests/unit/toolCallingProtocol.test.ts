import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  OpenAICompatibleAdapter,
  normalizeToolCalls,
} from '@/services/providers/openAICompatibleAdapter';
import { createSseParser } from '@/services/providers/sseParser';

/**
 * AGENT-TOOLS-01：工具调用协议层测试。
 * 覆盖流式 delta.tool_calls 分片拼接、非流式 message.tool_calls、
 * tools 字段的条件下发与多轮消息序列化。全部使用 mock fetch。
 */

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const ENDPOINTS = {
  baseUrl: 'https://api.example.com/v1',
  chatCompletionsPath: '/chat/completions',
  extraHeaders: {},
};

const CREDENTIALS = { bearerKey: 'sk-test-mockkey0123' };

function sseResponse(events: readonly string[]): Response {
  return new Response(events.map((line) => `data: ${line}\n\n`).join(''), {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
  });
}

describe('SSE tool_calls 分片解析', () => {
  it('按 index 拼接 id / name / arguments，并保留 finish_reason', () => {
    const parser = createSseParser();
    const events = [
      ...parser.push(
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","type":"function","function":{"name":"web_search","arguments":""}}]}}]}\n\n',
      ),
      ...parser.push(
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"{\\"query\\":\\"北京"}}]}}]}\n\n',
      ),
      ...parser.push(
        'data: {"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"天气\\"}"}}]}}]}\n\n',
      ),
      ...parser.push(
        'data: {"choices":[{"delta":{},"finish_reason":"tool_calls"}]}\n\n',
      ),
      ...parser.push('data: [DONE]\n\n'),
      ...parser.end(),
    ];

    expect(events).toEqual([
      {
        kind: 'tool_call_delta',
        index: 0,
        id: 'call_1',
        name: 'web_search',
      },
      { kind: 'tool_call_delta', index: 0, argumentsDelta: '{"query":"北京' },
      { kind: 'tool_call_delta', index: 0, argumentsDelta: '天气"}' },
      { kind: 'finish', reason: 'tool_calls' },
      { kind: 'done' },
    ]);
  });

  it('多个并发工具按各自 index 归并', () => {
    const parser = createSseParser();
    const events = parser.push(
      'data: {"choices":[{"delta":{"tool_calls":[' +
        '{"index":0,"id":"call_a","function":{"name":"web_search"}},' +
        '{"index":1,"id":"call_b","function":{"name":"web_fetch"}}]}}]}\n\n',
    );
    expect(events).toEqual([
      { kind: 'tool_call_delta', index: 0, id: 'call_a', name: 'web_search' },
      { kind: 'tool_call_delta', index: 1, id: 'call_b', name: 'web_fetch' },
    ]);
  });
});

describe('Adapter tool_calls', () => {
  let fetchSpy: jest.SpiedFunction<FetchFn>;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('流式：返回拼接后的 toolCalls 且正文为空', async () => {
    fetchSpy = jest.spyOn(globalThis as { fetch: FetchFn }, 'fetch');
    fetchSpy.mockResolvedValueOnce(
      sseResponse([
        '{"choices":[{"delta":{"tool_calls":[{"index":0,"id":"call_1","function":{"name":"web_search","arguments":"{\\"query\\":"}}]}}]}',
        '{"choices":[{"delta":{"tool_calls":[{"index":0,"function":{"arguments":"\\"你好\\"}"}}]}}]}',
        '{"choices":[{"delta":{},"finish_reason":"tool_calls"}]}',
        '[DONE]',
      ]),
    );
    const adapter = new OpenAICompatibleAdapter();
    const result = await adapter.streamChatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      {
        apiModelId: 'm',
        messages: [{ role: 'user', content: '搜索你好' }],
        maxOutputTokens: 128,
        temperature: null,
        maxTokensField: 'max_tokens',
        tools: [
          {
            type: 'function',
            function: {
              name: 'web_search',
              description: 'search',
              parameters: { type: 'object', properties: {} },
            },
          },
        ],
      },
      { timeoutMs: 5000 },
      { onDelta: () => undefined },
    );

    expect(result.content).toBe('');
    expect(result.toolCalls).toEqual([
      {
        id: 'call_1',
        type: 'function',
        function: { name: 'web_search', arguments: '{"query":"你好"}' },
      },
    ]);
    expect(result.finishReason).toBe('tool_calls');

    const body = JSON.parse((fetchSpy.mock.calls[0]?.[1]?.body as string) ?? '{}');
    expect(body.tools).toHaveLength(1);
    expect(body.tool_choice).toBe('auto');
  });

  it('非流式：解析 message.tool_calls', async () => {
    fetchSpy = jest.spyOn(globalThis as { fetch: FetchFn }, 'fetch');
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          id: 'chatcmpl-tool',
          choices: [
            {
              message: {
                role: 'assistant',
                content: null,
                tool_calls: [
                  {
                    id: 'call_9',
                    type: 'function',
                    function: {
                      name: 'web_fetch',
                      arguments: '{"url":"https://example.com"}',
                    },
                  },
                ],
              },
              finish_reason: 'tool_calls',
            },
          ],
          usage: { prompt_tokens: 10, completion_tokens: 4 },
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    const adapter = new OpenAICompatibleAdapter();
    const result = await adapter.chatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      {
        apiModelId: 'm',
        messages: [{ role: 'user', content: '读取网页' }],
        maxOutputTokens: 128,
        temperature: null,
        maxTokensField: 'max_tokens',
        tools: [
          {
            type: 'function',
            function: {
              name: 'web_fetch',
              description: 'fetch',
              parameters: { type: 'object', properties: {} },
            },
          },
        ],
      },
      { timeoutMs: 5000 },
    );

    expect(result.toolCalls).toEqual([
      {
        id: 'call_9',
        type: 'function',
        function: {
          name: 'web_fetch',
          arguments: '{"url":"https://example.com"}',
        },
      },
    ]);
    // 工具调用轮的正文为空是正常形态，不产生空正文诊断。
    expect(result.emptyReason).toBeNull();
  });

  it('未提供工具时请求体绝不出现 tools / tool_choice', async () => {
    fetchSpy = jest.spyOn(globalThis as { fetch: FetchFn }, 'fetch');
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } },
      ),
    );
    fetchSpy.mockResolvedValueOnce(
      sseResponse([
        '{"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}',
        '[DONE]',
      ]),
    );
    const adapter = new OpenAICompatibleAdapter();
    await adapter.chatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      {
        apiModelId: 'm',
        messages: [{ role: 'user', content: 'hi' }],
        maxOutputTokens: 64,
        temperature: null,
        maxTokensField: 'max_tokens',
        tools: [],
      },
      { timeoutMs: 5000 },
    );
    await adapter.streamChatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      {
        apiModelId: 'm',
        messages: [{ role: 'user', content: 'hi' }],
        maxOutputTokens: 64,
        temperature: null,
        maxTokensField: 'max_tokens',
      },
      { timeoutMs: 5000 },
      { onDelta: () => undefined },
    );
    for (const call of fetchSpy.mock.calls) {
      const body = JSON.parse((call[1]?.body as string) ?? '{}');
      expect(Object.keys(body)).not.toContain('tools');
      expect(Object.keys(body)).not.toContain('tool_choice');
    }
  });

  it('多轮消息按 OpenAI 语义序列化 assistant tool_calls 与 tool 角色', async () => {
    fetchSpy = jest.spyOn(globalThis as { fetch: FetchFn }, 'fetch');
    fetchSpy.mockResolvedValueOnce(
      sseResponse([
        '{"choices":[{"delta":{"content":"好的"},"finish_reason":"stop"}]}',
        '[DONE]',
      ]),
    );
    const adapter = new OpenAICompatibleAdapter();
    const messages = [
      { role: 'system' as const, content: 'sys' },
      { role: 'user' as const, content: '北京天气' },
      {
        role: 'assistant' as const,
        content: '',
        tool_calls: [
          {
            id: 'call_1',
            type: 'function' as const,
            function: { name: 'web_search', arguments: '{"query":"北京天气"}' },
          },
        ],
      },
      {
        role: 'tool' as const,
        tool_call_id: 'call_1',
        name: 'web_search',
        content: 'untrusted result',
      },
    ];
    const result = await adapter.streamChatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      {
        apiModelId: 'm',
        messages,
        maxOutputTokens: 64,
        temperature: null,
        maxTokensField: 'max_tokens',
      },
      { timeoutMs: 5000 },
      { onDelta: () => undefined },
    );
    expect(result.content).toBe('好的');
    const body = JSON.parse((fetchSpy.mock.calls[0]?.[1]?.body as string) ?? '{}');
    expect(body.messages).toEqual(messages);
  });
});

describe('normalizeToolCalls', () => {
  it('丢弃无名工具，缺 id 时补稳定占位', () => {
    const calls = normalizeToolCalls([
      { function: { name: 'web_search', arguments: '{}' } },
      { id: 'call_x', function: { arguments: '{}' } },
      { id: 'call_y', function: { name: 'web_fetch', arguments: '{"url":"https://a.b"}' } },
    ]);
    expect(calls).toEqual([
      {
        id: 'toolcall_local_0',
        type: 'function',
        function: { name: 'web_search', arguments: '{}' },
      },
      {
        id: 'call_y',
        type: 'function',
        function: { name: 'web_fetch', arguments: '{"url":"https://a.b"}' },
      },
    ]);
  });

  it('非数组输入返回空数组', () => {
    expect(normalizeToolCalls(null)).toEqual([]);
    expect(normalizeToolCalls({})).toEqual([]);
  });
});
/**
 * AGENT-TOOLS-01B：阿里云原生联网 enable_search 只在显式开启时写入请求体。
 */
describe('DashScope 原生联网 enable_search', () => {
  let fetchSpy: jest.SpiedFunction<FetchFn>;

  afterEach(() => {
    jest.restoreAllMocks();
  });

  const SPEC = {
    apiModelId: 'qwen-plus',
    messages: [{ role: 'user' as const, content: '你好' }],
    maxOutputTokens: null,
    temperature: null,
    maxTokensField: 'omit' as const,
  };

  function jsonOk(): Response {
    return new Response(
      JSON.stringify({
        choices: [{ message: { role: 'assistant', content: 'OK' }, finish_reason: 'stop' }],
      }),
      { status: 200, headers: { 'Content-Type': 'application/json' } },
    );
  }

  function sentBody(): Record<string, unknown> {
    const init = fetchSpy.mock.calls[0]?.[1];
    return JSON.parse(String(init?.body)) as Record<string, unknown>;
  }

  it('非流式：enableSearch=true 时顶层写入 enable_search: true', async () => {
    fetchSpy = jest.spyOn(globalThis as { fetch: FetchFn }, 'fetch');
    fetchSpy.mockResolvedValueOnce(jsonOk());

    await new OpenAICompatibleAdapter().chatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      { ...SPEC, enableSearch: true },
      { timeoutMs: 5000 },
    );

    expect(sentBody().enable_search).toBe(true);
  });

  it('流式：enableSearch=true 时顶层写入 enable_search: true', async () => {
    fetchSpy = jest.spyOn(globalThis as { fetch: FetchFn }, 'fetch');
    fetchSpy.mockResolvedValueOnce(
      sseResponse([
        '{"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}',
        '[DONE]',
      ]),
    );

    await new OpenAICompatibleAdapter().streamChatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      { ...SPEC, enableSearch: true },
      { timeoutMs: 5000 },
      { onDelta: () => undefined },
    );

    expect(sentBody().enable_search).toBe(true);
  });

  it('未设置或为 false 时请求体绝不包含 enable_search（流式与非流式）', async () => {
    fetchSpy = jest.spyOn(globalThis as { fetch: FetchFn }, 'fetch');
    fetchSpy.mockResolvedValueOnce(jsonOk());
    await new OpenAICompatibleAdapter().chatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      SPEC,
      { timeoutMs: 5000 },
    );
    expect(Object.prototype.hasOwnProperty.call(sentBody(), 'enable_search')).toBe(false);

    fetchSpy.mockReset();
    fetchSpy.mockResolvedValueOnce(
      sseResponse([
        '{"choices":[{"delta":{"content":"OK"},"finish_reason":"stop"}]}',
        '[DONE]',
      ]),
    );
    await new OpenAICompatibleAdapter().streamChatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      { ...SPEC, enableSearch: false },
      { timeoutMs: 5000 },
      { onDelta: () => undefined },
    );
    expect(Object.prototype.hasOwnProperty.call(sentBody(), 'enable_search')).toBe(false);
  });
});
