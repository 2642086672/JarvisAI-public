import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

const mockInitialize = jest.fn<() => Promise<unknown>>();
const mockReadLink = jest.fn<() => Promise<unknown>>();

jest.mock('@/services/jme/jmeProvider', () => ({
  initializeJmeRuntime: () => mockInitialize(),
}));

jest.mock('@/services/security/apiKeyStore', () => ({
  getDesktopLinkStore: async () => ({
    readLink: () => mockReadLink(),
  }),
}));

jest.mock('@/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import { useJkgStore } from '@/stores/jkgStore';
import type { JkgInitTask, JkgNode, JkgOverview, JkgPageMeta } from '@/types/jkg';

const BASE = 'http://127.0.0.1:8777';
const TOKEN = 'unit-test-jkg-store-token';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

function errorResponse(
  status: number,
  code: string,
  details: unknown = {},
): Response {
  return jsonResponse({ error: { code, message: 'boom', details } }, status);
}

const DESKTOP_OVERVIEW_READY = {
  enabled: true,
  state: 'ready',
  status: 'ready',
  node_count: 4,
  edge_count: 2,
  memory_count: 10,
  active_memory_count: 8,
  source_count: 2,
  entity_counts: { PERSON: 1, PROJECT: 2, EVENT: 1 },
  updated_at: '2026-12-03T12:00:00Z',
};

const OVERVIEW = {
  counts: { nodes: 4, edges: 2, sources: 2, invalidated_sources: 0 },
  scanned_edges: 2,
  valid_edges: 2,
  invalid_edges: 0,
  truncated: false,
  orphan_edges: [],
};

function pageOf(
  data: unknown[],
  meta: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    data,
    meta: {
      page: 1,
      page_size: 20,
      total: data.length,
      total_pages: 1,
      truncated: false,
      scanned: null,
      candidate_total: null,
      ...meta,
    },
  };
}

function makeNode(id: string, name = 'Alice'): Record<string, unknown> {
  return {
    node_id: id,
    entity_type: 'PERSON',
    name,
    display_name: name,
    canonical_name: name,
    normalized_key: name.toLowerCase(),
    source_memory_id: 'm1',
    status: 'ACTIVE',
    generation: 1,
    metadata: null,
    created_at: null,
    updated_at: null,
    source_memory_status: 'ACTIVE',
    source_memory_valid: true,
    sensitivity: 'PUBLIC',
    name_redacted: false,
    metadata_redacted: false,
  };
}

type FetchPlan = (url: string) => Response;

/**
 * 类型正确的 store 侧 fixture。
 *
 * 上面的 `makeNode` / `OVERVIEW` 描述的是**服务端 JSON 形状**（snake_case），
 * 而 `setState` 需要的是已经映射过的 UI 形状。两者混用会让测试看似通过、
 * 实则灌入错误结构，所以这里显式分开。
 */
function nodeFixture(id: string, overrides: Partial<JkgNode> = {}): JkgNode {
  return {
    nodeId: id,
    entityType: 'PERSON',
    name: 'Alice',
    displayName: 'Alice',
    canonicalName: 'Alice',
    normalizedKey: 'alice',
    sourceMemoryId: 'm1',
    status: 'ACTIVE',
    generation: 1,
    metadata: null,
    createdAt: null,
    updatedAt: null,
    sourceMemoryStatus: 'ACTIVE',
    sourceMemoryValid: true,
    sensitivity: 'PUBLIC',
    nameRedacted: false,
    metadataRedacted: false,
    ...overrides,
  };
}

function overviewFixture(overrides: Partial<JkgOverview> = {}): JkgOverview {
  return {
    counts: { nodes: 4, edges: 2, sources: 2, invalidatedSources: 0 },
    scannedEdges: 2,
    validEdges: 2,
    invalidEdges: 0,
    truncated: false,
    orphanEdges: [],
    ...overrides,
  };
}

function metaFixture(overrides: Partial<JkgPageMeta> = {}): JkgPageMeta {
  return {
    page: 1,
    pageSize: 20,
    total: 1,
    totalPages: 1,
    truncated: false,
    scanned: null,
    candidateTotal: null,
    ...overrides,
  };
}

/**
 * 装一个假的 JME runtime：settings + token + 全局 fetch。
 *
 * `fetchImpl` 换成 jest.fn 以便断言"disabled 时不发数据请求"。
 */
