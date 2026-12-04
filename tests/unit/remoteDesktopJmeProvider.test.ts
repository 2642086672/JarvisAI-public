import { describe, expect, it } from '@jest/globals';
import {
  normalizeRemoteBaseUrl,
  REMOTE_JME_PATH,
  RemoteDesktopJmeProvider,
} from '@/services/memory/remoteDesktopJmeProvider';
import { MemoryProviderError } from '@/services/memory/types';

/**
 * V2-UNIFIED 模块 A / Lane 1B 远端 provider 契约测试。
 *
 * 这里守的是三条安全红线，而不是 happy path：
 * 1. 令牌只出现在 Authorization 头里，绝不进 URL 或错误信息；
 * 2. 网络/鉴权故障归一为固定中文文案的 ``MemoryProviderError``；
 * 3. 「连不上」是合法状态（connected:false），不是异常。
 */

const TOKEN = 'tok-secret-value-123';
const BASE = 'http://192.168.1.23:7890';

type Call = { url: string; init: RequestInit };

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

function makeProvider(
  handler: (call: Call) => Promise<Response>,
  overrides: Partial<{ baseUrl: string; token: string | null }> = {},
): { provider: RemoteDesktopJmeProvider; calls: Call[] } {
  const calls: Call[] = [];
  const tokenOverride: string | null | undefined = 'token' in overrides ? overrides.token : undefined;
  const provider = new RemoteDesktopJmeProvider({
    baseUrl: overrides.baseUrl ?? BASE,
    getToken: async () => (tokenOverride === undefined ? TOKEN : tokenOverride),
    fetchImpl: async (url, init) => {
      const call = { url, init: init ?? {} };
      calls.push(call);
      return handler(call);
    },
    timeoutMs: 1000,
  });
  return { provider, calls };
}

describe('normalizeRemoteBaseUrl', () => {
  it('accepts http and https and strips trailing slashes', () => {
    expect(normalizeRemoteBaseUrl('http://10.0.0.2:7890/')).toBe('http://10.0.0.2:7890');
    expect(normalizeRemoteBaseUrl('  https://desk.local  ')).toBe('https://desk.local');
  });

  it('rejects anything that is not http(s)', () => {
    for (const bad of ['', '   ', 'ftp://x', '192.168.1.2:7890', 'javascript:alert(1)']) {
      expect(normalizeRemoteBaseUrl(bad)).toBeNull();
    }
  });
});

describe('RemoteDesktopJmeProvider request shaping', () => {
  it('puts the token in the header and never in the URL', async () => {
    const { provider, calls } = makeProvider(async () =>
      jsonResponse(200, { connected: true, memoryCount: 3, pendingSyncCount: 1 }),
    );
    await provider.getStatus();
    expect(calls).toHaveLength(1);
    const call = calls[0] as Call;
    expect(call.url).not.toContain(TOKEN);
    expect(call.url).toBe(`${BASE}${REMOTE_JME_PATH}/status`);
    expect((call.init.headers as Record<string, string>).Authorization).toBe(`Bearer ${TOKEN}`);
  });

  it('maps snake_case wire fields to the unified model', async () => {
    const { provider } = makeProvider(async () =>
      jsonResponse(200, {
        data: [
          {
            id: 'm1',
            content: '电脑端记忆',
            summary: '摘要',
            memory_type: 'PROJECT',
            importance: 7,
            confidence: 0.9,
            status: 'ACTIVE',
            created_at: '2026-12-01T00:00:00Z',
            updated_at: '2026-12-02T00:00:00Z',
          },
        ],
        meta: { total: 1, limit: 50, offset: 0 },
        degraded_to_fts: true,
      }),
    );
    const page = await provider.listMemories();
    expect(page.total).toBe(1);
    expect(page.degraded).toBe(true);
    expect(page.items[0]).toMatchObject({
      id: 'm1',
      memoryType: 'PROJECT',
      importance: 7,
      createdAt: '2026-12-01T00:00:00Z',
    });
  });

  it('drops malformed rows instead of inventing fields', async () => {
    const { provider } = makeProvider(async () =>
      jsonResponse(200, {
        data: [{ id: 'ok', content: 'fine' }, { content: 'no id' }, 'garbage', null],
        meta: { total: 4 },
      }),
    );
    const page = await provider.listMemories();
    expect(page.items).toHaveLength(1);
    expect(page.items[0]?.id).toBe('ok');
    // total 来自服务端，不用过滤后的条数覆盖它。
    expect(page.total).toBe(4);
  });

  it('sends only the fields present in a patch', async () => {
    const { provider, calls } = makeProvider(async () =>
      jsonResponse(200, { data: { id: 'm1', content: 'x', memory_type: 'SEMANTIC' } }),
    );
    await provider.updateMemory('m1', { importance: 9 });
    const body = JSON.parse(String(calls[0]?.init.body));
    expect(body).toEqual({ importance: 9 });
    expect(calls[0]?.init.method).toBe('PATCH');
  });

  it('encodes ids so a slash cannot escape the path', async () => {
    const { provider, calls } = makeProvider(async () => jsonResponse(200, { deleted: true }));
    await provider.deleteMemory('a/b?c');
    expect(calls[0]?.url).toBe(`${BASE}${REMOTE_JME_PATH}/memories/a%2Fb%3Fc`);
  });

  it('forwards list filters as query parameters', async () => {
    const { provider, calls } = makeProvider(async () =>
      jsonResponse(200, { data: [], meta: { total: 0 } }),
    );
    await provider.searchMemories('杭州', {
      limit: 10,
      offset: 5,
      memoryType: 'PROJECT',
      status: 'ACTIVE',
    });
    const url = new URL(String(calls[0]?.url));
    expect(url.searchParams.get('q')).toBe('杭州');
    expect(url.searchParams.get('limit')).toBe('10');
    expect(url.searchParams.get('offset')).toBe('5');
    expect(url.searchParams.get('memory_type')).toBe('PROJECT');
    expect(url.searchParams.get('status')).toBe('ACTIVE');
  });
});

