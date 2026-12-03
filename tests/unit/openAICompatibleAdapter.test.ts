import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  OpenAICompatibleAdapter,
  ProviderRequestError,
} from '@/services/providers/openAICompatibleAdapter';
import { createSseParser } from '@/services/providers/sseParser';

/**
 * OpenAICompatibleAdapter 协议测试。全部使用 mock fetch 与
 * sk-test 前缀占位密钥（Secret Scanner 测试路径放行），不发真实网络请求。
 */

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const ENDPOINTS = {
  baseUrl: 'https://api.example.com/v1',
  chatCompletionsPath: '/chat/completions',
  extraHeaders: {},
};

const CREDENTIALS = { bearerKey: 'sk-test-mockkey0123' };

function jsonOk(payload: unknown, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify(payload), {
    status: 200,
    headers: { 'Content-Type': 'application/json', ...headers },
  });
}

const SUCCESS_BODY = {
  id: 'chatcmpl-req-1',
  choices: [
    {
      message: { role: 'assistant', content: 'OK' },
      finish_reason: 'stop',
    },
  ],
  usage: {
    prompt_tokens: 12,
    completion_tokens: 3,
    prompt_tokens_details: { cached_tokens: 5 },
    completion_tokens_details: { reasoning_tokens: 1 },
  },
};

