import { describe, expect, it, jest } from '@jest/globals';
import { JmeClient, JmeClientError } from '@/services/jme/jmeClient';

const BASE = 'http://127.0.0.1:8777';
const TOKEN = 'unit-test-jme-token-never-leak';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

function errorResponse(status: number, message: string): Response {
  return {
    ok: false,
    status,
    headers: new Headers(),
    text: async () => JSON.stringify({ error: { message } }),
    json: async () => ({ error: { message } }),
  } as unknown as Response;
}

type MockFetch = jest.Mock & typeof fetch;

function okFetch(body: unknown): typeof fetch {
  return jest.fn(async () => jsonResponse(body)) as unknown as MockFetch;
}

describe('JmeClient', () => {
  it('健康检查映射 JSON', async () => {
    const fetchImpl = okFetch({
      status: 'ok',
      version: '1.0.0',
      database_connected: true,
      schema_version: 5,
    });
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });
    const health = await client.health(TOKEN);
    expect(health.schema_version).toBe(5);
    expect(health.status).toBe('ok');
  });

  it('检索结果映射为 JmeMemoryItem', async () => {
    const fetchImpl = okFetch({
      data: [
        {
          memory_id: 'm1',
          content: '用户偏好简洁回答',
          summary: null,
          memory_type: 'PROFILE',
          importance: 7,
          confidence: 0.9,
          created_at: '2026-01-01T00:00:00Z',
          score: 0.85,
          sources: ['fts5', 'vector'],
        },
        { memory_id: '', content: '过滤掉空 id', score: 0.1, sources: [] },
      ],
      meta: { total: 1 },
      degraded_to_fts: false,
      embedding_model: 'bge',
    });
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });
    const result = await client.searchMemories(TOKEN, '偏好', { limit: 5 });
    expect(result.data).toHaveLength(1);
    expect(result.data[0]?.memory_id).toBe('m1');
    expect(result.data[0]?.sources).toEqual(['fts5', 'vector']);
    expect(result.total).toBe(1);
  });

  it('提取请求使用本地模式并映射候选计数', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        conversation_id: 'conv_1',
        engine: 'local',
        candidates: [
          {
            id: 'c1',
            conversation_id: 'conv_1',
            memory_type: 'PROFILE',
            content: '内容',
            summary: null,
            importance: 6,
            confidence: 0.8,
            status: 'PENDING',
            duplicate_of: null,
            conflicts_with: null,
            extraction_engine: 'local',
            reject_reason: null,
          },
        ],
        counts: { PENDING: 1, APPROVED: 0, REJECTED: 0 },
      }),
    ) as unknown as MockFetch;
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });
    const result = await client.extractMemories(TOKEN, {
      conversation: 'user: 你好\nassistant: 你好',
      conversationId: 'conv_1',
      mode: 'local',
    });
    expect(result.engine).toBe('local');
    expect(result.candidates).toHaveLength(1);
    expect(result.counts.PENDING).toBe(1);
    const url = String(fetchImpl.mock.calls[0]?.[0]);
    expect(url).toContain('/api/v1/memories/extract');
  });

  it('缺少 Token 直接抛 missing_token', async () => {
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000 });
    await expect(client.health('   ')).rejects.toMatchObject({
      code: 'missing_token',
    });
  });

  it('非法地址抛 invalid_url', () => {
    expect(() => new JmeClient({ baseUrl: 'not-a-url', timeoutMs: 1000 })).toThrow(
      JmeClientError,
    );
  });

  it('401/403/404/422/500 映射为对应错误码', async () => {
    const cases: Array<[number, JmeClientError['code']]> = [
      [401, 'unauthorized'],
      [403, 'forbidden'],
      [404, 'not_found'],
      [422, 'invalid'],
      [500, 'server'],
      [503, 'server'],
    ];
    for (const [status, code] of cases) {
      const client = new JmeClient({
        baseUrl: BASE,
        timeoutMs: 1000,
        fetchImpl: (async () => errorResponse(status, 'boom')) as unknown as typeof fetch,
      });
      await expect(client.health(TOKEN)).rejects.toMatchObject({ code, status });
    }
  });

  it('超时会中止请求并映射为 timeout', async () => {
    const fetchImpl = (async (
      _url: string,
      init?: RequestInit,
    ): Promise<Response> => {
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('Timeout', 'TimeoutError'));
        });
      });
    }) as unknown as typeof fetch;
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 20, fetchImpl });
    await expect(client.health(TOKEN)).rejects.toMatchObject({ code: 'timeout' });
  });

  it('错误信息不包含 Token', async () => {
    const client = new JmeClient({
      baseUrl: BASE,
      timeoutMs: 1000,
      fetchImpl: (async () =>
        errorResponse(401, `Bearer ${TOKEN}`)) as unknown as typeof fetch,
    });
    const error = await client.health(TOKEN).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(JmeClientError);
    expect((error as Error).message).not.toContain(TOKEN);
  });

  it('自动记忆回执严格映射 SAVED/受保护分类', async () => {
    const fetchImpl = okFetch({
      data: {
        status: 'SAVED',
        code: 'auto_saved',
        message: '已保存到长期记忆。',
        candidate_id: 'c1',
        memory_id: 'm1',
        content: '我叫梅凯龙',
        memory_type: 'PROFILE',
        sensitive_categories: [],
        error_type: null,
      },
    });
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });
    const receipt = await client.autoRemember(TOKEN, {
      text: '我叫梅凯龙，记住我的名字',
      conversationId: 'conv-1',
    });
    expect(receipt.status).toBe('SAVED');
    expect(receipt.memory_id).toBe('m1');
    expect(receipt.memory_type).toBe('PROFILE');
  });

  it('记忆汇总映射为可追溯分类与记忆 ID', async () => {
    const fetchImpl = okFetch({
      generated_at: '2026-11-18T08:00:00+00:00',
      source_version: 'abc123',
      eligible_count: 2,
      excluded_count: 1,
      excluded_reasons: { personal_sensitive: 1 },
      recent_days: 30,
      recent_min_importance: 6.5,
      ai_enhanced: false,
      categories: [
        {
          key: 'profile',
          title: '个人画像',
          summary: '用户喜欢跑步',
          item_count: 1,
          items: [
            {
              memory_id: 'm1',
              memory_type: 'PROFILE',
              excerpt: '用户喜欢跑步',
              created_at: '2026-11-17T02:00:00Z',
              updated_at: '2026-11-17T02:00:00Z',
            },
          ],
          truncated: false,
          uncertain: false,
          conflicts: [],
          available: true,
        },
      ],
    });
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });
    const overview = await client.getMemoryOverview(TOKEN);

    expect(overview.eligible_count).toBe(2);
    expect(overview.excluded_reasons.personal_sensitive).toBe(1);
    expect(overview.categories[0]?.items[0]?.memory_id).toBe('m1');
    expect(overview.categories[0]?.summary).toBe('用户喜欢跑步');
  });

  it('记忆汇总缺字段时不编造内容', async () => {
    const client = new JmeClient({
      baseUrl: BASE,
      timeoutMs: 1000,
      fetchImpl: okFetch({ categories: [{ key: 'profile' }] }),
    });
    const overview = await client.getMemoryOverview(TOKEN);
    expect(overview.eligible_count).toBe(0);
    expect(overview.categories[0]?.items).toEqual([]);
    expect(overview.categories[0]?.title).toBe('');
    expect(overview.ai_enhanced).toBe(false);
  });

  it('记忆汇总网络失败抛出脱敏错误', async () => {
    const client = new JmeClient({
      baseUrl: BASE,
      timeoutMs: 1000,
      fetchImpl: (async () =>
        errorResponse(401, `Bearer ${TOKEN}`)) as unknown as typeof fetch,
    });
    const error = await client
      .getMemoryOverview(TOKEN)
      .catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(JmeClientError);
    expect((error as Error).message).not.toContain(TOKEN);
  });
});

