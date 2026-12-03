import { describe, expect, it, jest } from '@jest/globals';
import {
  JmrClient,
  JmrClientError,
} from '@/services/jmr/jmrClient';

const BASE = 'http://127.0.0.1:8777';
const TOKEN = 'unit-test-jmr-token-never-leak';

function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: new Headers(),
    text: async () => JSON.stringify(body),
    json: async () => body,
  } as unknown as Response;
}

function errorResponse(status: number, code: string, message = 'boom'): Response {
  return jsonResponse({ error: { code, message, details: {} } }, status);
}

const PROPOSAL = {
  proposal_id: 'proposal-1',
  rule: 'CONFLICT',
  status: 'PENDING',
  source_table: 'memory_corrections',
  source_memory_ids: ['m1', 'm2'],
  lineage: [{ memory_id: 'm1' }],
  task_id: 'task-1',
  run_id: 'run-1',
  algorithm_version: 'jmr-v1',
  projection_digest: 'digest',
  confidence: 0.82,
  claim_type: 'INFERENCE',
  sensitivity: 'NORMAL',
  conflict_class: 'FACT_CONFLICT',
  generation: 2,
  evidence: [
    {
      memory_id: 'm1',
      status: 'ACTIVE',
      updated_at: '2026-11-16T00:00:00Z',
      content_sha256: 'abcdef1234567890',
    },
  ],
  source_fingerprint: 'fingerprint',
  source_watermark: 'watermark',
  created_at: '2026-11-17T02:00:00Z',
  expires_at: '2026-12-17T02:00:00Z',
  review: { status: 'PENDING', authoritative: false, source: 'stored_snapshot' },
  corrupt_reason: null,
};

const DETAIL = {
  ...PROPOSAL,
  before_state_json: '{"content":"旧内容"}',
  after_state_json: '{"content":"新内容"}',
};

const STATUS = {
  governance_active: false,
  p1_schema_installed: true,
  p1_tables_present: ['p1_tasks', 'p1_task_events'],
  algorithm_version: 'jmr-v1',
  llm_online: false,
  notes: [],
  expired_pending: 2,
  breaker_tripped: false,
  automatic_execution_authorized: false,
  daily_spend_cny: 0,
  monthly_spend_cny: 0,
  daily_budget_cny: 0,
  monthly_budget_cny: 0,
};

const RUN = {
  task_id: 'task-1',
  status: 'PAUSED',
  run_id: 'run-1',
  event_count: 3,
  last_event: 'PAUSE',
  failure_reason: '',
  retry_count: 0,
  retry_eligible: false,
};

type FetchMock = jest.Mock & typeof fetch;

function mockOf(fetchImpl: typeof fetch): FetchMock {
  return fetchImpl as unknown as FetchMock;
}

function clientWith(fetchImpl: typeof fetch, timeoutMs = 1000): JmrClient {
  return new JmrClient({ baseUrl: BASE, timeoutMs, fetchImpl });
}

