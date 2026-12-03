import { afterAll, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { DEFAULT_JME_SETTINGS, type JmeSettings } from '@/types/jme';

/**
 * JME-6 P0：真实 initializeJmeRuntime() 装配路径。
 *
 * 只 mock 最底层的 Token Store 与 Provider Repository，
 * 不使用 setJmeRuntime() 注入来冒充初始化成功。
 */

const TOKEN = 'runtime-test-token-do-not-persist';
const OLD_BASE = 'http://127.0.0.1:8777';
const NEW_BASE = 'http://192.168.31.77:8777';

let mockSettings: JmeSettings = { ...DEFAULT_JME_SETTINGS };

const mockTokenStore = {
  saveJmeToken: jest.fn(async (_token: string) => undefined),
  readJmeToken: jest.fn(async (): Promise<string | null> => TOKEN),
  deleteJmeToken: jest.fn(async () => undefined),
  hasJmeToken: jest.fn(async () => true),
};

const mockGetJmeTokenStore = jest.fn(
  async (): Promise<typeof mockTokenStore> => mockTokenStore,
);

const mockRepo = {
  getJmeSettings: jest.fn(async (): Promise<JmeSettings> => ({ ...mockSettings })),
  setJmeSettings: jest.fn(async (_settings: JmeSettings) => undefined),
};

jest.mock('@/services/repositories/providerRepositoryProvider', () => ({
  getProviderRepository: () => mockRepo,
  initializeProviderRepository: async () => mockRepo,
}));

jest.mock('@/services/security/apiKeyStore', () => ({
  getJmeTokenStore: () => mockGetJmeTokenStore(),
}));

import {
  checkJmeHealth,
  getJmeRuntime,
  getMemoryProvider,
  initializeJmeRuntime,
  refreshJmeRuntime,
  setJmeRuntime,
} from '@/services/jme/jmeProvider';

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

/**
 * This mock emulates a LEGACY JME server: it only has /hybrid-search.
 *
 * JME-MEMORY-CONTEXT-01 made the client fall back to /hybrid-search *only* on
 * 404, so a server that lacks /memories/context must answer 404. Before that
 * change this mock returned `200 {data: []}` for every unknown URL, which no
 * real JME build ever did, and which would now be read as "no relevant
 * memories" rather than "endpoint missing".
 */
function notFoundResponse(): Response {
  return {
    ok: false,
    status: 404,
    headers: new Headers(),
    text: async () => JSON.stringify({ error: { code: 'not_found', message: 'Not Found' } }),
    json: async () => ({ error: { code: 'not_found', message: 'Not Found' } }),
  } as unknown as Response;
}

function responseFor(url: string): Response {
  if (url.includes('/health')) {
    return jsonResponse({
      status: 'ok',
      version: '1.0.0',
      database_connected: true,
      schema_version: 5,
    });
  }
  if (url.includes('/api/v1/memories/context')) {
    return notFoundResponse();
  }
  if (url.includes('hybrid-search')) {
    return jsonResponse({
      data: [
        {
          memory_id: 'm1',
          content: '用户偏好简洁回答',
          summary: null,
          memory_type: 'PROFILE',
          importance: 7,
          confidence: 0.9,
          created_at: '2026-01-01T00:00:00Z',
          score: 0.9,
          sources: ['fts5'],
        },
      ],
      meta: { total: 1 },
      degraded_to_fts: false,
      embedding_model: 'bge',
    });
  }
  if (url.includes('/candidates')) {
    return jsonResponse({ data: [], meta: { total: 0 } });
  }
  if (url.includes('/api/v1/memories/extract')) {
    return jsonResponse({
      conversation_id: 'conv_1',
      engine: 'local',
      candidates: [],
      counts: { PENDING: 0, APPROVED: 0, REJECTED: 0 },
    });
  }
  return jsonResponse({ data: [], meta: { total: 0 } });
}

const mockFetch = jest.fn(
  async (url: string, _init?: RequestInit): Promise<Response> => responseFor(url),
);
const originalFetch = globalThis.fetch;

function fetchUrls(): string[] {
  return mockFetch.mock.calls.map((call) => String(call[0]));
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
  reject: (reason: unknown) => void;
} {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

describe('JME Runtime 真实初始化（P0）', () => {
  beforeEach(() => {
    mockSettings = {
      ...DEFAULT_JME_SETTINGS,
      enabled: true,
      memorySearchEnabled: true,
      autoExtractionEnabled: true,
      baseUrl: OLD_BASE,
      minExtractLength: 4,
    };
    setJmeRuntime(null);
    mockGetJmeTokenStore.mockReset();
    mockGetJmeTokenStore.mockImplementation(async () => mockTokenStore);
    mockRepo.getJmeSettings.mockReset();
    mockRepo.getJmeSettings.mockImplementation(async () => ({ ...mockSettings }));
    mockFetch.mockReset();
    mockFetch.mockImplementation(async (url: string) => responseFor(url));
    globalThis.fetch = mockFetch as unknown as typeof fetch;
  });

  afterAll(() => {
    setJmeRuntime(null);
    globalThis.fetch = originalFetch;
  });

  it('initializeJmeRuntime() 成功后 getJmeRuntime() 返回同一实例，检索与健康检查可用', async () => {
    const built = await initializeJmeRuntime();

    expect(getJmeRuntime()).not.toBeNull();
    expect(getJmeRuntime()).toBe(built);

    const memory = await getMemoryProvider().retrieve({
      userMessage: '我偏好什么回答方式？',
      persona: null,
    });
    expect(memory?.context).toContain('用户偏好简洁回答');
    expect(fetchUrls().some((url) => url.includes('hybrid-search'))).toBe(true);

    const health = await checkJmeHealth();
    expect(health.ok).toBe(true);
    expect(fetchUrls().some((url) => url.startsWith(`${OLD_BASE}/health`))).toBe(true);
  });

  it('initializeJmeRuntime() 幂等：再次调用不重建，Token 不进入可序列化状态', async () => {
    const built = await initializeJmeRuntime();
    const again = await initializeJmeRuntime();

    expect(again).toBe(built);
    expect(mockGetJmeTokenStore).toHaveBeenCalledTimes(1);
    expect(JSON.stringify(built)).not.toContain(TOKEN);
  });

  it('并发初始化只构建一次，且所有调用方拿到同一个 Runtime', async () => {
    const results = await Promise.all([
      initializeJmeRuntime(),
      initializeJmeRuntime(),
      initializeJmeRuntime(),
    ]);

    expect(mockGetJmeTokenStore).toHaveBeenCalledTimes(1);
    expect(results[1]).toBe(results[0]);
    expect(results[2]).toBe(results[0]);
    expect(getJmeRuntime()).toBe(results[0]);
  });

  it('初始化失败后清理 initialization，后续调用可重试成功', async () => {
    mockGetJmeTokenStore.mockImplementationOnce(async () => {
      throw new Error('SecureStore 暂时不可用');
    });

    await expect(initializeJmeRuntime()).rejects.toThrow('SecureStore 暂时不可用');
    expect(getJmeRuntime()).toBeNull();

    const retried = await initializeJmeRuntime();
    expect(retried).not.toBeNull();
    expect(getJmeRuntime()).toBe(retried);
    expect(mockGetJmeTokenStore).toHaveBeenCalledTimes(2);
  });

  it('refreshJmeRuntime() 丢弃旧实例并使用最新配置重建客户端', async () => {
    const first = await initializeJmeRuntime();
    mockSettings = { ...mockSettings, baseUrl: NEW_BASE };

    const refreshed = await refreshJmeRuntime();

    expect(refreshed).not.toBe(first);
    expect(getJmeRuntime()).toBe(refreshed);
    const health = await checkJmeHealth();
    expect(health.ok).toBe(true);
    expect(fetchUrls().some((url) => url.startsWith(`${NEW_BASE}/health`))).toBe(true);
    expect(fetchUrls().some((url) => url.startsWith(`${OLD_BASE}/health`))).toBe(false);

    const memory = await getMemoryProvider().retrieve({
      userMessage: '项目背景',
      persona: null,
    });
    expect(memory).not.toBeNull();
    expect(fetchUrls().some((url) => url.startsWith(NEW_BASE) && url.includes('hybrid-search'))).toBe(true);
  });

  it('旧初始化完成后不能覆盖新配置构建的 Runtime', async () => {
    const oldBuild = deferred<typeof mockTokenStore>();
    const newBuild = deferred<typeof mockTokenStore>();
    mockGetJmeTokenStore
      .mockImplementationOnce(() => oldBuild.promise)
      .mockImplementationOnce(() => newBuild.promise);

    const stale = initializeJmeRuntime();
    mockSettings = { ...mockSettings, baseUrl: NEW_BASE };
    const refreshed = refreshJmeRuntime();

    newBuild.resolve(mockTokenStore);
    const current = await refreshed;
    expect(getJmeRuntime()).toBe(current);

    oldBuild.resolve(mockTokenStore);
    const staleBuilt = await stale;

    expect(getJmeRuntime()).toBe(current);
    expect(getJmeRuntime()).not.toBe(staleBuilt);
    expect(mockGetJmeTokenStore).toHaveBeenCalledTimes(2);
    const health = await checkJmeHealth();
    expect(health.ok).toBe(true);
    expect(fetchUrls().every((url) => !url.startsWith(OLD_BASE))).toBe(true);
  });

  it('refresh 期间旧构建失败不会误清新构建，新 Runtime 仍然生效', async () => {
    const oldBuild = deferred<typeof mockTokenStore>();
    const newBuild = deferred<typeof mockTokenStore>();
    mockGetJmeTokenStore
      .mockImplementationOnce(() => oldBuild.promise)
      .mockImplementationOnce(() => newBuild.promise);

    const stale = initializeJmeRuntime();
    const refreshed = refreshJmeRuntime();

    newBuild.resolve(mockTokenStore);
    const current = await refreshed;
    oldBuild.reject(new Error('旧构建失败'));
    await expect(stale).rejects.toThrow('旧构建失败');

    expect(getJmeRuntime()).toBe(current);
  });

  it('健康检查不再绕过模块级 Runtime 自行初始化', async () => {
    const health = await checkJmeHealth();
    expect(health.ok).toBe(true);
    expect(getJmeRuntime()).not.toBeNull();
    expect(mockGetJmeTokenStore).toHaveBeenCalledTimes(1);
  });
});
