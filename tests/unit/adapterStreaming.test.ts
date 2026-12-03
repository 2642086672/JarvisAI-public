import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  OpenAICompatibleAdapter,
  ProviderRequestError,
} from '@/services/providers/openAICompatibleAdapter';

/**
 * T1.6 流式适配测试：fetch 全程 mock（ReadableStream 模拟 SSE），
 * 不发真实请求。
 */

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const ENDPOINTS = {
  baseUrl: 'https://api.example.com/v1',
  chatCompletionsPath: '/chat/completions',
  extraHeaders: {},
};

const MATERIAL = { bearerKey: 'sk-test-stream012345' };

const REQUEST = {
  apiModelId: 'test-model',
  messages: [{ role: 'user' as const, content: '你好' }],
  maxOutputTokens: 128,
  temperature: null,
  maxTokensField: 'max_tokens' as const,
};

function sseResponse(chunks: readonly string[], init?: ResponseInit): Response {
  const encoder = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) {
        controller.enqueue(encoder.encode(chunk));
      }
      controller.close();
    },
  });
  return new Response(stream, {
    status: 200,
    headers: { 'Content-Type': 'text/event-stream' },
    ...init,
  });
}

const SSE_CHUNKS = [
  'data: {"choices":[{"delta":{"content":"你"}}]}\n\n',
  'data: {"choices":[{"delta":{"content":"好"}}]}\n\n',
  'data: {"choices":[{"delta":{},"finish_reason":"stop"}]}\n\n',
  'data: {"choices":[],"usage":{"prompt_tokens":9,"completion_tokens":2,',
  '"prompt_tokens_details":{"cached_tokens":3}}}\n\n',
  'data: [DONE]\n\n',
];

describe('OpenAICompatibleAdapter 流式对话', () => {
  let fetchSpy: jest.SpiedFunction<FetchFn>;

  beforeEach(() => {
    fetchSpy = jest.spyOn(globalThis as { fetch: FetchFn }, 'fetch');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('实时回调 delta，累计内容并解析 finish/usage/[DONE]', async () => {
    fetchSpy.mockResolvedValueOnce(sseResponse(SSE_CHUNKS));
    const adapter = new OpenAICompatibleAdapter();
    const deltas: string[] = [];
    const result = await adapter.streamChatCompletion(
      ENDPOINTS,
      MATERIAL,
      REQUEST,
      { timeoutMs: 5000 },
      { onDelta: (chunk) => deltas.push(chunk) },
    );

    expect(deltas).toEqual(['你', '好']);
    expect(result.content).toBe('你好');
    expect(result.finishReason).toBe('stop');
    expect(result.usage).toEqual({
      inputTokens: 9,
      outputTokens: 2,
      cachedInputTokens: 3,
      reasoningTokens: 0,
    });

    const [url, init] = fetchSpy.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe('https://api.example.com/v1/chat/completions');
    const body = JSON.parse(init.body as string);
    expect(body.stream).toBe(true);
    expect(body.model).toBe('test-model');
    expect(body.max_tokens).toBe(128);
    // 红线 #3：默认档流式请求体不得含 reasoning_effort 键。
    expect(Object.keys(body)).not.toContain('reasoning_effort');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe(`Bearer ${MATERIAL.bearerKey}`);
  });

  it('流式：low / medium / high 档原样写入 reasoning_effort', async () => {
    const adapter = new OpenAICompatibleAdapter();
    for (const effort of ['low', 'medium', 'high'] as const) {
      fetchSpy.mockResolvedValueOnce(sseResponse(SSE_CHUNKS));
      await adapter.streamChatCompletion(
        ENDPOINTS,
        MATERIAL,
        { ...REQUEST, reasoningEffort: effort },
        { timeoutMs: 5000 },
        { onDelta: () => undefined },
      );
      const body = JSON.parse(
        (fetchSpy.mock.calls.at(-1)?.[1]?.body as string) ?? '{}',
      );
      expect(body.reasoning_effort).toBe(effort);
    }
  });

  it('没有 ReadableStream 的响应退回整体读取后解析', async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response(SSE_CHUNKS.join(''), {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );
    const adapter = new OpenAICompatibleAdapter();
    const result = await adapter.streamChatCompletion(
      ENDPOINTS,
      MATERIAL,
      REQUEST,
      { timeoutMs: 5000 },
      { onDelta: () => undefined },
    );
    expect(result.content).toBe('你好');
    expect(result.usage?.inputTokens).toBe(9);
  });

  it('非 2xx（429）映射为 http 错误并保留厂商 code', async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: { message: 'Rate limit reached', code: 'rate_limit_exceeded' },
        }),
        { status: 429 },
      ),
    );
    const adapter = new OpenAICompatibleAdapter();
    const caught = (await adapter
      .streamChatCompletion(
        ENDPOINTS,
        MATERIAL,
        REQUEST,
        { timeoutMs: 5000 },
        { onDelta: () => undefined },
      )
      .catch((error: unknown) => error)) as ProviderRequestError;

    expect(caught).toBeInstanceOf(ProviderRequestError);
    expect(caught.phase).toBe('http');
    expect(caught.httpStatus).toBe(429);
    expect(caught.providerCode).toBe('rate_limit_exceeded');
  });

  it('中途取消：外部 AbortSignal 立即终止并归类 aborted', async () => {
    const encoder = new TextEncoder();
    const controller = new AbortController();
    const stream = new ReadableStream<Uint8Array>({
      start(streamController) {
        streamController.enqueue(
          encoder.encode('data: {"choices":[{"delta":{"content":"半"}}]}\n\n'),
        );
        // 不 close，模拟长连接；取消由 AbortSignal 触发。
        controller.signal.addEventListener('abort', () => {
          streamController.error(new DOMException('aborted', 'AbortError'));
        });
      },
    });
    fetchSpy.mockResolvedValueOnce(
      new Response(stream, {
        status: 200,
        headers: { 'Content-Type': 'text/event-stream' },
      }),
    );

    const adapter = new OpenAICompatibleAdapter();
    const deltas: string[] = [];
    const promise = adapter
      .streamChatCompletion(
        ENDPOINTS,
        MATERIAL,
        REQUEST,
        { timeoutMs: 30_000, signal: controller.signal },
        {
          onDelta: (chunk) => {
            deltas.push(chunk);
            controller.abort();
          },
        },
      )
      .catch((error: unknown) => error);

    const caught = (await promise) as ProviderRequestError;
    expect(deltas).toEqual(['半']);
    expect(caught).toBeInstanceOf(ProviderRequestError);
    expect(caught.phase).toBe('aborted');
  });

  it('流式错误信息不含密钥', async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: {
            message: `bad header Bearer ${MATERIAL.bearerKey}`,
            code: 'bad_request',
          },
        }),
        { status: 400 },
      ),
    );
    const adapter = new OpenAICompatibleAdapter();
    const caught = (await adapter
      .streamChatCompletion(
        ENDPOINTS,
        MATERIAL,
        REQUEST,
        { timeoutMs: 5000 },
        { onDelta: () => undefined },
      )
      .catch((error: unknown) => error)) as Error;
    expect(caught.message).not.toContain(MATERIAL.bearerKey);
  });
});