describe('OpenAICompatibleAdapter', () => {
  let fetchSpy: jest.SpiedFunction<FetchFn>;

  beforeEach(() => {
    fetchSpy = jest.spyOn(
      globalThis as { fetch: FetchFn },
      'fetch',
    );
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('成功响应解析内容、finish_reason、usage 与请求 ID', async () => {
    fetchSpy.mockResolvedValueOnce(jsonOk(SUCCESS_BODY));
    const adapter = new OpenAICompatibleAdapter();
    const result = await adapter.chatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      {
        apiModelId: 'test-model',
        messages: [{ role: 'user', content: 'ping' }],
        maxOutputTokens: 512,
        temperature: null,
        maxTokensField: 'max_tokens',
      },
      { timeoutMs: 5000 },
    );

    expect(result.content).toBe('OK');
    expect(result.finishReason).toBe('stop');
    expect(result.providerRequestId).toBe('chatcmpl-req-1');
    expect(result.usage).toEqual({
      inputTokens: 12,
      outputTokens: 3,
      cachedInputTokens: 5,
      reasoningTokens: 1,
    });

    const [url, init] = fetchSpy.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    expect(init.method).toBe('POST');
    const headers = init.headers as Record<string, string>;
    expect(headers.authorization ?? headers.Authorization).toBe(
      `Bearer ${CREDENTIALS.bearerKey}`,
    );
    const body = JSON.parse((init.body ?? '') as string);
    expect(body.model).toBe('test-model');
    expect(body.max_tokens).toBe(512);
    expect(body.stream).toBe(false);
    expect('max_completion_tokens' in body).toBe(false);
    // 红线 #3：默认档请求体绝不能出现 reasoning_effort 键。
    expect(Object.keys(body)).not.toContain('reasoning_effort');
  });

  it('默认档（未传 reasoningEffort）请求体不含 reasoning_effort 键', async () => {
    fetchSpy.mockResolvedValueOnce(jsonOk(SUCCESS_BODY));
    const adapter = new OpenAICompatibleAdapter();
    await adapter.chatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      {
        apiModelId: 'test-model',
        messages: [{ role: 'user', content: 'ping' }],
        maxOutputTokens: 128,
        temperature: null,
        maxTokensField: 'max_tokens',
        reasoningEffort: undefined,
      },
      { timeoutMs: 5000 },
    );

    const body = JSON.parse(
      (fetchSpy.mock.calls[0]?.[1]?.body as string) ?? '{}',
    );
    expect(Object.keys(body)).not.toContain('reasoning_effort');
  });

  it('low / medium / high 档原样写入 reasoning_effort', async () => {
    const adapter = new OpenAICompatibleAdapter();
    for (const effort of ['low', 'medium', 'high'] as const) {
      fetchSpy.mockResolvedValueOnce(jsonOk(SUCCESS_BODY));
      await adapter.chatCompletion(
        ENDPOINTS,
        CREDENTIALS,
        {
          apiModelId: 'test-model',
          messages: [{ role: 'user', content: 'ping' }],
          maxOutputTokens: 128,
          temperature: null,
          maxTokensField: 'max_tokens',
          reasoningEffort: effort,
        },
        { timeoutMs: 5000 },
      );
      const body = JSON.parse(
        (fetchSpy.mock.calls.at(-1)?.[1]?.body as string) ?? '{}',
      );
      expect(body.reasoning_effort).toBe(effort);
    }
  });

  it('max_completion_tokens 字段按模型配置切换', async () => {
    fetchSpy.mockResolvedValueOnce(jsonOk(SUCCESS_BODY));
    const adapter = new OpenAICompatibleAdapter();
    await adapter.chatCompletion(
      ENDPOINTS,
      CREDENTIALS,
      {
        apiModelId: 'm',
        messages: [],
        maxOutputTokens: 64,
        temperature: null,
        maxTokensField: 'max_completion_tokens',
      },
      { timeoutMs: 5000 },
    );
    const body = JSON.parse(
      (fetchSpy.mock.calls[0]?.[1]?.body as string) ?? '{}',
    );
    expect(body.max_completion_tokens).toBe(64);
    expect(body.max_tokens).toBeUndefined();
  });

  it('空模型 ID 在发请求前被拒绝（invalid）', async () => {
    const adapter = new OpenAICompatibleAdapter();
    await expect(
      adapter.chatCompletion(
        ENDPOINTS,
        CREDENTIALS,
        {
          apiModelId: '  ',
          messages: [],
          maxOutputTokens: 8,
          temperature: null,
          maxTokensField: 'max_tokens',
        },
        { timeoutMs: 1000 },
      ),
    ).rejects.toMatchObject({ phase: 'invalid' });
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each([
    [401, 'invalid_api_key', 'Incorrect API key provided'],
    [402, 'insufficient_balance', 'Insufficient Balance'],
    [429, 'rate_limit_exceeded', 'Rate limit reached'],
  ])('HTTP %i 映射为 http 错误并保留厂商 code', async (status, code, message) => {
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: { message, code } }), {
        status,
      }),
    );
    const adapter = new OpenAICompatibleAdapter();
    const error = await adapter
      .chatCompletion(
        ENDPOINTS,
        CREDENTIALS,
        {
          apiModelId: 'm',
          messages: [],
          maxOutputTokens: 8,
          temperature: null,
          maxTokensField: 'max_tokens',
        },
        { timeoutMs: 1000 },
      )
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(ProviderRequestError);
    const requestError = error as unknown as ProviderRequestError;
    expect(requestError.phase).toBe('http');
    expect(requestError.httpStatus).toBe(status);
    expect(requestError.providerCode).toBe(code);
    expect(requestError.message).toContain(message.split(' ')[0]);
  });

  it('网络层失败返回 network 阶段错误', async () => {
    fetchSpy.mockRejectedValueOnce(new TypeError('network down'));
    const adapter = new OpenAICompatibleAdapter();
    await expect(
      adapter.chatCompletion(
        ENDPOINTS,
        CREDENTIALS,
        {
          apiModelId: 'm',
          messages: [],
          maxOutputTokens: 8,
          temperature: null,
          maxTokensField: 'max_tokens',
        },
        { timeoutMs: 1000 },
      ),
    ).rejects.toMatchObject({ phase: 'network' });
  });

  it('超时映射为 timeout 阶段', async () => {
    jest.useFakeTimers();
    fetchSpy.mockImplementationOnce(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal instanceof AbortSignal) {
            signal.addEventListener('abort', () => {
              reject(new DOMException('aborted', 'TimeoutError'));
            });
          }
        }),
    );
    const adapter = new OpenAICompatibleAdapter();
    const pending = adapter
      .chatCompletion(
        ENDPOINTS,
        CREDENTIALS,
        {
          apiModelId: 'm',
          messages: [],
          maxOutputTokens: 8,
          temperature: null,
          maxTokensField: 'max_tokens',
        },
        { timeoutMs: 1000 },
      )
      .catch((caught: unknown) => caught);
    await jest.advanceTimersByTimeAsync(1100);
    const error = (await pending) as unknown as ProviderRequestError;
    jest.useRealTimers();
    expect(error).toBeInstanceOf(ProviderRequestError);
    expect((error as ProviderRequestError).phase).toBe('timeout');
  });

  it('外部 AbortSignal 取消映射为 aborted', async () => {
    const external = new AbortController();
    fetchSpy.mockImplementationOnce(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          const signal = init?.signal;
          if (signal instanceof AbortSignal) {
            signal.addEventListener('abort', () => {
              reject(new DOMException('aborted', 'AbortError'));
            });
          }
        }),
    );
    const adapter = new OpenAICompatibleAdapter();
    const pending = adapter
      .chatCompletion(
        ENDPOINTS,
        CREDENTIALS,
        {
          apiModelId: 'm',
          messages: [],
          maxOutputTokens: 8,
          temperature: null,
          maxTokensField: 'max_tokens',
        },
        { timeoutMs: 10_000, signal: external.signal },
      )
      .catch((caught: unknown) => caught);
    external.abort();
    const error = (await pending) as unknown as ProviderRequestError;
    expect((error as ProviderRequestError).phase).toBe('aborted');
  });

  it('200 但响应体非 JSON 返回 parse 阶段错误', async () => {
    fetchSpy.mockResolvedValueOnce(new Response('<html>oops</html>', { status: 200 }));
    const adapter = new OpenAICompatibleAdapter();
    await expect(
      adapter.chatCompletion(
        ENDPOINTS,
        CREDENTIALS,
        {
          apiModelId: 'm',
          messages: [],
          maxOutputTokens: 8,
          temperature: null,
          maxTokensField: 'max_tokens',
        },
        { timeoutMs: 1000 },
      ),
    ).rejects.toMatchObject({ phase: 'parse' });
  });

  it('错误信息绝不包含 Authorization 头或完整密钥', async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            message:
              'Bad request; sent headers: Authorization: Bearer ' +
              'sk-test-mockkey0123',
            code: 'bad_request',
          },
        }),
        { status: 400 },
      ),
    );
    const adapter = new OpenAICompatibleAdapter();
    const caught = (await adapter
      .chatCompletion(
        ENDPOINTS,
        CREDENTIALS,
        {
          apiModelId: 'm',
          messages: [],
          maxOutputTokens: 8,
          temperature: null,
          maxTokensField: 'max_tokens',
        },
        { timeoutMs: 1000 },
      )
      .catch((error: unknown) => error)) as Error;
    expect(caught).toBeInstanceOf(ProviderRequestError);
    expect(caught.message).not.toContain(CREDENTIALS.bearerKey);
    expect(caught.message).not.toContain('Bearer sk-test-mockkey0123');
    expect(caught.message).toContain('Bearer ***');
  });
});

