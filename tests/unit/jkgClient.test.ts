import { describe, expect, it } from '@jest/globals';
import { JkgClient, JkgClientError } from '@/services/jkg/jkgClient';

const BASE = 'http://127.0.0.1:8777';
const TOKEN = 'unit-test-jkg-token-never-leak';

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
  message = 'boom',
  details: unknown = {},
): Response {
  return jsonResponse({ error: { code, message, details } }, status);
}

type Call = { url: string; init: RequestInit | undefined };

function makeClient(
  handler: (url: string, init?: RequestInit) => Response,
): { client: JkgClient; calls: Call[] } {
  const calls: Call[] = [];
  const client = new JkgClient({
    baseUrl: BASE,
    timeoutMs: 2000,
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return handler(url, init);
    },
  });
  return { client, calls };
}

const STATUS = {
  enabled: true,
  enabled_source: 'settings',
  state: 'ready',
  usable: true,
  schema_ready: true,
  missing_tables: [],
  present_tables: ['jkg_nodes', 'jkg_edges', 'jkg_edge_sources'],
  schema_version_expected: 1,
  page_size: 20,
  max_page_size: 100,
  max_scan: 1000,
};

const OVERVIEW = {
  counts: { nodes: 4, edges: 2, sources: 2, invalidated_sources: 0 },
  scanned_edges: 2,
  valid_edges: 2,
  invalid_edges: 0,
  truncated: false,
  orphan_edges: [],
};

function node(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    node_id: 'n1',
    entity_type: 'PERSON',
    name: 'Alice',
    display_name: 'Alice',
    canonical_name: 'Alice',
    normalized_key: 'alice',
    source_memory_id: 'm1',
    status: 'ACTIVE',
    generation: 1,
    metadata: { role: 'engineer' },
    created_at: '2026-11-17T00:00:00Z',
    updated_at: '2026-11-17T00:00:00Z',
    source_memory_status: 'ACTIVE',
    source_memory_valid: true,
    sensitivity: 'PUBLIC',
    name_redacted: false,
    metadata_redacted: false,
    ...overrides,
  };
}

function source(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    source_id: 's1',
    edge_id: 'e1',
    memory_id: 'm1',
    memory_status: 'ACTIVE',
    created_at: '2026-11-17T00:00:00Z',
    invalidated_at: null,
    invalidation_reason: null,
    is_valid: true,
    ...overrides,
  };
}

function edge(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    edge_id: 'e1',
    predicate: 'WORKS_ON',
    relation_type: 'WORKS_ON',
    subject_id: 'n1',
    object_id: 'n2',
    status: 'ACTIVE',
    generation: 1,
    confidence: 0.5,
    metadata: null,
    recorded_at: '2026-11-17T00:00:00Z',
    updated_at: '2026-11-17T00:00:00Z',
    source_count: 1,
    valid_source_count: 1,
    is_valid: true,
    sensitivity: 'PUBLIC',
    metadata_redacted: false,
    sources: [source()],
    ...overrides,
  };
}

