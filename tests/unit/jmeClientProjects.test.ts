import { describe, expect, it, jest } from '@jest/globals';
import { JmeClient, JmeClientError } from '@/services/jme/jmeClient';

/**
 * MCE-01B：项目目录与带项目作用域的 capture。
 *
 * - GET /api/v1/mce/projects 解析列表信封与分页参数；503 mce_disabled 可读；
 * - POST /api/v1/memories/auto-remember 仅在提供 projectId 时发送 project_id，
 *   缺省不改变既有行为；
 * - 422（FastAPI 默认 {"detail": ...}）/ 超时映射为可识别错误，由上层静默降级。
 */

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

type MockFetch = jest.Mock & typeof fetch;

function clientWith(fetchImpl: typeof fetch): {
  client: JmeClient;
  fetchImpl: MockFetch;
} {
  return {
    client: new JmeClient({ baseUrl: BASE, timeoutMs: 1000, fetchImpl }),
    fetchImpl: fetchImpl as unknown as MockFetch,
  };
}

describe('JmeClient.listProjects', () => {
  it('解析项目列表信封与分页参数', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        data: [
          {
            project_id: 'proj-1',
            display_name: 'Jarvis AI',
            memory_count: 12,
            last_active_at: '2026-11-20T00:00:00Z',
          },
          {
            project_id: 'proj-2',
            display_name: 'MCE',
            memory_count: 0,
            last_active_at: null,
          },
        ],
        total: 2,
      }),
    );
    const { client } = clientWith(fetchImpl as unknown as typeof fetch);

    const result = await client.listProjects(TOKEN, { page: 2, pageSize: 5 });

    expect(result.total).toBe(2);
    expect(result.data).toHaveLength(2);
    expect(result.data[0]?.project_id).toBe('proj-1');
    expect(result.data[0]?.display_name).toBe('Jarvis AI');
    expect(result.data[0]?.memory_count).toBe(12);
    expect(result.data[1]?.last_active_at).toBeNull();

    const [url, init] = fetchImpl.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe(`${BASE}/api/v1/mce/projects?page=2&page_size=5`);
    expect((init.headers as Record<string, string>)['X-API-Token']).toBe(TOKEN);
  });

  it('MCE 关闭时抛出 code = mce_disabled 的 503', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse(
        {
          error: {
            code: 'mce_disabled',
            message: 'MCE is disabled',
            data: null,
          },
        },
        503,
      ),
    );
    const { client } = clientWith(fetchImpl as unknown as typeof fetch);

    await expect(client.listProjects(TOKEN)).rejects.toMatchObject({
      code: 'mce_disabled',
      status: 503,
    });
  });

  it('网络异常抛出 JmeClientError 而不是原始异常', async () => {
    const fetchImpl = jest.fn(async () => {
      throw new Error('socket hangup');
    });
    const { client } = clientWith(fetchImpl as unknown as typeof fetch);

    await expect(client.listProjects(TOKEN)).rejects.toBeInstanceOf(
      JmeClientError,
    );
  });
});

describe('JmeClient.autoRemember 项目作用域', () => {
  const receipt = {
    status: 'PENDING_REVIEW',
    code: 'candidate_pending_review',
    message: '已创建待审候选。',
    candidate_id: 'candidate-1',
    memory_id: null,
    content: '部署流水线改成 GitHub Actions',
    memory_type: 'PROJECT',
    sensitive_categories: [],
    merged_ids: [],
    error_type: null,
  };

  it('提供 projectId 时请求体携带 project_id', async () => {
    const fetchImpl = jest.fn(async () => jsonResponse({ data: receipt }));
    const { client, fetchImpl: mock } = clientWith(
      fetchImpl as unknown as typeof fetch,
    );

    const result = await client.autoRemember(TOKEN, {
      text: '部署流水线改成 GitHub Actions',
      conversationId: 'conv-1',
      messageId: 'msg-1',
      projectId: 'proj-1',
    });

    expect(result.status).toBe('PENDING_REVIEW');
    expect(result.code).toBe('candidate_pending_review');

    const [, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body))).toMatchObject({
      text: '部署流水线改成 GitHub Actions',
      conversation_id: 'conv-1',
      message_id: 'msg-1',
      project_id: 'proj-1',
    });
  });

  it('缺省 projectId 时不改变既有请求体', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        data: { ...receipt, status: 'NO_INTENT', code: 'no_intent' },
      }),
    );
    const { client, fetchImpl: mock } = clientWith(
      fetchImpl as unknown as typeof fetch,
    );

    await client.autoRemember(TOKEN, {
      text: '今天天气不错',
      conversationId: 'conv-1',
      messageId: 'msg-2',
    });

    const [, init] = mock.mock.calls[0] as [string, RequestInit];
    expect(JSON.parse(String(init.body)).project_id).toBeNull();
  });

  it('422（FastAPI detail 信封）映射为带状态码的 JmeClientError', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse(
        { detail: [{ loc: ['body', 'project_id'], msg: 'unknown project' }] },
        422,
      ),
    );
    const { client } = clientWith(fetchImpl as unknown as typeof fetch);

    await expect(
      client.autoRemember(TOKEN, {
        text: '部署流水线改成 GitHub Actions',
        conversationId: 'conv-1',
        messageId: 'msg-1',
        projectId: 'proj-missing',
      }),
    ).rejects.toMatchObject({ code: 'invalid', status: 422 });
  });

  it('超时为 timeout，状态码为 null', async () => {
    const fetchImpl = jest.fn(async () => {
      throw new DOMException('Timeout', 'TimeoutError');
    });
    const { client } = clientWith(fetchImpl as unknown as typeof fetch);

    await expect(
      client.autoRemember(TOKEN, {
        text: '任意文本',
        conversationId: 'conv-1',
        messageId: 'msg-1',
      }),
    ).rejects.toMatchObject({ code: 'timeout', status: null });
  });
});
