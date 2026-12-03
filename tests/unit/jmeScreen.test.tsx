import {
  afterAll,
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  jest,
} from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { DEFAULT_JME_SETTINGS, type JmeSettings } from '@/types/jme';

/**
 * JME-6 P1：/jme 冷启动装配顺序。
 *
 * 页面测试同样走真实 initializeJmeRuntime()，只 mock 最底层依赖与 HTTP。
 */

const TOKEN = 'screen-test-token-do-not-persist';
const BASE = 'http://127.0.0.1:8777';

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
  ...(jest.requireActual('@/services/repositories/providerRepositoryProvider') as Record<
    string,
    unknown
  >),
  getProviderRepository: () => mockRepo,
  initializeProviderRepository: async () => mockRepo,
}));

jest.mock('@/services/security/apiKeyStore', () => ({
  ...(jest.requireActual('@/services/security/apiKeyStore') as Record<
    string,
    unknown
  >),
  getJmeTokenStore: () => mockGetJmeTokenStore(),
}));

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

import JmeScreen from '../../app/jme';
import { useJmeStore } from '@/stores/jmeStore';
import { useJmeManagementStore } from '@/stores/jmeManagementStore';
import { getJmeRuntime, setJmeRuntime } from '@/services/jme/jmeProvider';

const CANDIDATE = {
  id: 'c1',
  conversation_id: 'conv_1',
  memory_type: 'PROFILE',
  content: '用户偏好简洁回答',
  summary: null,
  importance: 7,
  confidence: 0.9,
  status: 'PENDING',
  duplicate_of: null,
  conflicts_with: null,
  extraction_engine: 'local',
  reject_reason: null,
};

const MEMORY = {
  id: 'm1',
  memory_type: 'PROFILE',
  content: '用户偏好简洁回答',
  status: 'ACTIVE',
  importance: 7,
  confidence: 0.9,
  created_at: '2026-01-01T00:00:00Z',
};