function page(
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

describe('JkgClient · URL 与鉴权', () => {
  it('拼接 status 的完整 URL', async () => {
    const { client, calls } = makeClient(() => jsonResponse(STATUS));
    await client.getStatus(TOKEN);
    expect(calls[0]!.url).toBe(`${BASE}/api/v1/jkg/status`);
    expect(calls[0]!.init?.method).toBe('GET');
  });

  it('token 只进 X-API-Token 请求头', async () => {
    const { client, calls } = makeClient(() => jsonResponse(STATUS));
    await client.getStatus(TOKEN);
    const headers = calls[0]!.init?.headers as Record<string, string>;
    expect(headers['X-API-Token']).toBe(TOKEN);
    // 不出现在 URL 里。
    expect(calls[0]!.url).not.toContain(TOKEN);
  });

  it('节点列表带上 page / page_size', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await client.listNodes(TOKEN, { page: 3, pageSize: 50 });
    expect(calls[0]!.url).toBe(
      `${BASE}/api/v1/jkg/nodes?page=3&page_size=50`,
    );
  });

  it('中文搜索词被 encodeURIComponent 编码', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await client.listNodes(TOKEN, { q: '知识图谱' });
    expect(calls[0]!.url).toContain('q=%E7%9F%A5%E8%AF%86%E5%9B%BE%E8%B0%B1');
    // 原始中文不会裸露在 URL 里（fetch 前已编码）。
    expect(calls[0]!.url).not.toContain('知识图谱');
  });

  it('含空格与斜杠的搜索词完整编码', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await client.listNodes(TOKEN, { q: 'a b/c' });
    expect(calls[0]!.url).toContain('q=a%20b%2Fc');
  });

  it('entity_type 过滤参数被发送', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await client.listNodes(TOKEN, { entityType: 'PROJECT' });
    expect(calls[0]!.url).toContain('entity_type=PROJECT');
  });

  it('P1-03：status 过滤参数被发送', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await client.listNodes(TOKEN, { status: 'ACTIVE' });
    expect(calls[0]!.url).toContain('status=ACTIVE');
  });

  it('P1-03：不传 status 时保持后端全量契约（不发该参数）', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await client.listNodes(TOKEN, { page: 1 });
    expect(calls[0]!.url).not.toContain('status=');
  });

  it('节点详情对 id 做编码', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({
        data: {
          node: node(),
          outgoing_edges: [],
          incoming_edges: [],
          sources: [],
          edge_total: 0,
          edges_truncated: false,
        },
      }),
    );
    await client.getNode(TOKEN, 'a/b c');
    expect(calls[0]!.url).toBe(`${BASE}/api/v1/jkg/nodes/a%2Fb%20c`);
  });

  it('邻居列表把方向与分页一起发送', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await client.listNeighbors(TOKEN, 'n1', { direction: 'outgoing', page: 2 });
    expect(calls[0]!.url).toBe(
      `${BASE}/api/v1/jkg/nodes/n1/neighbors?page=2&page_size=20&direction=outgoing`,
    );
  });

  it('关系列表默认不发送 valid_only（交给服务端缺省）', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await client.listEdges(TOKEN);
    expect(calls[0]!.url).not.toContain('valid_only');
  });

  it('relation 列表把 valid_only / predicate / direction 一起发送', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await client.listEdges(TOKEN, {
      validOnly: false,
      predicate: 'KNOWS',
      direction: 'both',
    });
    expect(calls[0]!.url).toContain('predicate=KNOWS');
    expect(calls[0]!.url).toContain('direction=both');
    expect(calls[0]!.url).toContain('valid_only=false');
  });

  it('page_size 上限被钳制到 100', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await client.listNodes(TOKEN, { pageSize: 5000 });
    expect(calls[0]!.url).toContain('page_size=100');
  });

  it('page 下限被钳制到 1', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await client.listNodes(TOKEN, { page: 0 });
    expect(calls[0]!.url).toContain('page=1');
  });
});

describe('JkgClient · 早失败（不发请求）', () => {
  it('缺少 token 时抛 missing_token 且不 fetch', async () => {
    const { client, calls } = makeClient(() => jsonResponse(STATUS));
    await expect(client.getStatus('')).rejects.toMatchObject({
      code: 'missing_token',
    });
    await expect(client.getStatus('   ')).rejects.toMatchObject({
      code: 'missing_token',
    });
    expect(calls).toHaveLength(0);
  });

  it('非法 baseUrl 在构造时就抛错', () => {
    expect(
      () => new JkgClient({ baseUrl: 'ftp://example.com', timeoutMs: 1000 }),
    ).toThrow(JkgClientError);
    expect(
      () => new JkgClient({ baseUrl: '   ', timeoutMs: 1000 }),
    ).toThrow(JkgClientError);
  });

  it('空 nodeId 抛 validation 且不 fetch', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: {} }),
    );
    await expect(client.getNode(TOKEN, '  ')).rejects.toMatchObject({
      code: 'validation',
    });
    expect(calls).toHaveLength(0);
  });

  it('非法 entityType 抛 validation 且不 fetch', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await expect(
      // 故意绕过类型系统，模拟运行时脏值。
      client.listNodes(TOKEN, { entityType: 'ROBOT' as never }),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(calls).toHaveLength(0);
  });

  it('P1-03：非法 status 抛 validation 且不 fetch', async () => {
    const { client, calls } = makeClient(() => jsonResponse(page([])));
    await expect(
      client.listNodes(TOKEN, { status: 'BOGUS' as never }),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(calls).toHaveLength(0);
  });
});