function installRuntime(fetchImpl: (url: string, init?: RequestInit) => Response) {
  const fetchMock = jest.fn(async (url: string, init?: RequestInit) =>
    fetchImpl(url, init),
  ) as unknown as jest.Mock<(...args: unknown[]) => unknown>;
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  mockReadLink.mockResolvedValue({
    baseUrl: BASE,
    deviceToken: TOKEN,
    deviceId: 'dev-1',
    deviceName: 'Desktop',
  });
  mockInitialize.mockResolvedValue({
    getSettings: async () => ({
      enabled: true,
      baseUrl: BASE,
      timeoutMs: 2000,
    }),
    tokenStore: { readJmeToken: async () => TOKEN },
  });
  return fetchMock;
}

function installUnlinkedRuntime() {
  const fetchMock = jest.fn(async () => jsonResponse(DESKTOP_OVERVIEW_READY));
  globalThis.fetch = fetchMock as unknown as typeof fetch;
  mockReadLink.mockResolvedValue(null);
  mockInitialize.mockResolvedValue({
    getSettings: async () => ({
      enabled: false,
      baseUrl: BASE,
      timeoutMs: 2000,
    }),
    tokenStore: { readJmeToken: async () => TOKEN },
  });
  return fetchMock;
}

const realFetch = globalThis.fetch;

beforeEach(() => {
  useJkgStore.getState().reset();
  mockInitialize.mockReset();
  mockReadLink.mockReset();
});

afterEach(() => {
  globalThis.fetch = realFetch;
});

