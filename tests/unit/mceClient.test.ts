import { describe, expect, it, jest } from '@jest/globals';
import { JmeClient, JmeClientError } from '@/services/jme/jmeClient';

/**
 * MCE-01A：`/api/v1/mce/resolve` 与 `/api/v1/mce/status` 的传输契约。
 *
 * 这些用例只验证客户端映射：请求必须 snake_case、Token 只在请求头、
 * 响应字段不能被猜测或伪造。真实服务端行为由后端测试覆盖。
 */

const BASE = 'http://127.0.0.1:8777';
const TOKEN = 'unit-test-mce-token-never-leak';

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
  message: string,
): Response {
  const body = { error: { code, message, details: { code } } };
  return {
    ok: false,
    status,
    headers: new Headers(),
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

type MockFetch = jest.Mock & typeof fetch;

function item(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return {
    memory_id: 'm1',
    kind: 'DECISION',
    content: '项目使用 SQLite 存储',
    summary: null,
    importance: 7,
    confidence: 0.9,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-02-01T00:00:00Z',
    relevance: 0.88,
    decision_key: 'storage',
    decision_status: 'CONFIRMED',
    superseded_by: null,
    decision_reasons: ['用户明确确认'],
    injected: true,
    truncated: false,
    ...overrides,
  };
}

function resolvePayload(overrides: Record<string, unknown> = {}) {
  return {
    project_context: {
      project_id: 'project-1',
      project_name: 'JarvisAI',
      project_status: 'ACTIVE',
      stage: item({ memory_id: 'stage-1', kind: 'STAGE', content: '处于开发阶段' }),
      completed_items: [
        item({ memory_id: 'done-1', kind: 'COMPLETED', content: '完成登录页' }),
      ],
      confirmed_decisions: [item()],
      tentative_items: [
        item({
          memory_id: 'tent-1',
          kind: 'TENTATIVE',
          decision_status: 'TENTATIVE',
          content: '可能改用 Postgres',
        }),
      ],
      superseded_decisions: [
        item({
          memory_id: 'old-1',
          kind: 'DECISION',
          decision_status: 'SUPERSEDED',
          content: '旧方案使用 JSON 文件',
          injected: false,
        }),
      ],
      open_risks: [item({ memory_id: 'risk-1', kind: 'RISK', content: '同步延迟' })],
      next_steps: [
        item({ memory_id: 'next-1', kind: 'NEXT_STEP', content: '补充离线测试' }),
      ],
      background_items: [
        item({ memory_id: 'bg-1', kind: 'NOTE', content: '团队两人' }),
      ],
      related_knowledge: [
        {
          node_id: 'n1',
          entity_type: 'PROJECT',
          name: 'JarvisAI',
          predicate: 'uses',
          direction: 'out',
          neighbor_id: 'n2',
          neighbor_name: 'SQLite',
          neighbor_entity_type: 'TECH',
          confidence: 0.8,
          valid_source_count: 2,
          source_memory_ids: ['m1'],
        },
      ],
      sources: [
        {
          memory_id: 'm1',
          kind: 'DECISION',
          updated_at: '2026-02-01T00:00:00Z',
          injected: true,
        },
      ],
      excluded: {
        scanned: 12,
        other_project: 3,
        no_project: 1,
        expired: 2,
        sensitive: 1,
        filtered: 4,
        irrelevant: 2,
        duplicate: 0,
        superseded: 1,
        budget_dropped: 2,
        cap_dropped: 0,
        jkg_nodes_scanned: 5,
        jkg_edges_rejected: 1,
      },
      jkg_state: 'ready',
      jkg_enriched: true,
      jkg_reason: 'ok',
      generated_at: '2026-02-02T00:00:00Z',
      truncated: true,
      scan_truncated: false,
    },
    rendered_context: '[MCE 长期项目上下文]\nm1',
    resolution_version: 'mce-v1',
    token_estimate: 321,
    budget_max_tokens: 1200,
    shell_tokens: 80,
    dropped_by_budget: 2,
    truncated: true,
    empty_reason: null,
    read_only: true,
    ...overrides,
  };
}

describe('JmeClient.resolveProjectContext', () => {
  it('POST 到 /api/v1/mce/resolve，请求体使用 snake_case 与请求头 Token', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse(resolvePayload()),
    ) as unknown as MockFetch;
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });

    await client.resolveProjectContext(TOKEN, {
      query: '  当前阶段是什么？  ',
      projectId: '  project-1  ',
      conversationId: 'conv-1',
      limit: 7,
      maxTokens: 900,
      includeJkg: false,
      includeSuperseded: true,
      timeoutMs: 321,
    });

    const [url, init] = (fetchImpl as unknown as jest.Mock).mock.calls[0] as [
      string,
      { method: string; body: string; headers: Record<string, string> },
    ];
    expect(url).toBe(`${BASE}/api/v1/mce/resolve`);
    expect(init.method).toBe('POST');
    expect(init.headers['X-API-Token']).toBe(TOKEN);
    expect(JSON.parse(init.body)).toEqual({
      query: '当前阶段是什么？',
      project_id: 'project-1',
      conversation_id: 'conv-1',
      limit: 7,
      max_tokens: 900,
      include_jkg: false,
      include_superseded: true,
    });
  });

  it('空查询合法，project_id 为空时发送 null', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse(resolvePayload({ rendered_context: '' })),
    ) as unknown as MockFetch;
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });

    await client.resolveProjectContext(TOKEN, {
      query: '   ',
      projectId: '   ',
    });

    const init = (fetchImpl as unknown as jest.Mock).mock.calls[0]?.[1] as {
      body: string;
    };
    const body = JSON.parse(init.body) as Record<string, unknown>;
    expect(body.query).toBe('');
    expect(body.project_id).toBeNull();
    expect(body.limit).toBe(20);
    expect(body.max_tokens).toBe(1200);
    expect(body.include_jkg).toBe(true);
    expect(body.include_superseded).toBe(false);
  });

  it('limit 与 max_tokens 被限制在服务端契约范围内', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse(resolvePayload()),
    ) as unknown as MockFetch;
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });

    await client.resolveProjectContext(TOKEN, {
      query: 'q',
      projectId: 'p',
      limit: 999,
      maxTokens: 1,
    });
    await client.resolveProjectContext(TOKEN, {
      query: 'q',
      projectId: 'p',
      limit: 0,
      maxTokens: 99_999,
    });

    const bodies = (fetchImpl as unknown as jest.Mock).mock.calls.map(
      (call) => JSON.parse((call[1] as { body: string }).body) as Record<string, unknown>,
    );
    expect(bodies[0]?.limit).toBe(50);
    expect(bodies[0]?.max_tokens).toBe(128);
    expect(bodies[1]?.limit).toBe(1);
    expect(bodies[1]?.max_tokens).toBe(8000);
  });

  it('完整映射 MceResolveResponse 与项目快照', async () => {
    const client = new JmeClient({
      baseUrl: BASE,
      timeoutMs: 1000,
      fetchImpl: (async () => jsonResponse(resolvePayload())) as unknown as typeof fetch,
    });

    const result = await client.resolveProjectContext(TOKEN, {
      query: '项目状态',
      projectId: 'project-1',
    });

    expect(result.rendered_context).toBe('[MCE 长期项目上下文]\nm1');
    expect(result.resolution_version).toBe('mce-v1');
    expect(result.token_estimate).toBe(321);
    expect(result.budget_max_tokens).toBe(1200);
    expect(result.shell_tokens).toBe(80);
    expect(result.dropped_by_budget).toBe(2);
    expect(result.truncated).toBe(true);
    expect(result.empty_reason).toBeNull();
    expect(result.read_only).toBe(true);

    const context = result.project_context;
    expect(context.project_id).toBe('project-1');
    expect(context.project_name).toBe('JarvisAI');
    expect(context.stage?.kind).toBe('STAGE');
    expect(context.completed_items[0]?.memory_id).toBe('done-1');
    expect(context.confirmed_decisions[0]?.decision_key).toBe('storage');
    expect(context.tentative_items[0]?.decision_status).toBe('TENTATIVE');
    expect(context.superseded_decisions[0]?.injected).toBe(false);
    expect(context.open_risks[0]?.kind).toBe('RISK');
    expect(context.next_steps[0]?.kind).toBe('NEXT_STEP');
    expect(context.background_items[0]?.kind).toBe('NOTE');
    expect(context.related_knowledge[0]?.neighbor_name).toBe('SQLite');
    expect(context.related_knowledge[0]?.source_memory_ids).toEqual(['m1']);
    expect(context.sources[0]?.kind).toBe('DECISION');
    expect(context.excluded.budget_dropped).toBe(2);
    expect(context.excluded.jkg_edges_rejected).toBe(1);
    expect(context.jkg_state).toBe('ready');
    expect(context.jkg_enriched).toBe(true);
    expect(context.generated_at).toBe('2026-02-02T00:00:00Z');
    expect(context.truncated).toBe(true);
  });

  it('缺字段时给出安全默认值，不伪造注入项', async () => {
    const client = new JmeClient({
      baseUrl: BASE,
      timeoutMs: 1000,
      fetchImpl: (async () =>
        jsonResponse({
          project_context: {},
          rendered_context: '',
          resolution_version: 'mce-v1',
          token_estimate: 0,
          budget_max_tokens: 0,
          shell_tokens: 0,
          dropped_by_budget: 0,
          truncated: false,
          empty_reason: 'no_project',
          read_only: true,
        })) as unknown as typeof fetch,
    });

    const result = await client.resolveProjectContext(TOKEN, {
      query: 'q',
      projectId: 'p',
    });

    expect(result.project_context.stage).toBeNull();
    expect(result.project_context.completed_items).toEqual([]);
    expect(result.project_context.superseded_decisions).toEqual([]);
    expect(result.project_context.excluded.scanned).toBe(0);
    expect(result.empty_reason).toBe('no_project');
  });

  it('503 mce_disabled 映射为 mce_disabled 错误并保留脱敏消息', async () => {
    const client = new JmeClient({
      baseUrl: BASE,
      timeoutMs: 1000,
      fetchImpl: (async () =>
        errorResponse(
          503,
          'mce_disabled',
          'The memory context engine is disabled',
        )) as unknown as typeof fetch,
    });

    const error = await client
      .resolveProjectContext(TOKEN, { query: 'q', projectId: 'p' })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(JmeClientError);
    expect(error).toMatchObject({
      code: 'mce_disabled',
      status: 503,
      message: 'The memory context engine is disabled',
    });
  });

  it('旧服务端 404 映射为 not_found，供调用方静默回退', async () => {
    const client = new JmeClient({
      baseUrl: BASE,
      timeoutMs: 1000,
      fetchImpl: (async () =>
        errorResponse(404, 'not_found', 'Not Found')) as unknown as typeof fetch,
    });

    await expect(
      client.resolveProjectContext(TOKEN, { query: 'q', projectId: 'p' }),
    ).rejects.toMatchObject({ code: 'not_found', status: 404 });
  });

  it('超时覆盖生效且错误不包含 Token', async () => {
    const fetchImpl = (async (
      _url: string,
      init?: RequestInit,
    ): Promise<Response> =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Timeout', 'TimeoutError'));
        });
      })) as unknown as typeof fetch;
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 5000, fetchImpl });

    const error = await client
      .resolveProjectContext(TOKEN, {
        query: 'q',
        projectId: 'p',
        timeoutMs: 20,
      })
      .catch((caught: unknown) => caught);

    expect(error).toMatchObject({ code: 'timeout' });
    expect(String((error as Error).message)).not.toContain(TOKEN);
  });
});