describe('JkgClient · 503 语义映射', () => {
  it('jkg_disabled 映射为 disabled 并保留 serverCode', async () => {
    const { client } = makeClient(() =>
      errorResponse(503, 'jkg_disabled', '知识图谱未启用'),
    );
    const error = await client.getOverview(TOKEN).catch((caught) => caught);
    expect(error).toBeInstanceOf(JkgClientError);
    expect(error.code).toBe('disabled');
    expect(error.status).toBe(503);
    expect(error.serverCode).toBe('jkg_disabled');
  });

  it('jkg_schema_not_ready 映射并带出缺失表', async () => {
    const { client } = makeClient(() =>
      errorResponse(503, 'jkg_schema_not_ready', '表结构未安装', {
        missing: ['jkg_nodes', 'jkg_edges'],
      }),
    );
    const error = await client.getOverview(TOKEN).catch((caught) => caught);
    expect(error.code).toBe('schema_not_ready');
    expect(error.serverCode).toBe('jkg_schema_not_ready');
    expect(error.missingTables).toEqual(['jkg_nodes', 'jkg_edges']);
  });

  it('无业务码的 503 仍算 server 错误', async () => {
    const { client } = makeClient(() => errorResponse(503, 'upstream_down'));
    const error = await client.getOverview(TOKEN).catch((caught) => caught);
    expect(error.code).toBe('server');
    expect(error.status).toBe(503);
  });
});

