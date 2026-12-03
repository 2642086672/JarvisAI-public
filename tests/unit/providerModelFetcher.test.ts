import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  fetchProviderModels,
  parseModelIds,
} from '@/services/providers/providerModelFetcher';
import type { ProviderConfig } from '@/types/provider';

type FetchFn = (url: string, init?: RequestInit) => Promise<Response>;

const provider: ProviderConfig = {
  id: 'prv_1',
  name: 'DeepSeek 官方',
  vendorPreset: 'deepseek',
  protocol: 'openai_chat',
  baseUrl: 'https://api.deepseek.example',
  chatCompletionsPath: '/chat/completions',
  modelsPath: '/models',
  enabled: true,
  serviceType: 'pay_as_you_go',
  presetKey: 'deepseek',
  allowInsecureHttp: false,
  supportsStream: true,
  supportsUsage: true,
  supportsStreamUsage: false,
  supportsModelsEndpoint: true,
  health: { status: 'unknown', checkedAt: null, latencyMs: null, errorCode: null },
  sortOrder: 0,
  createdAt: 0,
  updatedAt: 0,
};

describe('parseModelIds', () => {
  it('兼容 data 对象 / data 字符串 / models 三种形态并去重', () => {
    expect(
      parseModelIds({ data: [{ id: 'a' }, { id: 'b' }, { id: 'a' }] }),
    ).toEqual(['a', 'b']);
    expect(parseModelIds({ data: ['x', 'y'] })).toEqual(['x', 'y']);
    expect(parseModelIds({ models: [{ id: 'm1' }] })).toEqual(['m1']);
    expect(parseModelIds({ foo: 1 })).toBeNull();
    expect(parseModelIds(null)).toBeNull();
  });
});

describe('fetchProviderModels', () => {
  let fetchSpy: jest.SpiedFunction<FetchFn>;

  beforeEach(() => {
    fetchSpy = jest.spyOn(globalThis as { fetch: FetchFn }, 'fetch');
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('未保存 Key 时直接返回 no_key，不发请求', async () => {
    const result = await fetchProviderModels(provider, null);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('no_key');
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('无模型列表路径时返回 unsupported', async () => {
    const result = await fetchProviderModels(
      { ...provider, modelsPath: '' },
      'sk-test-abc',
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('unsupported');
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('成功解析模型 ID 并使用 Bearer 认证', async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ data: [{ id: 'm-1' }, { id: 'm-2' }] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      }),
    );
    const result = await fetchProviderModels(provider, 'sk-test-abc12345');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.modelIds).toEqual(['m-1', 'm-2']);
    }
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('https://api.deepseek.example/models');
    expect(init.method).toBe('GET');
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe('Bearer sk-test-abc12345');
  });

  it('401 返回 http 阶段并保留供应商 code', async () => {
    fetchSpy.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          error: { message: 'invalid key', code: 'invalid_api_key' },
        }),
        { status: 401 },
      ),
    );
    const result = await fetchProviderModels(provider, 'sk-test-abc12345');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('http');
      expect(result.httpStatus).toBe(401);
      expect(result.providerCode).toBe('invalid_api_key');
    }
  });

  it('非 JSON / 缺少列表字段返回 parse 阶段', async () => {
    fetchSpy.mockResolvedValueOnce(new Response('<html>', { status: 200 }));
    const first = await fetchProviderModels(provider, 'sk-test-abc12345');
    expect(first.ok).toBe(false);
    if (!first.ok) {
      expect(first.phase).toBe('parse');
    }

    fetchSpy.mockResolvedValueOnce(
      new Response(JSON.stringify({ result: 'ok' }), { status: 200 }),
    );
    const second = await fetchProviderModels(provider, 'sk-test-abc12345');
    expect(second.ok).toBe(false);
    if (!second.ok) {
      expect(second.phase).toBe('parse');
    }
  });

  it('网络错误返回 network 且不泄漏凭据', async () => {
    fetchSpy.mockRejectedValueOnce(
      new TypeError('connect failed: Bearer sk-test-abc12345'),
    );
    const result = await fetchProviderModels(provider, 'sk-test-abc12345');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('network');
      expect(result.message).not.toContain('sk-test-abc12345');
    }
  });

  it('超时返回 timeout', async () => {
    jest.useFakeTimers();
    fetchSpy.mockImplementationOnce(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            reject(new DOMException('aborted', 'TimeoutError'));
          });
        }),
    );
    const pending = fetchProviderModels(provider, 'sk-test-abc12345', {
      timeoutMs: 1000,
    });
    await jest.advanceTimersByTimeAsync(1100);
    const result = await pending;
    jest.useRealTimers();
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('timeout');
    }
  });
});
