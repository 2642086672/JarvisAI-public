import { afterAll, afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { JmeRuntime } from '@/services/jme/jmeProvider';

const mockInitialize = jest.fn<() => Promise<unknown>>();

jest.mock('@/services/jme/jmeProvider', () => ({
  initializeJmeRuntime: () => mockInitialize(),
}));

jest.mock('@/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import { JMR_REVIEW_ACTOR, useJmrStore } from '@/stores/jmrStore';

const BASE = 'http://127.0.0.1:8777';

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

const STATUS = {
  governance_active: false,
  p1_schema_installed: true,
  p1_tables_present: ['p1_tasks', 'p1_task_events'],
  algorithm_version: 'jmr-v1',
  llm_online: false,
  notes: [],
  expired_pending: 0,
  breaker_tripped: false,
  automatic_execution_authorized: false,
  daily_spend_cny: 0,
  monthly_spend_cny: 0,
  daily_budget_cny: 0,
  monthly_budget_cny: 0,
};

function proposal(
  status = 'PENDING',
  overrides: Record<string, unknown> = {},
): Record<string, unknown> {
  return {
    proposal_id: 'p1',
    rule: 'CONFLICT',
    status,
    source_table: 'memory_corrections',
    source_memory_ids: ['m1', 'm2'],
    lineage: [],
    task_id: 't1',
    run_id: 'r1',
    algorithm_version: 'jmr-v1',
    projection_digest: 'digest',
    confidence: 0.9,
    claim_type: 'INFERENCE',
    sensitivity: 'NORMAL',
    conflict_class: 'FACT_CONFLICT',
    generation: 1,
    evidence: [
      {
        memory_id: 'm1',
        status: 'ACTIVE',
        updated_at: '2026-11-16T00:00:00Z',
        content_sha256: 'abcdef1234567890',
      },
    ],
    source_fingerprint: 'fp',
    source_watermark: 'wm',
    created_at: '2026-11-17T02:00:00Z',
    expires_at: '2026-12-17T02:00:00Z',
    review: { status, authoritative: false, source: 'stored_snapshot' },
    corrupt_reason: null,
    ...overrides,
  };
}

const DETAIL = {
  ...proposal(),
  before_state_json: '{"content":"旧内容"}',
  after_state_json: '{"content":"新内容"}',
};

function page(items: readonly Record<string, unknown>[], total = items.length) {
  return { items, total, page: 1, page_size: 20 };
}

function run(taskId: string, status = 'PAUSED'): Record<string, unknown> {
  return {
    task_id: taskId,
    status,
    run_id: 'r1',
    event_count: 3,
    last_event: 'PAUSE',
    failure_reason: '',
    retry_count: 0,
    retry_eligible: false,
  };
}

type RuntimeOptions = {
  enabled?: boolean;
  token?: string | null;
};

function makeRuntime(options: RuntimeOptions = {}): JmeRuntime {
  return {
    client: {},
    tokenStore: {
      readJmeToken: jest.fn(async () =>
        options.token === undefined ? 'test-token' : options.token,
      ),
    },
    getSettings: jest.fn(async () => ({
      enabled: options.enabled ?? true,
      baseUrl: BASE,
      timeoutMs: 1000,
    })),
  } as unknown as JmeRuntime;
}

const originalFetch = globalThis.fetch;

type FetchHandler = (
  url: string,
  init: RequestInit,
) => Promise<Response> | Response;

let fetchHandler: FetchHandler = async () => {
  throw new Error('unexpected fetch');
};

const fetchMock = jest.fn(
  async (input: unknown, init?: RequestInit): Promise<Response> =>
    fetchHandler(String(input), init ?? {}),
);

function installFetch(handler: FetchHandler) {
  fetchHandler = handler;
}

function calls(): Array<[string, RequestInit]> {
  return fetchMock.mock.calls.map((call) => [
    String(call[0]),
    (call[1] ?? {}) as RequestInit,
  ]);
}

function postCalls(): Array<[string, RequestInit]> {
  return calls().filter(([, init]) => init.method === 'POST');
}

describe('jmrStore', () => {
  beforeEach(() => {
    mockInitialize.mockReset();
    fetchMock.mockClear();
    fetchHandler = async () => {
      throw new Error('unexpected fetch');
    };
    globalThis.fetch = fetchMock as unknown as typeof fetch;
    useJmrStore.getState().reset();
  });

  afterEach(() => {
    useJmrStore.getState().reset();
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it('JME 未启用时明确返回 disabled，且不发起网络请求', async () => {
    mockInitialize.mockResolvedValue(makeRuntime({ enabled: false }));

    await useJmrStore.getState().loadStatus();

    expect(useJmrStore.getState().statusPhase).toBe('disabled');
    expect(useJmrStore.getState().statusInfo).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('缺少 Token 时明确返回 missing_token，且不发起网络请求', async () => {
    mockInitialize.mockResolvedValue(makeRuntime({ token: null }));

    await useJmrStore.getState().loadStatus();

    expect(useJmrStore.getState().statusPhase).toBe('missing_token');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('loadStatus 读取真实状态与待审核总数', async () => {
    mockInitialize.mockResolvedValue(makeRuntime());
    installFetch(async (url) => {
      if (url.endsWith('/api/v1/jmr/status')) {
        return jsonResponse(STATUS);
      }
      if (url.includes('/api/v1/jmr/proposals?')) {
        return jsonResponse(page([], 7));
      }
      throw new Error(`unexpected ${url}`);
    });

    await useJmrStore.getState().loadStatus();

    const state = useJmrStore.getState();
    expect(state.statusPhase).toBe('ready');
    expect(state.statusInfo?.p1_schema_installed).toBe(true);
    expect(state.statusInfo?.automatic_execution_authorized).toBe(false);
    expect(state.pendingTotal).toBe(7);
    expect(
      calls().some(([url]) => url.includes('status=PENDING') && url.includes('page_size=1')),
    ).toBe(true);
  });

  it('loadStatus 把 401 分类为 unauthorized', async () => {
    mockInitialize.mockResolvedValue(makeRuntime());
    installFetch(async (url) => {
      if (url.includes('/proposals?')) {
        return jsonResponse(page([]));
      }
      return errorResponse(401, 'unauthorized');
    });

    await useJmrStore.getState().loadStatus();

    expect(useJmrStore.getState().statusPhase).toBe('unauthorized');
    expect(useJmrStore.getState().statusError).toContain('鉴权失败');
  });

  it('loadProposals 使用真实筛选参数并映射提案', async () => {
    mockInitialize.mockResolvedValue(makeRuntime());
    installFetch(async (url) => {
      if (url.includes('/proposals?')) {
        return jsonResponse(page([proposal()], 1));
      }
      throw new Error(`unexpected ${url}`);
    });

    await useJmrStore.getState().loadProposals({ status: 'PENDING', page: 1 });

    const state = useJmrStore.getState();
    expect(state.proposalsPhase).toBe('ready');
    expect(state.proposals).toHaveLength(1);
    expect(state.proposals[0]?.proposal_id).toBe('p1');
    expect(state.proposalsStatusFilter).toBe('PENDING');
    expect(state.pendingTotal).toBe(1);
    expect(calls()[0]?.[0]).toContain('status=PENDING');
  });

  it('RESOLVED 筛选按后端归一化契约读取 APPROVED', async () => {
    mockInitialize.mockResolvedValue(makeRuntime());
    installFetch(async (url) => {
      if (url.includes('/proposals?')) {
        return jsonResponse(page([proposal('APPROVED')], 1));
      }
      throw new Error(`unexpected ${url}`);
    });

    await useJmrStore.getState().loadProposals({ status: 'RESOLVED' });

    const state = useJmrStore.getState();
    expect(state.proposalsStatusFilter).toBe('RESOLVED');
    expect(state.proposals[0]?.status).toBe('APPROVED');
    expect(calls()[0]?.[0]).toContain('status=APPROVED');
    expect(calls()[0]?.[0]).not.toContain('status=RESOLVED');
  });

  it('loadDetail 保存 before/after 与来源证据', async () => {
    mockInitialize.mockResolvedValue(makeRuntime());
    installFetch(async (url) => {
      if (url.endsWith('/api/v1/jmr/proposals/p1')) {
        return jsonResponse({ data: DETAIL });
      }
      throw new Error(`unexpected ${url}`);
    });

    await useJmrStore.getState().loadDetail('p1');

    const state = useJmrStore.getState();
    expect(state.detailPhase).toBe('ready');
    expect(state.detail?.before_state_json).toContain('旧内容');
    expect(state.detail?.after_state_json).toContain('新内容');
    expect(state.detail?.source_memory_ids).toEqual(['m1', 'm2']);
  });

  it('loadRuns 从提案 task_id 推导并读取真实运行状态', async () => {
    mockInitialize.mockResolvedValue(makeRuntime());
    installFetch(async (url) => {
      if (url.includes('/proposals?')) {
        return jsonResponse(
          page([
            proposal('PENDING', {
              proposal_id: 'old',
              task_id: 't-old',
              created_at: '2026-11-10T00:00:00Z',
            }),
            proposal('PENDING', {
              proposal_id: 'new',
              task_id: 't-new',
              created_at: '2026-11-17T00:00:00Z',
            }),
          ]),
        );
      }
      throw new Error(`unexpected ${url}`);
    });
    await useJmrStore.getState().loadProposals({ status: 'ALL' });

    installFetch(async (url) => {
      if (url.endsWith('/api/v1/jmr/runs/t-new')) {
        return jsonResponse({ data: run('t-new', 'RUNNING') });
      }
      if (url.endsWith('/api/v1/jmr/runs/t-old')) {
        return jsonResponse({ data: run('t-old') });
      }
      throw new Error(`unexpected ${url}`);
    });

    await useJmrStore.getState().loadRuns();

    const state = useJmrStore.getState();
    expect(state.runsPhase).toBe('ready');
    expect(state.runs.map((item) => item.task_id)).toEqual(['t-new', 't-old']);
    expect(state.runs[0]?.status).toBe('RUNNING');
  });

  it('review 调用真实后端、提交明确 actor，并以服务端重读结果更新列表', async () => {
    mockInitialize.mockResolvedValue(makeRuntime());
    let reviewPosted = false;
    installFetch(async (url, init) => {
      if (url.endsWith('/proposals/p1/review') && init.method === 'POST') {
        reviewPosted = true;
        return jsonResponse({
          data: {
            proposal_id: 'p1',
            rule: 'CONFLICT',
            status: 'APPROVED',
            decision: 'approve',
            authoritative: false,
            audit_id: 'audit-1',
            review: { source: 'jmr_review_bridge' },
          },
        });
      }
      if (url.endsWith('/api/v1/jmr/status')) {
        return jsonResponse(STATUS);
      }
      if (url.includes('/proposals?')) {
        const status = new URL(url).searchParams.get('status');
        const items = status === 'PENDING' ? [] : [proposal(reviewPosted ? 'APPROVED' : 'PENDING')];
        return jsonResponse(page(items));
      }
      if (url.endsWith('/proposals/p1')) {
        return jsonResponse({
          data: { ...DETAIL, status: reviewPosted ? 'APPROVED' : 'PENDING' },
        });
      }
      throw new Error(`unexpected ${url}`);
    });

    await useJmrStore.getState().loadProposals({ status: 'ALL' });
    await useJmrStore.getState().loadDetail('p1');

    const receipt = await useJmrStore
      .getState()
      .review('p1', 'approve', '人工确认');

    expect(receipt).toMatchObject({ proposal_id: 'p1', status: 'APPROVED' });
    const reviewPosts = postCalls().filter(([url]) => url.endsWith('/review'));
    expect(reviewPosts).toHaveLength(1);
    expect(JSON.parse(String(reviewPosts[0]?.[1].body))).toEqual({
      decision: 'approve',
      actor: JMR_REVIEW_ACTOR,
      reason: '人工确认',
    });

    const state = useJmrStore.getState();
    expect(state.reviewPhase).toBe('success');
    expect(state.reviewReceipt?.audit_id).toBe('audit-1');
    // 列表状态来自服务端重读，而不是前端先改。
    expect(state.proposals[0]?.status).toBe('APPROVED');
    expect(state.detail?.status).toBe('APPROVED');
    expect(state.selectedProposalId).toBe('p1');
  });

  it('review 失败时保留 PENDING，不伪造批准结果', async () => {
    mockInitialize.mockResolvedValue(makeRuntime());
    let reviewPosted = false;
    installFetch(async (url, init) => {
      if (url.endsWith('/proposals/p1/review') && init.method === 'POST') {
        reviewPosted = true;
        return errorResponse(409, 'jmr_source_stale', 'source changed');
      }
      if (url.includes('/proposals?')) {
        return jsonResponse(page([proposal()], 1));
      }
      if (url.endsWith('/proposals/p1')) {
        return jsonResponse({ data: DETAIL });
      }
      throw new Error(`unexpected ${url}`);
    });

    await useJmrStore.getState().loadProposals({ status: 'ALL' });
    await useJmrStore.getState().loadDetail('p1');
    const before = useJmrStore.getState().proposals[0]?.status;

    const receipt = await useJmrStore
      .getState()
      .review('p1', 'approve', '尝试批准');

    expect(reviewPosted).toBe(true);
    expect(receipt).toBeNull();
    const state = useJmrStore.getState();
    expect(state.reviewPhase).toBe('error');
    expect(state.reviewError).toContain('来源记忆');
    expect(state.reviewReceipt).toBeNull();
    expect(state.proposals[0]?.status).toBe(before);
    expect(state.detail?.status).toBe('PENDING');
    expect(state.proposals[0]?.status).toBe('PENDING');
  });

  it('review 把 401 映射为可展示的鉴权错误', async () => {
    mockInitialize.mockResolvedValue(makeRuntime());
    installFetch(async (url, init) => {
      if (url.endsWith('/review') && init.method === 'POST') {
        return errorResponse(401, 'unauthorized');
      }
      throw new Error(`unexpected ${url}`);
    });

    const receipt = await useJmrStore
      .getState()
      .review('p1', 'reject');

    expect(receipt).toBeNull();
    expect(useJmrStore.getState().reviewPhase).toBe('error');
    expect(useJmrStore.getState().reviewError).toContain('鉴权失败');
  });

  it('controlRun 调用暂停端点并重读运行状态', async () => {
    mockInitialize.mockResolvedValue(makeRuntime());
    installFetch(async (url, init) => {
      if (url.endsWith('/runs/t1/pause') && init.method === 'POST') {
        return jsonResponse({
          data: { task_id: 't1', status: 'PAUSED', noop: false, event_id: 'e1' },
        });
      }
      if (url.endsWith('/runs/t1')) {
        return jsonResponse({ data: run('t1', 'PAUSED') });
      }
      throw new Error(`unexpected ${url}`);
    });

    const ok = await useJmrStore.getState().controlRun('t1', 'pause', '维护');

    expect(ok).toBe(true);
    const state = useJmrStore.getState();
    expect(state.controlPhase).toBe('success');
    expect(state.controlMessage).toContain('暂停');
    expect(state.runs[0]?.status).toBe('PAUSED');
    const pausePost = postCalls().find(([url]) => url.endsWith('/runs/t1/pause'));
    expect(JSON.parse(String(pausePost?.[1].body))).toEqual({ reason: '维护' });
  });
});