describe('JkgClient · HTTP 错误映射', () => {
  it('401 → unauthorized', async () => {
    const { client } = makeClient(() => errorResponse(401, 'unauthorized'));
    await expect(client.getStatus(TOKEN)).rejects.toMatchObject({
      code: 'unauthorized',
    });
  });

  it('403 → forbidden', async () => {
    const { client } = makeClient(() => errorResponse(403, 'forbidden'));
    await expect(client.getStatus(TOKEN)).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('404 → not_found', async () => {
    const { client } = makeClient(() => errorResponse(404, 'not_found'));
    await expect(client.getNode(TOKEN, 'x')).rejects.toMatchObject({
      code: 'not_found',
    });
  });

  it('422 → validation', async () => {
    const { client } = makeClient(() => errorResponse(422, 'validation_error'));
    const error = await client.listNodes(TOKEN).catch((caught) => caught);
    expect(error.code).toBe('validation');
    expect(error.status).toBe(422);
  });

  it('500 → server', async () => {
    const { client } = makeClient(() => errorResponse(500, 'internal_error'));
    await expect(client.getStatus(TOKEN)).rejects.toMatchObject({
      code: 'server',
      status: 500,
    });
  });

  it('非 JSON 错误体不会抛解析器异常', async () => {
    const { client } = makeClient(
      () =>
        ({
          ok: false,
          status: 500,
          headers: new Headers(),
          text: async () => '<html>oops</html>',
          json: async () => {
            throw new Error('not json');
          },
        }) as unknown as Response,
    );
    await expect(client.getStatus(TOKEN)).rejects.toMatchObject({
      code: 'server',
      status: 500,
    });
  });

  it('超时 → timeout', async () => {
    const client = new JkgClient({
      baseUrl: BASE,
      timeoutMs: 500,
      fetchImpl: (_url, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener('abort', () => {
            const abortError = new Error('aborted');
            abortError.name = 'AbortError';
            reject(abortError);
          });
        }),
    });
    await expect(client.getStatus(TOKEN)).rejects.toMatchObject({
      code: 'timeout',
    });
  });

  it('网络异常 → network', async () => {
    const client = new JkgClient({
      baseUrl: BASE,
      timeoutMs: 2000,
      fetchImpl: async () => {
        throw new Error('fetch failed');
      },
    });
    await expect(client.getStatus(TOKEN)).rejects.toMatchObject({
      code: 'network',
    });
  });
});

describe('JkgClient · 错误信息不泄漏 token', () => {
  it('错误 message 里没有 token', async () => {
    const { client } = makeClient(() =>
      errorResponse(500, 'boom', `failed with ${TOKEN}`),
    );
    const error = await client.getStatus(TOKEN).catch((caught) => caught);
    expect(error.message).not.toContain(TOKEN);
  });

  it('实例的自有可枚举属性不含 token', () => {
    const { client } = makeClient(() => jsonResponse(STATUS));
    const serialized = JSON.stringify(
      Object.entries(client as unknown as Record<string, unknown>),
    );
    expect(serialized).not.toContain(TOKEN);
  });
});

describe('JkgClient · 响应解析', () => {
  it('status 字段被正确读出', async () => {
    const { client } = makeClient(() => jsonResponse(STATUS));
    const status = await client.getStatus(TOKEN);
    expect(status.state).toBe('ready');
    expect(status.usable).toBe(true);
    expect(status.missingTables).toEqual([]);
    expect(status.maxPageSize).toBe(100);
  });

  it('schema_not_ready 的 status 带出 missing_tables', async () => {
    const { client } = makeClient(() =>
      jsonResponse({
        ...STATUS,
        state: 'schema_not_ready',
        usable: false,
        schema_ready: false,
        missing_tables: ['jkg_nodes'],
      }),
    );
    const status = await client.getStatus(TOKEN);
    expect(status.state).toBe('schema_not_ready');
    expect(status.missingTables).toEqual(['jkg_nodes']);
  });

  it('overview 的计数与 truncated 被读出', async () => {
    const { client } = makeClient(() =>
      jsonResponse({ ...OVERVIEW, truncated: true, scanned_edges: 200 }),
    );
    const overview = await client.getOverview(TOKEN);
    expect(overview.counts.nodes).toBe(4);
    expect(overview.scannedEdges).toBe(200);
    expect(overview.truncated).toBe(true);
  });

  it('节点列表：total 为 null 时保留 null', async () => {
    const { client } = makeClient(() =>
      jsonResponse(
        page([node()], { total: null, total_pages: null, truncated: true }),
      ),
    );
    const result = await client.listNodes(TOKEN);
    expect(result.meta.total).toBeNull();
    expect(result.meta.totalPages).toBeNull();
    expect(result.meta.truncated).toBe(true);
    expect(result.data).toHaveLength(1);
  });

  it('节点列表：total 为 0 时是真正的 0', async () => {
    const { client } = makeClient(() =>
      jsonResponse(page([], { total: 0, total_pages: 0 })),
    );
    const result = await client.listNodes(TOKEN);
    expect(result.meta.total).toBe(0);
  });

  it('节点字段映射完整', async () => {
    const { client } = makeClient(() => jsonResponse(page([node()])));
    const item = (await client.listNodes(TOKEN)).data[0]!;
    expect(item.nodeId).toBe('n1');
    expect(item.name).toBe('Alice');
    expect(item.sensitivity).toBe('PUBLIC');
    expect(item.sourceMemoryValid).toBe(true);
    expect(item.metadata).toEqual({ role: 'engineer' });
  });

  it('未知敏感级按最严格处理', async () => {
    const { client } = makeClient(() =>
      jsonResponse(page([node({ sensitivity: 'SOMETHING_NEW' })])),
    );
    const item = (await client.listNodes(TOKEN)).data[0]!;
    expect(item.sensitivity).toBe('CREDENTIAL');
  });

  it('关系列表带出来源与有效性', async () => {
    const { client } = makeClient(() =>
      jsonResponse(
        page([edge({ is_valid: false, valid_source_count: 0, sources: [source({ is_valid: false, invalidation_reason: 'MEMORY_DELETED' })] })]),
      ),
    );
    const item = (await client.listEdges(TOKEN)).data[0]!;
    expect(item.isValid).toBe(false);
    expect(item.validSourceCount).toBe(0);
    expect(item.sources[0]!.isValid).toBe(false);
    expect(item.sources[0]!.invalidationReason).toBe('MEMORY_DELETED');
  });

  it('关系详情从 data 里解包', async () => {
    const { client } = makeClient(() =>
      jsonResponse({ data: edge({ edge_id: 'e9' }) }),
    );
    const result = await client.getEdge(TOKEN, 'e9');
    expect(result.edgeId).toBe('e9');
  });

  it('节点详情分离出入边', async () => {
    const { client } = makeClient(() =>
      jsonResponse({
        data: {
          node: node(),
          outgoing_edges: [edge({ edge_id: 'out' })],
          incoming_edges: [edge({ edge_id: 'in' })],
          sources: [{ memory_id: 'm1', memory_status: 'ACTIVE', is_valid: true }],
          edge_total: 2,
          edges_truncated: false,
        },
      }),
    );
    const detail = await client.getNode(TOKEN, 'n1');
    expect(detail.outgoingEdges.map((item) => item.edgeId)).toEqual(['out']);
    expect(detail.incomingEdges.map((item) => item.edgeId)).toEqual(['in']);
    expect(detail.sources[0]!.memoryId).toBe('m1');
  });

  it('邻居列表读出方向', async () => {
    const { client } = makeClient(() =>
      jsonResponse(page([{ node: node(), edge: edge(), direction: 'incoming' }])),
    );
    const item = (await client.listNeighbors(TOKEN, 'n1')).data[0]!;
    expect(item.direction).toBe('incoming');
    expect(item.node.name).toBe('Alice');
  });

  it('邻居条目方向为 both 时视为非法响应', async () => {
    const { client } = makeClient(() =>
      jsonResponse(page([{ node: node(), edge: edge(), direction: 'both' }])),
    );
    await expect(client.listNeighbors(TOKEN, 'n1')).rejects.toMatchObject({
      code: 'validation',
    });
  });

  it('缺少 data 的列表响应报 validation', async () => {
    const { client } = makeClient(() =>
      jsonResponse({ meta: { page: 1, page_size: 20 } }),
    );
    await expect(client.listNodes(TOKEN)).rejects.toMatchObject({
      code: 'validation',
    });
  });

  it('非对象响应报 validation', async () => {
    const { client } = makeClient(() => jsonResponse([1, 2, 3]));
    await expect(client.getStatus(TOKEN)).rejects.toMatchObject({
      code: 'validation',
    });
  });

  it('未知 state 报 validation 而不是猜一个', async () => {
    const { client } = makeClient(() =>
      jsonResponse({ ...STATUS, state: 'half_ready' }),
    );
    await expect(client.getStatus(TOKEN)).rejects.toMatchObject({
      code: 'validation',
    });
  });
});

function initTaskJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    task_id: 't1',
    task_type: 'JKG_INIT',
    status: 'RUNNING',
    created_at: '2026-11-20T00:00:00Z',
    updated_at: '2026-11-20T00:00:01Z',
    started_at: '2026-11-20T00:00:00Z',
    finished_at: null,
    mode: 'full',
    batch_size: 20,
    progress: {
      total: 100,
      scanned: 40,
      processed: 38,
      skipped: 1,
      governance_rejected: 2,
      failed: 1,
      nodes_added: 10,
      edges_added: 5,
      sources_added: 12,
      nodes_matched: 3,
      percent: 40,
      phase: 'scanning',
    },
    failures: [{ memory_id: 'm9', error_type: 'ValueError', error_code: 'bad_payload' }],
    failed_total: 1,
    retry_count: 0,
    source_task_id: '',
    error_code: '',
    ...overrides,
  };
}