function jsonResponse(body: unknown): Response {
  return {
    ok: true,
    status: 200,
    headers: new Headers(),
    text: async () => JSON.stringify(body),
    json: async () => body,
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
  if (url.includes('/api/v1/memories/candidates')) {
    return jsonResponse({ data: [CANDIDATE], meta: { total: 1 } });
  }
  if (url.includes('/api/v1/memories/hybrid-search')) {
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
  if (url.includes('/api/v1/memories')) {
    return jsonResponse({ data: [MEMORY], meta: { total: 1 } });
  }
  return jsonResponse({ data: true });
}

const mockFetch = jest.fn(
  async (url: string, _init?: RequestInit): Promise<Response> => responseFor(url),
);
const originalFetch = globalThis.fetch;

function fetchUrls(): string[] {
  return mockFetch.mock.calls.map((call) => String(call[0]));
}

function candidateRequests(): string[] {
  return fetchUrls().filter((url) => url.includes('/api/v1/memories/candidates'));
}

function deferred<T>(): {
  promise: Promise<T>;
  resolve: (value: T) => void;
} {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

async function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <JmeScreen />
    </SafeAreaProvider>,
  );
}

async function flush(): Promise<void> {
  // 只推进微任务队列，不额外包 act()，避免与 render/waitFor 的内部 act 重叠。
  await Promise.resolve();
  await Promise.resolve();
  await Promise.resolve();
}

describe('/jme 冷启动装配（P1）', () => {
  beforeEach(() => {
    mockSettings = {
      ...DEFAULT_JME_SETTINGS,
      enabled: true,
      memorySearchEnabled: true,
      autoExtractionEnabled: true,
      baseUrl: BASE,
      minExtractLength: 4,
    };
    useJmeStore.getState().reset();
    useJmeManagementStore.getState().reset();
    setJmeRuntime(null);
    mockGetJmeTokenStore.mockReset();
    mockGetJmeTokenStore.mockImplementation(async () => mockTokenStore);
    mockTokenStore.readJmeToken.mockReset();
    mockTokenStore.readJmeToken.mockImplementation(async () => TOKEN);
    mockRepo.getJmeSettings.mockReset();
    mockRepo.getJmeSettings.mockImplementation(async () => ({ ...mockSettings }));
    mockFetch.mockReset();
    mockFetch.mockImplementation(async (url: string) => responseFor(url));
    globalThis.fetch = mockFetch as unknown as typeof fetch;
  });

  afterEach(() => {
    cleanup();
    useJmeStore.getState().reset();
    useJmeManagementStore.getState().reset();
    setJmeRuntime(null);
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it('冷启动直接打开 /jme：无需先进入设置页即可初始化并加载候选', async () => {
    await renderScreen();

    expect(screen.getByText('长期记忆')).toBeTruthy();
    await waitFor(() => expect(candidateRequests().length).toBeGreaterThan(0));
    expect(useJmeStore.getState().isHydrated).toBe(true);
    expect(getJmeRuntime()).not.toBeNull();
    expect(useJmeManagementStore.getState().candidates).toHaveLength(1);
    expect(useJmeManagementStore.getState().error).toBeNull();
  });

  it('Settings hydrate 完成之后才开始初始化 Runtime', async () => {
    const gate = deferred<JmeSettings>();
    mockRepo.getJmeSettings.mockImplementationOnce(() => gate.promise);

    await renderScreen();
    await waitFor(() => expect(mockRepo.getJmeSettings).toHaveBeenCalledTimes(1));
    await flush();

    expect(mockGetJmeTokenStore).not.toHaveBeenCalled();
    expect(getJmeRuntime()).toBeNull();
    expect(candidateRequests()).toHaveLength(0);

    gate.resolve(mockSettings);
    await waitFor(() => expect(getJmeRuntime()).not.toBeNull());
    await waitFor(() => expect(candidateRequests().length).toBeGreaterThan(0));
  });

  it('Runtime 构建完成且 getJmeRuntime() 有效之后才请求候选列表', async () => {
    const gate = deferred<typeof mockTokenStore>();
    mockGetJmeTokenStore.mockImplementationOnce(() => gate.promise);
    const runtimeStateAtRequest: boolean[] = [];
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes('/api/v1/memories/candidates')) {
        runtimeStateAtRequest.push(getJmeRuntime() !== null);
      }
      return responseFor(url);
    });

    await renderScreen();
    await waitFor(() => expect(mockGetJmeTokenStore).toHaveBeenCalledTimes(1));
    await flush();
    expect(candidateRequests()).toHaveLength(0);

    gate.resolve(mockTokenStore);
    await waitFor(() => expect(candidateRequests().length).toBeGreaterThan(0));
    expect(runtimeStateAtRequest.length).toBeGreaterThan(0);
    expect(runtimeStateAtRequest.every(Boolean)).toBe(true);
  });

  it('初始化与健康检查串行，健康检查不与记忆初始化竞争', async () => {
    const order: string[] = [];
    mockRepo.getJmeSettings.mockImplementation(async () => {
      order.push('settings');
      return { ...mockSettings };
    });
    mockGetJmeTokenStore.mockImplementation(async () => {
      order.push('build');
      return mockTokenStore;
    });
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes('/health')) {
        order.push('health');
      } else if (url.includes('/api/v1/memories/candidates')) {
        order.push('candidates');
      }
      return responseFor(url);
    });

    await renderScreen();
    await waitFor(() => expect(candidateRequests().length).toBeGreaterThan(0));

    expect(order.indexOf('settings')).toBeLessThan(order.indexOf('build'));
    expect(order.indexOf('build')).toBeLessThan(order.indexOf('health'));
    expect(order.indexOf('health')).toBeLessThan(order.indexOf('candidates'));
    expect(order.filter((entry) => entry === 'build')).toHaveLength(1);
  });

  it('Token 缺失时显示明确错误且不发起记忆请求', async () => {
    mockTokenStore.readJmeToken.mockImplementation(async () => null);

    await renderScreen();
    await waitFor(() =>
      expect(
        screen.getByText('缺少 JME API Token，请先在设置中填写。'),
      ).toBeTruthy(),
    );
    expect(candidateRequests()).toHaveLength(0);
  });

  it('JME 关闭时不 hydrate 之外的任何请求：不初始化、不健康检查、不加载记忆', async () => {
    mockSettings = { ...mockSettings, enabled: false };

    await renderScreen();
    await waitFor(() => expect(useJmeStore.getState().isHydrated).toBe(true));
    await flush();

    expect(screen.getByText('JME 当前处于关闭状态，开启后才会检索与注入记忆。')).toBeTruthy();
    expect(mockGetJmeTokenStore).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(candidateRequests()).toHaveLength(0);
    expect(getJmeRuntime()).toBeNull();
  });

  it('页面卸载时 hydrate 仍在途：不再初始化、不再请求、无卸载后状态更新', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => undefined);
    const gate = deferred<JmeSettings>();
    mockRepo.getJmeSettings.mockImplementationOnce(() => gate.promise);

    const view = await renderScreen();
    view.unmount();
    gate.resolve(mockSettings);
    await flush();

    expect(mockGetJmeTokenStore).not.toHaveBeenCalled();
    expect(mockFetch).not.toHaveBeenCalled();
    expect(consoleSpy).not.toHaveBeenCalled();
    consoleSpy.mockRestore();
  });

  it('页面卸载时 Runtime 初始化仍在途：不发起候选请求', async () => {
    const gate = deferred<typeof mockTokenStore>();
    mockGetJmeTokenStore.mockImplementationOnce(() => gate.promise);

    const view = await renderScreen();
    await waitFor(() => expect(mockGetJmeTokenStore).toHaveBeenCalledTimes(1));
    view.unmount();
    gate.resolve(mockTokenStore);
    await flush();

    expect(candidateRequests()).toHaveLength(0);
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('切换到记忆列表页签后加载记忆列表，UI 与交互不变', async () => {
    await renderScreen();
    await waitFor(() => expect(candidateRequests().length).toBeGreaterThan(0));

    await fireEvent.press(screen.getByText('记忆列表'));
    await waitFor(() =>
      expect(
        fetchUrls().some((url) =>
          url.includes('/api/v1/memories?') && url.includes('status=ACTIVE'),
        ),
      ).toBe(true),
    );
    expect(useJmeManagementStore.getState().memories).toHaveLength(1);
  });
});
