import { afterAll, afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { waitFor } from '@testing-library/react-native';
import { DEFAULT_JME_SETTINGS, type JmeSettings } from '@/types/jme';

/**
 * JME-6 功能回归：全部基于真实 initializeJmeRuntime() 装配出的 Runtime，
 * 不通过 setJmeRuntime() 注入伪造实例。
 */

const TOKEN = 'flow-test-token-do-not-persist';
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

import {
  getJmeRuntime,
  getMemoryProvider,
  initializeJmeRuntime,
  setJmeRuntime,
} from '@/services/jme/jmeProvider';
import { useJmeManagementStore } from '@/stores/jmeManagementStore';
import { useChatStore } from '@/stores/chatStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { createFakeChatEngine, FAKE_REPLY_TEXT } from './helpers/fakeChatEngine';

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

const CONFIRMATION_TOKEN = 'confirmation-token-for-jw01-flow-test';

const FORGET_REQUEST_BASE = {
  id: 'fr1',
  memory_id: 'm1',
  request_source: 'USER_INTERFACE',
  requester_label: '',
  reason: null,
  authentication_level: 'API_TOKEN_SHARED',
  authorization_verification_result: 'NOT_VERIFIED',
  requested_at: '2026-01-01T00:00:01Z',
  confirmation_expires_at: '2026-01-01T00:05:01Z',
  decided_at: null,
  decided_by: null,
  decision_source: null,
  executed_at: null,
  execution_result: null,
  failure_reason: null,
  updated_at: '2026-01-01T00:00:01Z',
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

/**
 * This mock emulates a LEGACY JME server: it only has /hybrid-search.
 *
 * JME-MEMORY-CONTEXT-01 only falls back to /hybrid-search on 404, so a server
 * without /memories/context must answer 404. Returning `200 {data: true}` for
 * every unknown URL would be read as a successful empty result, and the
 * fallback path these tests exist to verify would never run.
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
  if (url.includes('/candidates/c1/approve') || url.includes('/candidates/c1/reject')) {
    return jsonResponse({
      data: {
        ...CANDIDATE,
        status: url.includes('approve') ? 'APPROVED' : 'REJECTED',
      },
    });
  }
  if (url.includes('/api/v1/memories/candidates')) {
    return jsonResponse({ data: [CANDIDATE], meta: { total: 1 } });
  }
  if (url.includes('/api/v1/memories/extract')) {
    return jsonResponse({
      conversation_id: 'conv_1',
      engine: 'local',
      candidates: [CANDIDATE],
      counts: { PENDING: 1, APPROVED: 0, REJECTED: 0 },
    });
  }
  if (url.includes('/archive') || url.includes('/restore')) {
    return jsonResponse({ data: true });
  }
  // JW-01: 两步遗忘。申请返回一次性令牌；批准返回已执行。
  if (url.includes('/forget-requests') && url.endsWith('/approve')) {
    return jsonResponse({
      data: {
        ...FORGET_REQUEST_BASE,
        status: 'EXECUTED',
        executed_at: '2026-01-01T00:00:05Z',
        execution_result: 'DELETED',
        awaiting_user_decision: false,
        memory_forgotten: true,
      },
    });
  }
  if (url.includes('/forget-requests')) {
    return jsonResponse({
      data: {
        ...FORGET_REQUEST_BASE,
        status: 'PENDING',
        awaiting_user_decision: true,
        memory_forgotten: false,
        confirmation_token: CONFIRMATION_TOKEN,
        reused_existing: false,
      },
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

interface RecordedCall {
  url: string;
  method: string;
}

function recorded(): RecordedCall[] {
  return mockFetch.mock.calls.map((call) => ({
    url: String(call[0]),
    method: call[1]?.method ?? 'GET',
  }));
}

async function waitForGenerationToFinish(): Promise<void> {
  await waitFor(
    () => expect(useChatStore.getState().isGenerating).toBe(false),
    { interval: 20, timeout: 5000 },
  );
}

describe('JME 功能回归（真实 Runtime）', () => {
  beforeEach(async () => {
    mockSettings = {
      ...DEFAULT_JME_SETTINGS,
      enabled: true,
      memorySearchEnabled: true,
      autoExtractionEnabled: true,
      baseUrl: BASE,
      minExtractLength: 4,
    };
    setJmeRuntime(null);
    useJmeManagementStore.getState().reset();
    useChatStore.getState().reset();
    setChatEngine(createFakeChatEngine());
    mockGetJmeTokenStore.mockReset();
    mockGetJmeTokenStore.mockImplementation(async () => mockTokenStore);
    mockRepo.getJmeSettings.mockReset();
    mockRepo.getJmeSettings.mockImplementation(async () => ({ ...mockSettings }));
    mockFetch.mockReset();
    mockFetch.mockImplementation(async (url: string) => responseFor(url));
    globalThis.fetch = mockFetch as unknown as typeof fetch;
    await initializeJmeRuntime();
  });

  afterEach(() => {
    setChatEngine(null);
    useChatStore.getState().reset();
    useJmeManagementStore.getState().reset();
    setJmeRuntime(null);
  });

  afterAll(() => {
    globalThis.fetch = originalFetch;
  });

  it('候选列表加载：真实 Runtime 下读取到候选并清零错误', async () => {
    await useJmeManagementStore.getState().loadCandidates();

    const state = useJmeManagementStore.getState();
    expect(state.candidates).toHaveLength(1);
    expect(state.candidates[0]?.id).toBe('c1');
    expect(state.candidateTotal).toBe(1);
    expect(state.error).toBeNull();
    expect(recorded().some((call) => call.url.includes('/api/v1/memories/candidates'))).toBe(true);
  });

  it('候选审批：批准与拒绝都走 JME 接口并刷新列表', async () => {
    await useJmeManagementStore.getState().reviewCandidate('c1', 'approve');
    expect(
      recorded().some(
        (call) => call.method === 'POST' && call.url.includes('/candidates/c1/approve'),
      ),
    ).toBe(true);

    await useJmeManagementStore.getState().reviewCandidate('c1', 'reject');
    expect(
      recorded().some(
        (call) => call.method === 'POST' && call.url.includes('/candidates/c1/reject'),
      ),
    ).toBe(true);
    expect(recorded().filter((call) => call.method === 'GET' && call.url.includes('/candidates'))).toHaveLength(2);
  });

  it('记忆列表加载：按 ACTIVE 过滤并返回记忆', async () => {
    await useJmeManagementStore.getState().loadMemories();

    const state = useJmeManagementStore.getState();
    expect(state.memories).toHaveLength(1);
    expect(state.memories[0]?.id).toBe('m1');
    expect(state.memoryTotal).toBe(1);
    expect(
      recorded().some(
        (call) => call.url.includes('/api/v1/memories?') && call.url.includes('status=ACTIVE'),
      ),
    ).toBe(true);
  });

  it('归档 / 恢复：两个动作调用对应接口并刷新列表', async () => {
    const store = useJmeManagementStore.getState();
    await store.archiveMemory('m1');
    await store.restoreMemory('m1');

    expect(recorded().some((call) => call.method === 'POST' && call.url.includes('/m1/archive'))).toBe(true);
    expect(recorded().some((call) => call.method === 'POST' && call.url.includes('/m1/restore'))).toBe(true);
    expect(recorded().filter((call) => call.method === 'GET' && call.url.includes('/api/v1/memories?'))).toHaveLength(2);
    expect(useJmeManagementStore.getState().error).toBeNull();
  });

  it('两步遗忘：申请不删记忆，确认后才执行', async () => {
    const store = useJmeManagementStore.getState();

    // 第一步：只创建申请，不发出任何 DELETE。
    const accepted = await store.requestForget('m1', '测试遗忘');
    expect(accepted).toBe(true);
    expect(recorded().some((call) => call.method === 'POST' && call.url.includes('/m1/forget-requests'))).toBe(true);
    expect(recorded().some((call) => call.method === 'DELETE')).toBe(false);
    expect(useJmeManagementStore.getState().forgetPhase).toBe('pending');
    // 申请成功不等于已遗忘。
    expect(useJmeManagementStore.getState().pendingForget?.requestId).toBe('fr1');

    // 第二步：确认遗忘，携带一次性令牌。
    const done = await store.confirmForget('m1');
    expect(done).toBe(true);
    expect(recorded().some((call) => call.method === 'POST' && call.url.endsWith('/forget-requests/fr1/approve'))).toBe(true);
    expect(useJmeManagementStore.getState().forgetPhase).toBe('forgotten');
    expect(useJmeManagementStore.getState().pendingForget).toBeNull();
  });

  it('遗忘申请成功但执行失败：不得显示为已遗忘', async () => {
    mockFetch.mockImplementation(async (url: string) => {
      if (url.includes('/forget-requests') && url.endsWith('/approve')) {
        return {
          ok: false,
          status: 403,
          headers: new Headers(),
          text: async () =>
            JSON.stringify({ error: { code: 'forget_token_invalid', message: 'token invalid' } }),
          json: async () => ({ error: { code: 'forget_token_invalid', message: 'token invalid' } }),
        } as unknown as Response;
      }
      return responseFor(url);
    });

    const store = useJmeManagementStore.getState();
    // 先加载列表，才能验证"失败不清空列表"这一性质。
    await store.loadMemories();
    expect(useJmeManagementStore.getState().memories).toHaveLength(1);

    expect(await store.requestForget('m1')).toBe(true);
    expect(await store.confirmForget('m1')).toBe(false);

    const state = useJmeManagementStore.getState();
    expect(state.forgetPhase).toBe('failed');
    expect(state.forgetMessage).toBeNull();
    expect(state.error).not.toBeNull();
    // 未执行成功时列表必须保持原样，绝不能把记忆显示成已删除。
    expect(state.memories).toHaveLength(1);
    expect(state.memories[0]?.status).toBe('ACTIVE');
  });

  it('取消遗忘：不发任何网络请求，也不留下申请', async () => {
    const store = useJmeManagementStore.getState();
    expect(await store.requestForget('m1')).toBe(true);
    const afterRequest = recorded().length;

    store.cancelForget();

    const state = useJmeManagementStore.getState();
    expect(state.forgetPhase).toBe('idle');
    expect(state.pendingForget).toBeNull();
    // 取消是纯前端操作：调用次数不变，且没有任何 approve 请求。
    expect(recorded()).toHaveLength(afterRequest);
    expect(recorded().some((call) => call.url.endsWith('/approve'))).toBe(false);
  });

  it('没有申请凭据时 confirmForget 拒绝执行', async () => {
    const store = useJmeManagementStore.getState();
    expect(await store.confirmForget('m1')).toBe(false);
    expect(recorded().some((call) => call.url.endsWith('/approve'))).toBe(false);
    expect(useJmeManagementStore.getState().forgetPhase).toBe('failed');
  });

  it('聊天前记忆检索：真实 Runtime 的 retrieval 返回上下文', async () => {
    const result = await getMemoryProvider().retrieve({
      userMessage: '我偏好什么回答方式？',
      persona: null,
    });

    expect(result).not.toBeNull();
    expect(result?.context).toContain('用户偏好简洁回答');
    expect(
      recorded().some((call) => call.url.includes('/api/v1/memories/hybrid-search')),
    ).toBe(true);
  });

  it('聊天后自动提取：真实 Runtime 的 extraction 收到调度并请求 /extract', async () => {
    const result = await useChatStore
      .getState()
      .sendMessage('请帮我整理今天的项目进展与后续安排');
    expect(result.ok).toBe(true);
    await waitForGenerationToFinish();

    const runtime = getJmeRuntime();
    expect(runtime).not.toBeNull();
    await runtime?.extraction.flush();

    expect(
      recorded().some((call) => call.method === 'POST' && call.url.includes('/api/v1/memories/extract')),
    ).toBe(true);
  });

  it('JME 断线时检索降级为 null，聊天仍可正常完成', async () => {
    mockFetch.mockImplementation(async () => {
      throw new Error('ECONNREFUSED');
    });

    const memory = await getMemoryProvider().retrieve({
      userMessage: '服务不可用时的聊天',
      persona: null,
    });
    expect(memory).toBeNull();

    const result = await useChatStore.getState().sendMessage('JME 断线时继续聊天');
    expect(result.ok).toBe(true);
    await waitForGenerationToFinish();

    const conversations = Object.values(
      useChatStore.getState().messagesByConversation,
    ).flat();
    expect(
      conversations.some((message) => message.content.includes(FAKE_REPLY_TEXT)),
    ).toBe(true);
  });
});