function initPreviewJson(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    eligible_memories: 7,
    snapshot_at: '2026-11-20T00:00:00Z',
    graph: { nodes: 4, edges: 2, sources: 2 },
    rules_version: 'jkg-init-v1',
    supported_entity_types: ['PERSON', 'PROJECT'],
    supported_relations: ['WORKS_ON'],
    attributes_supported: false,
    p1_available: true,
    notes: ['属性暂不支持'],
    ...overrides,
  };
}

function bodyOf(call: Call): unknown {
  return JSON.parse(String(call.init?.body));
}

describe('JkgClient · 历史建图 · 读取', () => {
  it('preview 映射计数、规则与能力标记', async () => {
    const { client, calls } = makeClient(() => jsonResponse(initPreviewJson()));
    const preview = await client.getInitPreview(TOKEN);
    expect(calls[0]!.url).toBe(`${BASE}/api/v1/jkg/init/preview`);
    expect(calls[0]!.init?.method).toBe('GET');
    expect(preview.eligibleMemories).toBe(7);
    expect(preview.graph).toEqual({ nodes: 4, edges: 2, sources: 2 });
    expect(preview.rulesVersion).toBe('jkg-init-v1');
    expect(preview.supportedRelations).toEqual(['WORKS_ON']);
    expect(preview.attributesSupported).toBe(false);
    expect(preview.p1Available).toBe(true);
  });

  it('preview 缺 p1_available 时保守地视为不可用', async () => {
    const payload = initPreviewJson();
    delete payload.p1_available;
    const { client } = makeClient(() => jsonResponse(payload));
    const preview = await client.getInitPreview(TOKEN);
    expect(preview.p1Available).toBe(false);
  });

  it('preview 缺少 graph 报 validation', async () => {
    const payload = initPreviewJson();
    delete payload.graph;
    const { client } = makeClient(() => jsonResponse(payload));
    await expect(client.getInitPreview(TOKEN)).rejects.toMatchObject({
      code: 'validation',
    });
  });

  it('任务列表带 limit / offset，不带 status 时不发 status', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: [initTaskJson()], total: 1, limit: 5, offset: 10 }),
    );
    const result = await client.listInitTasks(TOKEN, { limit: 5, offset: 10 });
    expect(calls[0]!.url).toBe(`${BASE}/api/v1/jkg/init/tasks?limit=5&offset=10`);
    expect(result.data[0]!.taskId).toBe('t1');
    expect(result.total).toBe(1);
  });

  it('任务列表按状态过滤', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({ data: [], total: 0, limit: 20, offset: 0 }),
    );
    await client.listInitTasks(TOKEN, { status: 'FAILED' });
    expect(calls[0]!.url).toBe(
      `${BASE}/api/v1/jkg/init/tasks?status=FAILED&limit=20&offset=0`,
    );
  });

  it('任务列表的非法状态在发请求前报 validation', async () => {
    const { client, calls } = makeClient(() => jsonResponse({ data: [] }));
    await expect(
      client.listInitTasks(TOKEN, { status: 'DONE' as never }),
    ).rejects.toMatchObject({ code: 'validation' });
    expect(calls).toHaveLength(0);
  });

  it('failures 带 limit / offset 并映射 failed_total', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse({
        task_id: 't1',
        failed_total: 3,
        failures: [{ memory_id: 'm1', error_type: 'E', error_code: 'c1' }],
        limit: 100,
        offset: 0,
      }),
    );
    const page = await client.getInitFailures(TOKEN, 't1');
    expect(calls[0]!.url).toBe(
      `${BASE}/api/v1/jkg/init/tasks/t1/failures?limit=100&offset=0`,
    );
    expect(page.failedTotal).toBe(3);
    expect(page.failures[0]).toEqual({
      memoryId: 'm1',
      errorType: 'E',
      errorCode: 'c1',
    });
  });
});