describe('RemoteDesktopJmeProvider error mapping', () => {
  it('returns connected:false rather than throwing when unreachable', async () => {
    const { provider } = makeProvider(async () => {
      throw new Error('ECONNREFUSED 192.168.1.23:7890');
    });
    await expect(provider.getStatus()).resolves.toEqual({
      mode: 'remote_desktop',
      connected: false,
      memoryCount: 0,
      pendingSyncCount: 0,
    });
  });

  it('maps HTTP statuses to stable error codes without echoing the body', async () => {
    const cases: Array<[number, string]> = [
      [400, 'bad_request'],
      [401, 'unauthorized'],
      [404, 'not_found'],
      [409, 'conflict'],
      [500, 'server_error'],
    ];
    for (const [status, code] of cases) {
      const { provider } = makeProvider(async () =>
        jsonResponse(status, { error: { message: `leaky detail for ${status}` } }),
      );
      await expect(provider.listMemories()).rejects.toMatchObject({ code });
      // 错误信息是固定中文文案，不含服务端原文，也不含令牌。
      const error = await provider
        .listMemories()
        .then(() => null)
        .catch((caught: unknown) => caught as MemoryProviderError);
      expect(error).not.toBeNull();
      expect(error?.message).not.toContain('leaky');
      expect(error?.message).not.toContain(TOKEN);
    }
  });

  it('reports invalid_response when the body is not JSON', async () => {
    const { provider } = makeProvider(
      async () =>
        ({
          ok: true,
          status: 200,
          json: async () => {
            throw new SyntaxError('Unexpected token <');
          },
        }) as unknown as Response,
    );
    await expect(provider.listMemories()).rejects.toMatchObject({
      code: 'invalid_response',
    });
  });

  it('rejects a missing token before any network call', async () => {
    const { provider, calls } = makeProvider(async () => jsonResponse(200, {}), {
      token: null,
    });
    await expect(provider.listMemories()).rejects.toMatchObject({ code: 'unauthorized' });
    expect(calls).toHaveLength(0);
  });

  it('rejects an unusable base url before any network call', async () => {
    const { provider, calls } = makeProvider(async () => jsonResponse(200, {}), {
      baseUrl: 'ftp://nope',
    });
    await expect(provider.listMemories()).rejects.toMatchObject({ code: 'not_configured' });
    expect(calls).toHaveLength(0);
  });

  it('maps an aborted request to timeout', async () => {
    const { provider } = makeProvider(async (call) => {
      // 真实 fetch 在 abort 时抛出 AbortError；这里直接模拟该形状。
      if ((call.init.signal as AbortSignal | undefined)?.aborted) {
        const error = new Error('aborted');
        error.name = 'AbortError';
        throw error;
      }
      const error = new Error('aborted');
      error.name = 'AbortError';
      throw error;
    });
    await expect(provider.listMemories()).rejects.toMatchObject({ code: 'timeout' });
  });
});

describe('RemoteDesktopJmeProvider pushBatch', () => {
  it('normalizes a sync receipt', async () => {
    const { provider, calls } = makeProvider(async () =>
      jsonResponse(200, {
        inserted: 2,
        updated: 1,
        unchanged: 3,
        skipped: 0,
        errors: ['one: bad_request', 42],
      }),
    );
    const result = await provider.pushBatch([{ id: 'a', content: 'x' }]);
    expect(result).toEqual({
      inserted: 2,
      updated: 1,
      unchanged: 3,
      skipped: 0,
      // 非字符串条目被丢弃，不会污染调用方的错误列表。
      errors: ['one: bad_request'],
    });
    const body = JSON.parse(String(calls[0]?.init.body));
    expect(body.records).toHaveLength(1);
  });

  it('short-circuits an empty batch without a request', async () => {
    const { provider, calls } = makeProvider(async () => jsonResponse(200, {}));
    const result = await provider.pushBatch([]);
    expect(result.inserted).toBe(0);
    expect(calls).toHaveLength(0);
  });

  it('clamps negative or non-numeric counters to zero', async () => {
    const { provider } = makeProvider(async () =>
      jsonResponse(200, { inserted: -5, updated: 'many', unchanged: null, skipped: 1.9 }),
    );
    const result = await provider.pushBatch([{ id: 'a' }]);
    expect(result.inserted).toBe(0);
    expect(result.updated).toBe(0);
    expect(result.unchanged).toBe(0);
    expect(result.skipped).toBe(1);
  });
});