describe('JmeClient.getMceStatus', () => {
  it('GET /api/v1/mce/status 并映射诊断字段', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        enabled: true,
        state: 'ready',
        resolution_version: 'mce-v1',
        read_only: true,
        database_writes: false,
        schema_changes: false,
        projection_module: 'MCE',
        config: { max_tokens: 1200, max_items: 20 },
        jkg: { enabled: true, state: 'ready', usable: true },
      }),
    ) as unknown as MockFetch;
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });

    const status = await client.getMceStatus(TOKEN);

    const [url, init] = (fetchImpl as unknown as jest.Mock).mock.calls[0] as [
      string,
      { method: string; headers: Record<string, string> },
    ];
    expect(url).toBe(`${BASE}/api/v1/mce/status`);
    expect(init.method).toBe('GET');
    expect(init.headers['X-API-Token']).toBe(TOKEN);
    expect(status.enabled).toBe(true);
    expect(status.state).toBe('ready');
    expect(status.resolution_version).toBe('mce-v1');
    expect(status.projection_module).toBe('MCE');
    expect(status.config.max_tokens).toBe(1200);
    expect(status.jkg.state).toBe('ready');
  });

  it('缺字段时返回保守默认值', async () => {
    const client = new JmeClient({
      baseUrl: BASE,
      timeoutMs: 1000,
      fetchImpl: (async () => jsonResponse({})) as unknown as typeof fetch,
    });

    const status = await client.getMceStatus(TOKEN);
    expect(status.enabled).toBe(false);
    expect(status.state).toBe('');
    expect(status.read_only).toBe(false);
    expect(status.config).toEqual({});
    expect(status.jkg).toEqual({});
  });

  it('401 映射为 unauthorized', async () => {
    const client = new JmeClient({
      baseUrl: BASE,
      timeoutMs: 1000,
      fetchImpl: (async () =>
        errorResponse(401, 'unauthorized', 'nope')) as unknown as typeof fetch,
    });

    await expect(client.getMceStatus(TOKEN)).rejects.toMatchObject({
      code: 'unauthorized',
      status: 401,
    });
  });
});