describe('JkgClient · 历史建图 · 写操作的方法与 body', () => {
  it('create 发送 POST JSON body，批大小被钳制到 1–100', async () => {
    const { client, calls } = makeClient(() => jsonResponse(initTaskJson(), 201));
    await client.createInitTask(TOKEN, { batchSize: 500 });
    expect(calls[0]!.url).toBe(`${BASE}/api/v1/jkg/init/tasks`);
    expect(calls[0]!.init?.method).toBe('POST');
    expect(bodyOf(calls[0]!)).toEqual({ batch_size: 100, mode: 'full' });
    const headers = calls[0]!.init?.headers as Record<string, string>;
    expect(headers['Content-Type']).toBe('application/json');
    expect(headers['X-API-Token']).toBe(TOKEN);
  });

  it('create 缺省批大小为 20，0 被钳制到 1', async () => {
    const { client, calls } = makeClient(() => jsonResponse(initTaskJson(), 201));
    await client.createInitTask(TOKEN);
    expect(bodyOf(calls[0]!)).toEqual({ batch_size: 20, mode: 'full' });
    await client.createInitTask(TOKEN, { batchSize: 0 });
    expect(bodyOf(calls[1]!)).toEqual({ batch_size: 1, mode: 'full' });
  });

  it('token 不进入 create 的 body', async () => {
    const { client, calls } = makeClient(() => jsonResponse(initTaskJson(), 201));
    await client.createInitTask(TOKEN);
    expect(String(calls[0]!.init?.body)).not.toContain(TOKEN);
  });

  it('run 发送 POST 并带 max_batches，缺省为 1，上限为 20', async () => {
    const { client, calls } = makeClient(() => jsonResponse(initTaskJson()));
    await client.runInitTask(TOKEN, 't1');
    expect(calls[0]!.url).toBe(`${BASE}/api/v1/jkg/init/tasks/t1/run?max_batches=1`);
    expect(calls[0]!.init?.method).toBe('POST');
    expect(calls[0]!.init?.body).toBeUndefined();
    await client.runInitTask(TOKEN, 't1', { maxBatches: 99 });
    expect(calls[1]!.url).toContain('max_batches=20');
  });

  it('pause / resume / cancel / retry 分别走各自的 POST 路径', async () => {
    const { client, calls } = makeClient(() => jsonResponse(initTaskJson()));
    await client.pauseInitTask(TOKEN, 't1');
    await client.resumeInitTask(TOKEN, 't1');
    await client.cancelInitTask(TOKEN, 't1');
    await client.retryInitTask(TOKEN, 't1');
    expect(calls.map((call) => call.url)).toEqual([
      `${BASE}/api/v1/jkg/init/tasks/t1/pause`,
      `${BASE}/api/v1/jkg/init/tasks/t1/resume`,
      `${BASE}/api/v1/jkg/init/tasks/t1/cancel`,
      `${BASE}/api/v1/jkg/init/tasks/t1/retry`,
    ]);
    expect(calls.every((call) => call.init?.method === 'POST')).toBe(true);
  });

  it('retry-failed 接受 201 并映射为新任务', async () => {
    const { client, calls } = makeClient(() =>
      jsonResponse(initTaskJson({ task_id: 't2', mode: 'retry', source_task_id: 't1' }), 201),
    );
    const task = await client.retryFailedInitTask(TOKEN, 't1');
    expect(calls[0]!.url).toBe(`${BASE}/api/v1/jkg/init/tasks/t1/retry-failed`);
    expect(calls[0]!.init?.method).toBe('POST');
    expect(task.taskId).toBe('t2');
    expect(task.mode).toBe('retry');
    expect(task.sourceTaskId).toBe('t1');
  });

  it('任务 ID 做路径编码', async () => {
    const { client, calls } = makeClient(() => jsonResponse(initTaskJson()));
    await client.runInitTask(TOKEN, 'a/b c');
    expect(calls[0]!.url).toBe(
      `${BASE}/api/v1/jkg/init/tasks/a%2Fb%20c/run?max_batches=1`,
    );
  });

  it('空任务 ID 在发请求前报 validation', async () => {
    const { client, calls } = makeClient(() => jsonResponse(initTaskJson()));
    await expect(client.pauseInitTask(TOKEN, '   ')).rejects.toMatchObject({
      code: 'validation',
    });
    await expect(client.getInitFailures(TOKEN, '')).rejects.toMatchObject({
      code: 'validation',
    });
    expect(calls).toHaveLength(0);
  });

  it('写操作缺少 token 时不发请求', async () => {
    const { client, calls } = makeClient(() => jsonResponse(initTaskJson()));
    await expect(client.createInitTask('')).rejects.toMatchObject({
      code: 'missing_token',
    });
    expect(calls).toHaveLength(0);
  });
});