describe('JmrClient', () => {
  it('读取真实 status 并携带 X-API-Token', async () => {
    const fetchImpl = jest.fn(async () => jsonResponse(STATUS)) as unknown as typeof fetch;
    const status = await clientWith(fetchImpl).getStatus(TOKEN);

    expect(status.p1_schema_installed).toBe(true);
    expect(status.expired_pending).toBe(2);
    expect(status.automatic_execution_authorized).toBe(false);

    const mock = mockOf(fetchImpl);
    expect(String(mock.mock.calls[0]?.[0])).toBe(`${BASE}/api/v1/jmr/status`);
    const init = mock.mock.calls[0]?.[1] as RequestInit;
    expect((init.headers as Record<string, string>)['X-API-Token']).toBe(TOKEN);
  });

  it('解析提案分页并传递 status/page/page_size 查询参数', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        items: [PROPOSAL],
        total: 1,
        page: 1,
        page_size: 20,
      }),
    ) as unknown as typeof fetch;
    const page = await clientWith(fetchImpl).listProposals(TOKEN, {
      status: 'PENDING',
      page: 1,
      pageSize: 20,
    });

    expect(page.total).toBe(1);
    expect(page.items[0]).toMatchObject({
      proposal_id: 'proposal-1',
      rule: 'CONFLICT',
      status: 'PENDING',
      conflict_class: 'FACT_CONFLICT',
      confidence: 0.82,
    });
    expect(page.items[0]?.source_memory_ids).toEqual(['m1', 'm2']);
    const url = String(mockOf(fetchImpl).mock.calls[0]?.[0]);
    expect(url).toContain('/api/v1/jmr/proposals?');
    expect(url).toContain('status=PENDING');
    expect(url).toContain('page=1');
    expect(url).toContain('page_size=20');
  });

  it('解析详情 envelope 与 before/after 快照', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({ data: DETAIL }),
    ) as unknown as typeof fetch;
    const detail = await clientWith(fetchImpl).getProposal(TOKEN, 'proposal-1');

    expect(detail.proposal_id).toBe('proposal-1');
    expect(detail.before_state_json).toBe('{"content":"旧内容"}');
    expect(detail.after_state_json).toBe('{"content":"新内容"}');
    expect(String(mockOf(fetchImpl).mock.calls[0]?.[0])).toContain(
      '/api/v1/jmr/proposals/proposal-1',
    );
  });

  it('review 发送明确 decision/actor/reason 并解析服务端回执', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({
        data: {
          proposal_id: 'proposal-1',
          rule: 'CONFLICT',
          status: 'APPROVED',
          decision: 'approve',
          authoritative: false,
          audit_id: 'audit-1',
          review: { source: 'jmr_review_bridge' },
        },
      }),
    ) as unknown as typeof fetch;
    const receipt = await clientWith(fetchImpl).reviewProposal(TOKEN, 'proposal-1', {
      decision: 'approve',
      actor: 'JarvisAI-iOS',
      reason: '人工确认',
    });

    expect(receipt.status).toBe('APPROVED');
    expect(receipt.authoritative).toBe(false);
    expect(receipt.audit_id).toBe('audit-1');
    const call = mockOf(fetchImpl).mock.calls[0];
    expect(call?.[1]).toMatchObject({ method: 'POST' });
    expect(JSON.parse(String((call?.[1] as RequestInit).body))).toEqual({
      decision: 'approve',
      actor: 'JarvisAI-iOS',
      reason: '人工确认',
    });
  });

  it('读取运行状态与暂停/恢复/取消端点', async () => {
    const fetchImpl = jest.fn(async (url: string) => {
      if (String(url).endsWith('/pause')) {
        return jsonResponse({
          data: { task_id: 'task-1', status: 'PAUSED', noop: false, event_id: 'e1' },
        });
      }
      if (String(url).endsWith('/resume')) {
        return jsonResponse({
          data: { task_id: 'task-1', status: 'RUNNING', noop: false, event_id: 'e2' },
        });
      }
      if (String(url).endsWith('/cancel')) {
        return jsonResponse({
          data: { task_id: 'task-1', status: 'CANCELLED', noop: false, event_id: 'e3' },
        });
      }
      return jsonResponse({ data: RUN });
    }) as unknown as typeof fetch;
    const client = clientWith(fetchImpl);

    const run = await client.getRun(TOKEN, 'task-1');
    expect(run.status).toBe('PAUSED');
    expect(run.event_count).toBe(3);
    expect(run.created_at).toBeNull();

    await expect(client.pauseRun(TOKEN, 'task-1', '维护')).resolves.toMatchObject({
      status: 'PAUSED',
    });
    await expect(client.resumeRun(TOKEN, 'task-1')).resolves.toMatchObject({
      status: 'RUNNING',
    });
    await expect(client.cancelRun(TOKEN, 'task-1')).resolves.toMatchObject({
      status: 'CANCELLED',
    });

    const pauseCall = mockOf(fetchImpl).mock.calls[1];
    expect(JSON.parse(String((pauseCall?.[1] as RequestInit).body))).toEqual({
      reason: '维护',
    });
  });

  it('HTTP 状态映射为严格错误码', async () => {
    const cases: Array<[number, JmrClientError['code']]> = [
      [401, 'unauthorized'],
      [403, 'forbidden'],
      [404, 'not_found'],
      [409, 'conflict'],
      [422, 'validation'],
      [500, 'server'],
    ];
    for (const [status, code] of cases) {
      const fetchImpl = (async () =>
        errorResponse(status, 'boom')) as unknown as typeof fetch;
      await expect(clientWith(fetchImpl).getStatus(TOKEN)).rejects.toMatchObject({
        code,
        status,
      });
    }
  });

  it('409 保留服务端稳定错误码，便于展示真实冲突原因', async () => {
    const fetchImpl = (async () =>
      errorResponse(409, 'jmr_source_stale', 'source changed')) as unknown as typeof fetch;
    const error = await clientWith(fetchImpl)
      .reviewProposal(TOKEN, 'proposal-1', {
        decision: 'approve',
        actor: 'JarvisAI-iOS',
      })
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(JmrClientError);
    expect(error).toMatchObject({
      code: 'conflict',
      status: 409,
      serverCode: 'jmr_source_stale',
    });
  });

  it('超时映射为 timeout', async () => {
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
    await expect(
      clientWith(fetchImpl, 500).getStatus(TOKEN),
    ).rejects.toMatchObject({ code: 'timeout' });
  });

  it('网络异常映射为 network，且不会伪造成功', async () => {
    const fetchImpl = (async () => {
      throw new Error(`connect ECONNREFUSED Bearer ${TOKEN}`);
    }) as unknown as typeof fetch;
    const error = await clientWith(fetchImpl)
      .getStatus(TOKEN)
      .catch((caught: unknown) => caught);

    expect(error).toBeInstanceOf(JmrClientError);
    expect(error).toMatchObject({ code: 'network' });
    expect((error as Error).message).not.toContain(TOKEN);
  });

  it('缺失 Token / 非法 URL 不发起请求', async () => {
    const fetchImpl = jest.fn(async () => jsonResponse(STATUS)) as unknown as typeof fetch;
    await expect(clientWith(fetchImpl).getStatus('   ')).rejects.toMatchObject({
      code: 'missing_token',
    });
    expect(mockOf(fetchImpl).mock.calls).toHaveLength(0);

    expect(
      () => new JmrClient({ baseUrl: 'not-a-url', timeoutMs: 1000 }),
    ).toThrow(JmrClientError);
  });

  it('成功响应结构非法时抛 validation，不返回半成品数据', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({ items: [{ proposal_id: 'p1' }], total: 1, page: 1, page_size: 20 }),
    ) as unknown as typeof fetch;
    await expect(
      clientWith(fetchImpl).listProposals(TOKEN),
    ).rejects.toMatchObject({ code: 'validation' });
  });

  it('解析冲突列表的 conflict_class 查询参数', async () => {
    const fetchImpl = jest.fn(async () =>
      jsonResponse({ items: [], total: 0, page: 1, page_size: 20 }),
    ) as unknown as typeof fetch;
    await clientWith(fetchImpl).listConflicts(TOKEN, {
      conflictClass: 'WORDING_DIFF',
      page: 2,
    });
    const url = String(mockOf(fetchImpl).mock.calls[0]?.[0]);
    expect(url).toContain('/api/v1/jmr/conflicts?');
    expect(url).toContain('conflict_class=WORDING_DIFF');
    expect(url).toContain('page=2');
  });
});