describe('JmeClient.retrieveMemoryContext', () => {
  it('POST 到 /memories/context 并映射排序结果', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        items: [
          {
            memory_id: 'm1',
            content: '用户喜欢喝手冲咖啡',
            summary: null,
            memory_type: 'PROFILE',
            importance: 7,
            relevance_score: 0.925,
            updated_at: '2026-11-01T00:00:00Z',
            source: 'user_memory',
            truncated: false,
          },
        ],
        total: 1,
        retrieval_version: 'context-v1',
        degraded_to_fts: false,
        excluded: { expired: 2, sensitive: 1, irrelevant: 3, duplicate: 0, filtered: 0 },
      }),
    ) as unknown as MockFetch;
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });

    const result = await client.retrieveMemoryContext(TOKEN, {
      query: '我喜欢喝什么咖啡',
      conversationId: 'conv_1',
      limit: 5,
      maxContentChars: 400,
    });

    const [url, init] = (fetchImpl as unknown as jest.Mock).mock.calls[0] as [
      string,
      { method: string; body: string },
    ];
    expect(url.endsWith('/api/v1/memories/context')).toBe(true);
    expect(init.method).toBe('POST');
    const body = JSON.parse(init.body) as Record<string, unknown>;
    expect(body.query).toBe('我喜欢喝什么咖啡');
    expect(body.conversation_id).toBe('conv_1');
    expect(body.limit).toBe(5);
    expect(body.max_content_chars).toBe(400);
    expect(result.items[0]?.relevance_score).toBeCloseTo(0.925);
    expect(result.excluded.sensitive).toBe(1);
    expect(result.retrieval_version).toBe('context-v1');
  });

  it('空查询在本地拒绝，不发请求', async () => {
    const fetchImpl = jest.fn() as unknown as MockFetch;
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });
    await expect(
      client.retrieveMemoryContext(TOKEN, { query: '   ' }),
    ).rejects.toBeInstanceOf(JmeClientError);
    expect(fetchImpl).not.toHaveBeenCalled();
  });

  it('错误响应不把 token 放进错误消息', async () => {
    const fetchImpl = jest.fn(async () =>
      errorResponse(401, 'nope'),
    ) as unknown as MockFetch;
    const client = new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl });

    let caught: unknown = null;
    try {
      await client.retrieveMemoryContext(TOKEN, { query: '咖啡' });
    } catch (error) {
      caught = error;
    }

    expect(caught).toMatchObject({ code: 'unauthorized' });
    const serialized = `${String((caught as Error).message)} ${JSON.stringify(caught)}`;
    expect(serialized).not.toContain(TOKEN);
  });
});