describe('JkgClient · 历史建图 · 容错映射', () => {
  it('缺失 progress 时各计数与百分比为 0，phase 为 null', async () => {
    const payload = initTaskJson();
    delete payload.progress;
    const { client } = makeClient(() => jsonResponse(payload));
    const result = await client.pauseInitTask(TOKEN, 't1');
    expect(result.progress).toMatchObject({
      total: 0,
      scanned: 0,
      processed: 0,
      percent: 0,
      phase: null,
    });
  });

  it('非法计数（字符串、负数）归零，百分比封顶 100，未知字段忽略', async () => {
    const payload = initTaskJson({
      unknown_future_field: { anything: true },
      progress: {
        total: 'abc',
        processed: -3,
        skipped: null,
        percent: 250,
        phase: 'mystery',
      },
    });
    const { client } = makeClient(() => jsonResponse(payload));
    const task = await client.pauseInitTask(TOKEN, 't1');
    expect(task.progress.total).toBe(0);
    expect(task.progress.processed).toBe(0);
    expect(task.progress.skipped).toBe(0);
    expect(task.progress.percent).toBe(100);
    expect(task.progress.phase).toBeNull();
  });

  it('未知任务状态与模式报 validation，不猜测', async () => {
    const { client } = makeClient(() =>
      jsonResponse(initTaskJson({ status: 'SLEEPING' })),
    );
    await expect(client.pauseInitTask(TOKEN, 't1')).rejects.toMatchObject({
      code: 'validation',
    });
    const { client: client2 } = makeClient(() =>
      jsonResponse(initTaskJson({ mode: 'turbo' })),
    );
    await expect(client2.pauseInitTask(TOKEN, 't1')).rejects.toMatchObject({
      code: 'validation',
    });
  });

  it('任务 JSON 非对象报 validation', async () => {
    const { client } = makeClient(() => jsonResponse([initTaskJson()]));
    await expect(client.pauseInitTask(TOKEN, 't1')).rejects.toMatchObject({
      code: 'validation',
    });
  });
});