describe('SSE 解析器（为 T1.6 流式准备）', () => {
  it('解析 delta / finish / usage / [DONE]', () => {
    const parser = createSseParser();
    const events = [
      ...parser.push(
        'data: {"choices":[{"delta":{"content":"你"}}]}\n\n' +
          'data: {"choices":[{"delta":{"content":"好"}}]}\n\n' +
          'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n' +
          'data: {"choices":[],"usage":{"prompt_tokens":7,"completion_tokens":2}}\n\n' +
          'data: [DONE]\n\n',
      ),
      ...parser.end(),
    ];

    expect(events).toEqual([
      { kind: 'delta', content: '你' },
      { kind: 'delta', content: '好' },
      { kind: 'finish', reason: 'stop' },
      {
        kind: 'usage',
        usage: {
          inputTokens: 7,
          outputTokens: 2,
          cachedInputTokens: 0,
          reasoningTokens: 0,
        },
      },
      { kind: 'done' },
    ]);
  });

  it('跨块拆分的 data 行能正确粘合', () => {
    const parser = createSseParser();
    const first = parser.push('data: {"choices":[{"delta":{"content"');
    expect(first).toHaveLength(0);
    const second = parser.push(':"中"}}]}\n\n');
    expect(second).toEqual([{ kind: 'delta', content: '中' }]);
  });

  it('兼容 CRLF 与忽略注释/空行', () => {
    const parser = createSseParser();
    const events = parser.push(': keep-alive\n\r\ndata: [DONE]\r\n');
    expect(events).toEqual([{ kind: 'done' }]);
  });
});