describe('JkgStore · disabled', () => {
  it('phase 变成 disabled 且不发任何数据请求', async () => {
    const fetchMock = installRuntime(() =>
      jsonResponse({ ...DESKTOP_OVERVIEW_READY, state: 'disabled', enabled: false }),
    );

    await useJkgStore.getState().refreshStatus();

    const state = useJkgStore.getState();
    expect(state.phase).toBe('disabled');
    expect(state.error).toBeNull();
    // 只请求了 /api/v1/jme/jkg/overview，没有 /nodes。
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]![0]).toContain('/api/v1/jme/jkg/overview');
  });

  it('disabled 时清空上一次的数据，不冒充当前事实', async () => {
    // 先灌入"上一次"的数据。
    useJkgStore.setState({
      overview: overviewFixture(),
      nodes: [nodeFixture('n1')],
      nodeTotal: 1,
      nodeMeta: metaFixture(),
      edges: [],
      edgeTotal: 3,
      selectedNode: null,
    });

    installRuntime(() =>
      jsonResponse({ ...DESKTOP_OVERVIEW_READY, state: 'disabled', enabled: false }),
    );
    await useJkgStore.getState().refreshStatus();

    const state = useJkgStore.getState();
    expect(state.overview).toBeNull();
    expect(state.nodes).toEqual([]);
    expect(state.nodeTotal).toBeNull();
    expect(state.edges).toEqual([]);
    expect(state.edgeTotal).toBeNull();
  });

  it('不在 ready 态时 loadNodes 直接返回，不发请求', async () => {
    useJkgStore.setState({ phase: 'disabled' });
    const fetchMock = installRuntime(() => jsonResponse(pageOf([])));

    await useJkgStore.getState().loadNodes({ page: 1 });

    expect(fetchMock).not.toHaveBeenCalled();
    expect(useJkgStore.getState().nodes).toEqual([]);
  });

  it('未配对电脑端时进入 offline 且 phase 保持 idle', async () => {
    const fetchMock = installUnlinkedRuntime();
    await useJkgStore.getState().refreshStatus();
    const state = useJkgStore.getState();
    expect(state.phase).toBe('idle');
    expect(state.offline).toBe(true);
    expect(state.error).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe('JkgStore · schema_not_ready', () => {
  it('phase 变成 schema_not_ready 并清空旧数据', async () => {
    const fetchMock = installRuntime(() =>
      jsonResponse({
        ...DESKTOP_OVERVIEW_READY,
        state: 'schema_not_ready',
      }),
    );

    await useJkgStore.getState().refreshStatus();

    const state = useJkgStore.getState();
    expect(state.phase).toBe('schema_not_ready');
    expect(state.status?.schemaReady).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('schema_not_ready 时清空旧数据', async () => {
    useJkgStore.setState({
      overview: overviewFixture(),
      nodes: [nodeFixture('n1')],
      nodeTotal: 1,
    });
    installRuntime(() =>
      jsonResponse({ ...DESKTOP_OVERVIEW_READY, state: 'schema_not_ready' }),
    );

    await useJkgStore.getState().refreshStatus();

    expect(useJkgStore.getState().overview).toBeNull();
    expect(useJkgStore.getState().nodes).toEqual([]);
    expect(useJkgStore.getState().nodeTotal).toBeNull();
  });
});

describe('JkgStore · ready', () => {
  const readyPlan: FetchPlan = (url) => {
    if (url.includes('/jme/jkg/overview')) {
      return jsonResponse(DESKTOP_OVERVIEW_READY);
    }
    if (url.includes('/overview')) {
      return jsonResponse(OVERVIEW);
    }
    if (url.includes('/nodes')) {
      return jsonResponse(pageOf([makeNode('n1'), makeNode('n2', 'Bob')]));
    }
    if (url.includes('/edges')) {
      return jsonResponse(pageOf([]));
    }
    return jsonResponse({});
  };

  it('refreshStatus 之后 phase 是 ready 并保留 status', async () => {
    installRuntime(readyPlan);
    await useJkgStore.getState().refreshStatus();
    const state = useJkgStore.getState();
    expect(state.phase).toBe('ready');
    expect(state.status?.state).toBe('ready');
    expect(state.error).toBeNull();
  });

  it('loadOverview 读出真实计数', async () => {
    installRuntime(readyPlan);
    await useJkgStore.getState().refreshStatus();
    await useJkgStore.getState().loadOverview();
    expect(useJkgStore.getState().overview?.counts.nodes).toBe(4);
  });

  it('loadNodes 读出列表与 total', async () => {
    installRuntime(readyPlan);
    await useJkgStore.getState().refreshStatus();
    await useJkgStore.getState().loadNodes({ page: 1 });
    const state = useJkgStore.getState();
    expect(state.nodes).toHaveLength(2);
    expect(state.nodeTotal).toBe(2);
    expect(state.loading).toBe(false);
  });

  it('P1-03：节点列表默认携带 status=ACTIVE', async () => {
    const urls: string[] = [];
    installRuntime((url) => {
      urls.push(url);
      return readyPlan(url);
    });
    await useJkgStore.getState().refreshStatus();
    await useJkgStore.getState().loadNodes({ page: 1 });
    const nodeCall = urls.find((url) => url.includes('/nodes'));
    expect(nodeCall).toBeDefined();
    expect(nodeCall).toContain('status=ACTIVE');
    expect(useJkgStore.getState().nodeQuery.status).toBe('ACTIVE');
  });

  it('P1-03：显式切换 INVALID 时透传对应状态', async () => {
    const urls: string[] = [];
    installRuntime((url) => {
      urls.push(url);
      return readyPlan(url);
    });
    await useJkgStore.getState().refreshStatus();
    await useJkgStore.getState().loadNodes({ page: 1, status: 'INVALID' });
    const nodeCall = urls.filter((url) => url.includes('/nodes')).pop();
    expect(nodeCall).toContain('status=INVALID');
    expect(nodeCall).not.toContain('status=ACTIVE');
    expect(useJkgStore.getState().nodeQuery.status).toBe('INVALID');
  });

  it('P1-03：翻页沿用当前状态筛选', async () => {
    const urls: string[] = [];
    installRuntime((url) => {
      urls.push(url);
      return readyPlan(url);
    });
    await useJkgStore.getState().refreshStatus();
    await useJkgStore.getState().loadNodes({ page: 1, status: 'INVALID' });
    await useJkgStore.getState().loadNodes({ page: 2 });
    const nodeCall = urls.filter((url) => url.includes('/nodes')).pop();
    expect(nodeCall).toContain('page=2');
    expect(nodeCall).toContain('status=INVALID');
  });

  it('total 为 null 时 store 保留 null 而不是 0', async () => {
    installRuntime((url) => {
      if (url.includes('/status')) {
        return jsonResponse(DESKTOP_OVERVIEW_READY);
      }
      return jsonResponse(pageOf([], { total: null, total_pages: null, truncated: true }));
    });
    await useJkgStore.getState().refreshStatus();
    await useJkgStore.getState().loadEdges({ page: 1 });
    const state = useJkgStore.getState();
    expect(state.edgeTotal).toBeNull();
    expect(state.edgeMeta?.truncated).toBe(true);
  });

  it('selectNode 读出节点详情', async () => {
    installRuntime((url) => {
      if (url.includes('/status')) {
        return jsonResponse(DESKTOP_OVERVIEW_READY);
      }
      if (url.includes('/nodes/n1')) {
        return jsonResponse({
          data: {
            node: makeNode('n1'),
            outgoing_edges: [],
            incoming_edges: [],
            sources: [],
            edge_total: 0,
            edges_truncated: false,
          },
        });
      }
      return jsonResponse(OVERVIEW);
    });
    await useJkgStore.getState().refreshStatus();
    await useJkgStore.getState().selectNode('n1');
    const state = useJkgStore.getState();
    expect(state.selectedNode?.node.nodeId).toBe('n1');
    expect(state.detailLoading).toBe(false);
  });
});

describe('JkgStore · 错误态', () => {
  it('status 请求失败时 phase=error 且文案可读', async () => {
    installRuntime(() => errorResponse(500, 'internal_error'));
    await useJkgStore.getState().refreshStatus();
    const state = useJkgStore.getState();
    expect(state.phase).toBe('error');
    expect(state.error).toBe('JKG 后端返回错误（HTTP 500），请稍后重试。');
    expect(state.status).toBeNull();
  });

  it('网络异常时进入 offline 态且不抛未捕获错误', async () => {
    globalThis.fetch = jest.fn(async () => {
      throw new Error('fetch failed');
    }) as unknown as typeof fetch;
    mockReadLink.mockResolvedValue({
      baseUrl: BASE,
      deviceToken: TOKEN,
      deviceId: 'dev-1',
      deviceName: 'Desktop',
    });
    mockInitialize.mockResolvedValue({
      getSettings: async () => ({ enabled: true, baseUrl: BASE, timeoutMs: 2000 }),
      tokenStore: { readJmeToken: async () => TOKEN },
    });

    await useJkgStore.getState().refreshStatus();

    const state = useJkgStore.getState();
    expect(state.offline).toBe(true);
    expect(state.phase).toBe('idle');
    expect(state.error).toBeNull();
  });

  it('节点列表失败时清空列表并进入 error', async () => {
    installRuntime((url) => {
      if (url.includes('/jme/jkg/overview')) {
        return jsonResponse(DESKTOP_OVERVIEW_READY);
      }
      return errorResponse(500, 'internal_error');
    });
    await useJkgStore.getState().refreshStatus();
    await useJkgStore.getState().loadNodes({ page: 1 });
    const state = useJkgStore.getState();
    expect(state.phase).toBe('error');
    expect(state.nodes).toEqual([]);
    expect(state.nodeTotal).toBeNull();
  });

  it('错误文案里不含 token', async () => {
    installRuntime(() =>
      jsonResponse(
        { error: { code: 'boom', message: `server saw ${TOKEN}`, details: {} } },
        500,
      ),
    );
    await useJkgStore.getState().refreshStatus();
    expect(useJkgStore.getState().error).not.toContain(TOKEN);
  });

  it('clearError 只清错误不伪造数据', async () => {
    installRuntime(() => errorResponse(500, 'internal_error'));
    await useJkgStore.getState().refreshStatus();
    expect(useJkgStore.getState().error).not.toBeNull();
    useJkgStore.getState().clearError();
    const state = useJkgStore.getState();
    expect(state.error).toBeNull();
    // phase 仍停在 error：清个提示不等于修好了。
    expect(state.phase).toBe('error');
  });
});

describe('JkgStore · 并发与 reset', () => {
  it('过期响应被丢弃：先发后到的慢响应不覆盖新结果', async () => {
    let resolveFirst: (response: Response) => void = () => undefined;
    let nodeCallCount = 0;

    installRuntime((url) => {
      if (url.includes('/jme/jkg/overview')) {
        return jsonResponse(DESKTOP_OVERVIEW_READY);
      }
      nodeCallCount += 1;
      if (nodeCallCount === 1) {
        // 第一次请求挂起，模拟慢响应。
        return new Promise<Response>((resolve) => {
          resolveFirst = resolve;
        }) as unknown as Response;
      }
      return jsonResponse(pageOf([makeNode('n2', 'Fast')], { total: 1 }));
    });

    await useJkgStore.getState().refreshStatus();

    // 先发慢请求，不 await。
    const slow = useJkgStore.getState().loadNodes({ page: 1 });
    // 再发快请求并等它完成。
    await useJkgStore.getState().loadNodes({ page: 2 });

    expect(useJkgStore.getState().nodes[0]?.name).toBe('Fast');

    // 现在放行慢响应：它必须被丢弃。
    resolveFirst(jsonResponse(pageOf([makeNode('n1', 'Slow')], { total: 1 })));
    await slow;

    const state = useJkgStore.getState();
    expect(state.nodes[0]?.name).toBe('Fast');
    expect(state.nodes).toHaveLength(1);
  });

  it('reset 回到 idle 并清空一切', async () => {
    installRuntime(() => jsonResponse(DESKTOP_OVERVIEW_READY));
    await useJkgStore.getState().refreshStatus();
    expect(useJkgStore.getState().phase).toBe('ready');

    useJkgStore.getState().reset();

    const state = useJkgStore.getState();
    expect(state.phase).toBe('idle');
    expect(state.status).toBeNull();
    expect(state.overview).toBeNull();
    expect(state.nodes).toEqual([]);
    expect(state.error).toBeNull();
  });

  it('刷新状态会使在途的数据请求失效', async () => {
    installRuntime((url) => {
      if (url.includes('/jme/jkg/overview')) {
        return jsonResponse(DESKTOP_OVERVIEW_READY);
      }
      return jsonResponse({
        ...OVERVIEW,
        counts: { nodes: 99, edges: 2, sources: 2, invalidated_sources: 0 },
      });
    });
    await useJkgStore.getState().refreshStatus();
    const pending = useJkgStore.getState().loadOverview();
    // 状态刷新会递增 overview 的请求号。
    await useJkgStore.getState().refreshStatus();
    await pending;
    // 在途的 loadOverview (99) 被丢弃，保留 refreshStatus 的值 (4)。
    expect(useJkgStore.getState().overview?.counts.nodes).toBe(4);
  });
});

const INIT_PREVIEW = {
  eligible_memories: 7,
  snapshot_at: '2026-11-20T00:00:00Z',
  graph: { nodes: 4, edges: 2, sources: 2 },
  rules_version: 'jkg-init-v1',
  supported_entity_types: ['PERSON'],
  supported_relations: ['WORKS_ON'],
  attributes_supported: false,
  p1_available: true,
  notes: [],
};

function initTaskJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    task_id: 't1',
    task_type: 'JKG_INIT',
    status: 'PENDING',
    created_at: '2026-11-20T00:00:00Z',
    updated_at: '2026-11-20T00:00:00Z',
    started_at: null,
    finished_at: null,
    mode: 'full',
    batch_size: 20,
    progress: { total: 10, scanned: 0, processed: 0, percent: 0, phase: null },
    failures: [],
    failed_total: 0,
    retry_count: 0,
    source_task_id: '',
    error_code: '',
    ...overrides,
  };
}

function taskState(overrides: Partial<JkgInitTask> = {}): JkgInitTask {
  return {
    taskId: 't1',
    taskType: 'JKG_INIT',
    status: 'COMPLETED',
    createdAt: null,
    updatedAt: null,
    startedAt: null,
    finishedAt: null,
    mode: 'full',
    batchSize: 20,
    progress: {
      total: 0,
      scanned: 0,
      processed: 0,
      skipped: 0,
      governanceRejected: 0,
      failed: 0,
      nodesAdded: 0,
      edgesAdded: 0,
      sourcesAdded: 0,
      nodesMatched: 0,
      percent: 0,
      phase: null,
    },
    failures: [],
    failedTotal: 1,
    retryCount: 0,
    sourceTaskId: '',
    errorCode: '',
    ...overrides,
  };
}

describe('JkgStore · 历史建图 · 预览与列表', () => {
  it('loadInitPreview 读出预览，且不改变 phase 与图数据', async () => {
    installRuntime((url) => {
      if (url.includes('/jme/jkg/overview')) {
        return jsonResponse(DESKTOP_OVERVIEW_READY);
      }
      if (url.includes('/nodes')) {
        return jsonResponse(pageOf([makeNode('n1')]));
      }
      if (url.includes('/init/preview')) {
        return jsonResponse(INIT_PREVIEW);
      }
      return jsonResponse(OVERVIEW);
    });
    await useJkgStore.getState().refreshStatus();
    await useJkgStore.getState().loadNodes({ page: 1 });
    await useJkgStore.getState().loadInitPreview();

    const state = useJkgStore.getState();
    expect(state.initPreview?.eligibleMemories).toBe(7);
    expect(state.initPreview?.graph.nodes).toBe(4);
    expect(state.initPreview?.p1Available).toBe(true);
    expect(state.initLoading).toBe(false);
    expect(state.initError).toBeNull();
    expect(state.phase).toBe('ready');
    expect(state.nodes).toHaveLength(1);
  });

  it('loadInitPreview 失败只写 initError，不把页面切成 error 态', async () => {
    installRuntime((url) => {
      if (url.includes('/jme/jkg/overview')) {
        return jsonResponse(DESKTOP_OVERVIEW_READY);
      }
      if (url.includes('/nodes')) {
        return jsonResponse(pageOf([makeNode('n1')]));
      }
      if (url.includes('/init/preview')) {
        return errorResponse(500, 'internal_error');
      }
      return jsonResponse(OVERVIEW);
    });
    await useJkgStore.getState().refreshStatus();
    await useJkgStore.getState().loadNodes({ page: 1 });
    await useJkgStore.getState().loadInitPreview();

    const state = useJkgStore.getState();
    expect(state.initPreview).toBeNull();
    expect(state.initError).toBe('JKG 后端返回错误（HTTP 500），请稍后重试。');
    expect(state.phase).toBe('ready');
    expect(state.nodes).toHaveLength(1);
  });

  it('loadInitTasks 取列表，并把最新任务设为当前任务', async () => {
    installRuntime((url) => {
      if (url.includes('/jme/jkg/overview')) {
        return jsonResponse(DESKTOP_OVERVIEW_READY);
      }
      return jsonResponse({
        data: [initTaskJson({ task_id: 'newest', status: 'PAUSED' })],
        total: 1,
        limit: 20,
        offset: 0,
      });
    });
    await useJkgStore.getState().loadInitTasks();

    const state = useJkgStore.getState();
    expect(state.initTasks).toHaveLength(1);
    expect(state.initTask?.taskId).toBe('newest');
    expect(state.initTask?.status).toBe('PAUSED');
  });

  it('loadInitTasks 保留仍在列表中的当前任务的最新版本', async () => {
    useJkgStore.setState({ initTask: taskState({ taskId: 't1', status: 'PAUSED' }) });
    installRuntime((url) => {
      if (url.includes('/status')) {
        return jsonResponse(DESKTOP_OVERVIEW_READY);
      }
      return jsonResponse({
        data: [initTaskJson({ task_id: 't2', status: 'COMPLETED' }), initTaskJson({ task_id: 't1', status: 'RUNNING' })],
        total: 2,
        limit: 20,
        offset: 0,
      });
    });
    await useJkgStore.getState().loadInitTasks();
    expect(useJkgStore.getState().initTask?.status).toBe('RUNNING');
  });
});

describe('JkgStore · 历史建图 · 创建与运行', () => {
  it('createInitTask 成功后设为当前任务，且只发一次 POST', async () => {
    const fetchMock = installRuntime(() =>
      jsonResponse(initTaskJson({ task_id: 't1', status: 'PENDING' }), 201),
    );
    const task = await useJkgStore.getState().createInitTask(20);

    expect(task?.taskId).toBe('t1');
    const state = useJkgStore.getState();
    expect(state.initTask?.status).toBe('PENDING');
    expect(state.initRunning).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(`${BASE}/api/v1/jkg/init/tasks`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(String(init.body))).toEqual({ batch_size: 20, mode: 'full' });
  });

  it('runInitTask 只调用一次 API（max_batches=1），RUNNING 时保持运行态', async () => {
    const fetchMock = installRuntime(() =>
      jsonResponse(initTaskJson({ task_id: 't1', status: 'RUNNING' })),
    );
    const task = await useJkgStore.getState().runInitTask('t1');

    expect(task?.status).toBe('RUNNING');
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(
      `${BASE}/api/v1/jkg/init/tasks/t1/run?max_batches=1`,
    );
    expect(useJkgStore.getState().initRunning).toBe(true);
  });

  it('runInitTask 遇到终态后退出运行态', async () => {
    installRuntime(() => jsonResponse(initTaskJson({ task_id: 't1', status: 'COMPLETED' })));
    await useJkgStore.getState().runInitTask('t1');
    const state = useJkgStore.getState();
    expect(state.initTask?.status).toBe('COMPLETED');
    expect(state.initRunning).toBe(false);
  });

  it('runInitTask 失败只写 initError，不清图数据也不进入 error 态', async () => {
    useJkgStore.setState({
      phase: 'ready',
      nodes: [nodeFixture('n1')],
      nodeTotal: 1,
    });
    installRuntime(() => errorResponse(409, 'jkg_init_invalid_state'));

    const task = await useJkgStore.getState().runInitTask('t1');

    const state = useJkgStore.getState();
    expect(task).toBeNull();
    expect(state.initError).toBe('建图任务当前状态不允许该操作，请刷新后重试。');
    expect(state.initRunning).toBe(false);
    expect(state.phase).toBe('ready');
    expect(state.nodes).toHaveLength(1);
  });

  it('p1_schema_missing 映射为可读文案', async () => {
    installRuntime(() => errorResponse(409, 'p1_schema_missing'));
    const task = await useJkgStore.getState().createInitTask(20);
    expect(task).toBeNull();
    expect(useJkgStore.getState().initError).toBe('P1 任务表未安装，暂不能建图。');
  });

  it('pauseInitTask 更新当前任务并退出运行态', async () => {
    useJkgStore.setState({ initRunning: true });
    installRuntime(() => jsonResponse(initTaskJson({ task_id: 't1', status: 'PAUSED' })));
    await useJkgStore.getState().pauseInitTask('t1');
    const state = useJkgStore.getState();
    expect(state.initTask?.status).toBe('PAUSED');
    expect(state.initRunning).toBe(false);
  });

  it('错误文案里不含 token', async () => {
    installRuntime(() =>
      jsonResponse(
        { error: { code: 'jkg_init_conflict', message: `busy ${TOKEN}`, details: {} } },
        409,
      ),
    );
    await useJkgStore.getState().createInitTask(20);
    expect(useJkgStore.getState().initError).not.toContain(TOKEN);
  });
});

describe('JkgStore · 历史建图 · 失败明细与重置', () => {
  it('loadInitFailures 只写入仍是当前任务的失败明细', async () => {
    useJkgStore.setState({ initTask: taskState({ taskId: 't1' }) });
    installRuntime(() =>
      jsonResponse({
        task_id: 't1',
        failed_total: 1,
        failures: [{ memory_id: 'm9', error_type: 'E', error_code: 'bad' }],
        limit: 100,
        offset: 0,
      }),
    );
    await useJkgStore.getState().loadInitFailures('t1');
    expect(useJkgStore.getState().initFailures).toEqual([
      { memoryId: 'm9', errorType: 'E', errorCode: 'bad' },
    ]);

    // 任务已切换：旧任务的失败明细不得落地。
    useJkgStore.setState({ initTask: taskState({ taskId: 't2' }), initFailures: [] });
    await useJkgStore.getState().loadInitFailures('t1');
    expect(useJkgStore.getState().initFailures).toEqual([]);
  });

  it('reset 清空历史建图状态', async () => {
    useJkgStore.setState({
      initPreview: null,
      initTask: taskState(),
      initError: 'x',
      initRunning: true,
    });
    useJkgStore.getState().reset();
    const state = useJkgStore.getState();
    expect(state.initTask).toBeNull();
    expect(state.initError).toBeNull();
    expect(state.initRunning).toBe(false);
    expect(state.initFailures).toEqual([]);
  });

  it('reset 使在途的建图响应失效', async () => {
    let resolveRun: ((response: Response) => void) | null = null;
    installRuntime((url) => {
      if (url.includes('/status')) {
        return jsonResponse(DESKTOP_OVERVIEW_READY);
      }
      return new Promise<Response>((resolve) => {
        resolveRun = resolve;
      }) as unknown as Response;
    });

    const pending = useJkgStore.getState().runInitTask('t1');
    while (resolveRun === null) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    useJkgStore.getState().reset();
    (resolveRun as (response: Response) => void)(
      jsonResponse(initTaskJson({ task_id: 't1', status: 'RUNNING' })),
    );
    await pending;

    expect(useJkgStore.getState().initTask).toBeNull();
  });
});