describe('JkgClient · 历史建图 · 错误码映射', () => {
  it('503 jkg_disabled 在建图时映射为 disabled', async () => {
    const { client } = makeClient(() => errorResponse(503, 'jkg_disabled'));
    const error = await client.createInitTask(TOKEN).catch((caught) => caught);
    expect(error.code).toBe('disabled');
    expect(error.serverCode).toBe('jkg_disabled');
  });

  it('503 jkg_schema_not_ready 保留缺失表', async () => {
    const { client } = makeClient(() =>
      errorResponse(503, 'jkg_schema_not_ready', 'x', { missing: ['jkg_nodes'] }),
    );
    const error = await client.getInitPreview(TOKEN).catch((caught) => caught);
    expect(error.code).toBe('schema_not_ready');
    expect(error.missingTables).toEqual(['jkg_nodes']);
  });

  it('409 p1_schema_missing 保留服务端码，映射为 conflict', async () => {
    const { client } = makeClient(() =>
      errorResponse(409, 'p1_schema_missing', 'P1 任务表缺失'),
    );
    const error = await client.createInitTask(TOKEN).catch((caught) => caught);
    expect(error.code).toBe('conflict');
    expect(error.status).toBe(409);
    expect(error.serverCode).toBe('p1_schema_missing');
  });

  it('409 jkg_init_invalid_state 与 jkg_init_conflict 保留服务端码', async () => {
    const { client } = makeClient(() =>
      errorResponse(409, 'jkg_init_invalid_state', '状态不允许'),
    );
    const error = await client.resumeInitTask(TOKEN, 't1').catch((caught) => caught);
    expect(error.serverCode).toBe('jkg_init_invalid_state');
    const { client: client2 } = makeClient(() =>
      errorResponse(409, 'jkg_init_conflict', '冲突'),
    );
    const error2 = await client2.createInitTask(TOKEN).catch((caught) => caught);
    expect(error2.serverCode).toBe('jkg_init_conflict');
  });

  it('404 jkg_init_task_not_found 映射为 not_found 并保留服务端码', async () => {
    const { client } = makeClient(() => errorResponse(404, 'jkg_init_task_not_found'));
    const error = await client.runInitTask(TOKEN, 'nope').catch((caught) => caught);
    expect(error.code).toBe('not_found');
    expect(error.serverCode).toBe('jkg_init_task_not_found');
  });

  it('服务端回显 token 的错误文案被擦除', async () => {
    const { client } = makeClient(() =>
      errorResponse(409, 'jkg_init_conflict', `busy for ${TOKEN}`),
    );
    const error = await client.createInitTask(TOKEN).catch((caught) => caught);
    expect(error.message).not.toContain(TOKEN);
  });
});
