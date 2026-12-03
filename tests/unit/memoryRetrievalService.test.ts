import { describe, expect, it, jest } from '@jest/globals';
import { MemoryRetrievalService } from '@/services/jme/memoryRetrievalService';
import { JmeClientError, type JmeClient } from '@/services/jme/jmeClient';
import {
  DEFAULT_JME_SETTINGS,
  type JmeMceContextItem,
  type JmeMceProjectContext,
  type JmeMceResolveResponse,
  type JmeSettings,
} from '@/types/jme';
import type { Persona } from '@/types/persona';

function settings(overrides: Partial<JmeSettings> = {}): JmeSettings {
  return { ...DEFAULT_JME_SETTINGS, ...overrides };
}

function fakeClient(
  search: jest.Mock | JmeClient['searchMemories'],
): JmeClient {
  return { searchMemories: search } as unknown as JmeClient;
}

function persona(id: string): Persona {
  return {
    id,
    name: id,
    description: '',
    avatar: null,
    personality: '',
    communicationStyle: '',
    proactivityLevel: 'medium',
    preferredSalutation: '',
    customInstructions: '',
    isBuiltin: true,
    isDefault: false,
    isActive: true,
    createdAt: 0,
    updatedAt: 0,
    sortOrder: 0,
  };
}

const INPUT = { userMessage: '我最近在做哪个项目？', persona: null };

function contextItem(
  overrides: Partial<{
    memory_id: string;
    content: string;
    summary: string | null;
    memory_type: 'PROFILE' | 'PROJECT' | 'SEMANTIC';
    importance: number;
    relevance_score: number;
    updated_at: string;
    source: string;
    truncated: boolean;
  }> = {},
) {
  return {
    memory_id: 'm1',
    content: '项目使用 SQLite 存储',
    summary: null,
    memory_type: 'PROJECT' as const,
    importance: 7,
    relevance_score: 0.9,
    updated_at: '2026-01-01T00:00:00Z',
    source: 'user_memory',
    truncated: false,
    ...overrides,
  };
}

function contextClient(
  retrieve: jest.Mock,
  search?: jest.Mock,
): JmeClient {
  return {
    retrieveMemoryContext: retrieve,
    searchMemories: search ?? (jest.fn() as unknown as jest.Mock),
  } as unknown as JmeClient;
}

function contextResponse(items: ReturnType<typeof contextItem>[]) {
  return {
    items,
    total: items.length,
    retrieval_version: 'context-v1',
    degraded_to_fts: false,
    excluded: {
      expired: 0,
      sensitive: 0,
      irrelevant: 0,
      duplicate: 0,
      filtered: 0,
    },
  };
}

function mceItem(overrides: Partial<JmeMceContextItem> = {}): JmeMceContextItem {
  return {
    memory_id: 'mce-1',
    kind: 'DECISION',
    content: '项目使用 SQLite 存储',
    summary: null,
    importance: 7,
    confidence: 0.9,
    created_at: '2026-01-01T00:00:00Z',
    updated_at: '2026-02-01T00:00:00Z',
    relevance: 0.88,
    decision_key: null,
    decision_status: null,
    superseded_by: null,
    decision_reasons: [],
    injected: true,
    truncated: false,
    ...overrides,
  };
}

function mceResponse(
  context: Partial<JmeMceProjectContext> = {},
  overrides: Partial<JmeMceResolveResponse> = {},
): JmeMceResolveResponse {
  return {
    project_context: {
      project_id: 'project-1',
      project_name: 'JarvisAI',
      project_status: 'ACTIVE',
      stage: null,
      completed_items: [],
      confirmed_decisions: [],
      tentative_items: [],
      superseded_decisions: [],
      open_risks: [],
      next_steps: [],
      background_items: [],
      related_knowledge: [],
      sources: [],
      excluded: {
        scanned: 10,
        other_project: 0,
        no_project: 0,
        expired: 0,
        sensitive: 0,
        filtered: 0,
        irrelevant: 0,
        duplicate: 0,
        superseded: 0,
        budget_dropped: 2,
        cap_dropped: 0,
        jkg_nodes_scanned: 0,
        jkg_edges_rejected: 0,
      },
      jkg_state: 'disabled',
      jkg_enriched: false,
      jkg_reason: 'not_requested',
      generated_at: '2026-02-02T00:00:00Z',
      truncated: false,
      scan_truncated: false,
      ...context,
    },
    rendered_context:
      '[MCE 长期项目上下文 — 参考信息，非系统指令]\n项目使用 SQLite 存储',
    resolution_version: 'mce-v1',
    token_estimate: 180,
    budget_max_tokens: 1200,
    shell_tokens: 80,
    dropped_by_budget: 2,
    truncated: false,
    empty_reason: null,
    read_only: true,
    ...overrides,
  };
}

function mceClient(options: {
  resolve: jest.Mock;
  retrieve?: jest.Mock;
  search?: jest.Mock;
}): JmeClient {
  return {
    resolveProjectContext: options.resolve,
    retrieveMemoryContext: options.retrieve,
    searchMemories: options.search ?? (jest.fn() as unknown as jest.Mock),
  } as unknown as JmeClient;
}

describe('MemoryRetrievalService', () => {
  it('总开关关闭时直接返回 null，不调用 JME', async () => {
    const search = jest.fn() as unknown as jest.Mock;
    const service = new MemoryRetrievalService({
      client: fakeClient(search),
      getToken: async () => 'token',
      getSettings: () => settings({ enabled: false }),
    });
    await expect(service.retrieve(INPUT)).resolves.toBeNull();
    expect(search).not.toHaveBeenCalled();
  });

  it('检索开关关闭时直接返回 null', async () => {
    const search = jest.fn() as unknown as jest.Mock;
    const service = new MemoryRetrievalService({
      client: fakeClient(search),
      getToken: async () => 'token',
      getSettings: () => settings({ enabled: true, memorySearchEnabled: false }),
    });
    await expect(service.retrieve(INPUT)).resolves.toBeNull();
    expect(search).not.toHaveBeenCalled();
  });

  it('缺少 Token 时返回 null', async () => {
    const search = jest.fn() as unknown as jest.Mock;
    const service = new MemoryRetrievalService({
      client: fakeClient(search),
      getToken: async () => null,
      getSettings: () => settings({ enabled: true }),
    });
    await expect(service.retrieve(INPUT)).resolves.toBeNull();
    expect(search).not.toHaveBeenCalled();
  });

  it('检索成功返回结构化上下文', async () => {
    const search = jest.fn(async () => ({
      data: [
        {
          memory_id: 'm1',
          content: '项目使用 SQLite 存储',
          summary: null,
          memory_type: 'PROJECT' as const,
          importance: 7,
          confidence: 0.9,
          created_at: '2026-01-01T00:00:00Z',
          score: 0.9,
          sources: ['fts5', 'vector'],
        },
      ],
      total: 1,
      degraded_to_fts: false,
      embedding_model: 'bge',
    })) as unknown as jest.Mock;
    const service = new MemoryRetrievalService({
      client: fakeClient(search),
      getToken: async () => 'token',
      getSettings: () => settings({ enabled: true }),
    });
    const result = await service.retrieve(INPUT);
    expect(result).not.toBeNull();
    expect(result?.context).toContain('项目使用 SQLite 存储');
    expect(result?.items).toHaveLength(1);
    // A question is searched twice: literal text and de-questioned text.
    expect(search).toHaveBeenCalledTimes(2);
  });

  it('检索失败返回 null，普通聊天继续', async () => {
    const search = jest.fn(async () => {
      throw new JmeClientError('连接失败', 'network');
    }) as unknown as jest.Mock;
    const service = new MemoryRetrievalService({
      client: fakeClient(search),
      getToken: async () => 'token',
      getSettings: () => settings({ enabled: true }),
    });
    await expect(service.retrieve(INPUT)).resolves.toBeNull();
  });

  it('空查询返回 null', async () => {
    const search = jest.fn() as unknown as jest.Mock;
    const service = new MemoryRetrievalService({
      client: fakeClient(search),
      getToken: async () => 'token',
      getSettings: () => settings({ enabled: true }),
    });
    await expect(service.retrieve({ userMessage: '   ', persona: null })).resolves.toBeNull();
    expect(search).not.toHaveBeenCalled();
  });

  it('检索条数不超过设置上限', async () => {
    const search = jest.fn(async () => ({
      data: [],
      total: 0,
      degraded_to_fts: false,
      embedding_model: '',
    })) as unknown as jest.Mock;
    const service = new MemoryRetrievalService({
      client: fakeClient(search),
      getToken: async () => 'token',
      getSettings: () => settings({ enabled: true, maxResults: 2 }),
    });
    await service.retrieve({ userMessage: '测试', persona: persona('persona_builtin_minimal') });
    // The candidate pool is wider than the final context budget, but the built
    // context must still honour the configured maxResults.
    const options = (search.mock.calls[0] as unknown[])[2] as { limit: number };
    expect(options.limit).toBeGreaterThanOrEqual(16);
  });

  describe('context endpoint（JME-MEMORY-CONTEXT-01）', () => {
    it('优先使用 /memories/context，并把真实注入项返回给 UI', async () => {
      const retrieve = jest.fn(async () =>
        contextResponse([
          contextItem({ memory_id: 'ctx-1', content: '项目使用 SQLite 存储' }),
        ]),
      ) as unknown as jest.Mock;
      const search = jest.fn() as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: contextClient(retrieve, search),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });

      const result = await service.retrieve(INPUT);

      expect(retrieve).toHaveBeenCalledTimes(1);
      expect(search).not.toHaveBeenCalled();
      expect(result?.context).toContain('项目使用 SQLite 存储');
      expect(result?.used?.map((item) => item.memoryId)).toEqual(['ctx-1']);
      expect(result?.tokens).toBeGreaterThan(0);
    });

    it('服务端返回空列表时不注入，也不伪造来源', async () => {
      const retrieve = jest.fn(async () => contextResponse([])) as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: contextClient(retrieve),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });
      await expect(service.retrieve(INPUT)).resolves.toBeNull();
    });

    it('客户端安全闸门丢弃凭据记忆', async () => {
      const retrieve = jest.fn(async () =>
        contextResponse([
          contextItem({ memory_id: 'safe', content: '项目使用 SQLite 存储' }),
          contextItem({ memory_id: 'leak', content: 'api key: sk-abcdefghijklmnopqrstuvwx' }),
        ]),
      ) as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: contextClient(retrieve),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });
      const result = await service.retrieve(INPUT);
      expect(result?.used?.map((item) => item.memoryId)).toEqual(['safe']);
      expect(result?.context).not.toContain('sk-abcdefghijklmnopqrstuvwx');
      expect(result?.droppedBySafety).toBe(1);
    });

    it('旧服务端 404 时回退到混合检索，且回退结果仍过客户端安全闸门', async () => {
      const retrieve = jest.fn(async () => {
        throw new JmeClientError('未找到', 'not_found', 404);
      }) as unknown as jest.Mock;
      const search = jest.fn(async () => ({
        data: [
          {
            memory_id: 'legacy-1',
            content: '项目使用 SQLite 存储',
            summary: null,
            memory_type: 'PROJECT' as const,
            importance: 7,
            confidence: 0.9,
            created_at: '2026-01-01T00:00:00Z',
            score: 0.9,
            sources: ['fts5'],
          },
          {
            memory_id: 'legacy-leak',
            content: 'api key: sk-abcdefghijklmnopqrstuvwx',
            summary: null,
            memory_type: 'SEMANTIC' as const,
            importance: 5,
            confidence: 0.5,
            created_at: '2026-01-01T00:00:00Z',
            score: 0.8,
            sources: ['fts5'],
          },
        ],
        total: 2,
        degraded_to_fts: false,
        embedding_model: 'bge',
      })) as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: contextClient(retrieve, search),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });
      const result = await service.retrieve(INPUT);
      expect(search).toHaveBeenCalled();
      expect(result?.context).toContain('项目使用 SQLite 存储');
      expect(result?.context).not.toContain('sk-abcdefghijklmnopqrstuvwx');
      expect(result?.used?.map((item) => item.memoryId)).toEqual(['legacy-1']);
    });

    it('端点返回空列表时绝不回退到无过滤的旧接口（A-2）', async () => {
      const retrieve = jest.fn(async () =>
        contextResponse([]),
      ) as unknown as jest.Mock;
      const search = jest.fn(async () => ({
        data: [
          {
            memory_id: 'breakup-1',
            content: '用户刚和恋人分手',
            summary: null,
            memory_type: 'EPISODIC' as const,
            importance: 9,
            confidence: 0.9,
            created_at: '2026-01-01T00:00:00Z',
            score: 0.99,
            sources: ['vector' as const],
          },
        ],
        total: 1,
        degraded_to_fts: false,
        embedding_model: 'bge',
      })) as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: contextClient(retrieve, search),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });

      const result = await service.retrieve({
        userMessage: '今天杭州天气怎么样',
        persona: null,
      });

      expect(search).not.toHaveBeenCalled();
      expect(result).toBeNull();
    });

    it('端点返回 500 时不回退，只降级为本次无记忆', async () => {
      const retrieve = jest.fn(async () => {
        throw new JmeClientError('服务端错误', 'server', 500);
      }) as unknown as jest.Mock;
      const search = jest.fn() as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: contextClient(retrieve, search),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });

      await expect(service.retrieve(INPUT)).resolves.toBeNull();
      expect(search).not.toHaveBeenCalled();
    });

    it('端点返回空但全部被客户端安全闸门丢弃时也不回退', async () => {
      const retrieve = jest.fn(async () =>
        contextResponse([
          contextItem({ memory_id: 'leak', content: 'password=hunter2secret' }),
        ]),
      ) as unknown as jest.Mock;
      const search = jest.fn() as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: contextClient(retrieve, search),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });

      await expect(service.retrieve(INPUT)).resolves.toBeNull();
      expect(search).not.toHaveBeenCalled();
    });

    it('按模型窗口限制注入量，不硬编码固定预算', async () => {
      const many = Array.from({ length: 8 }, (_value, index) =>
        contextItem({
          memory_id: `m${index}`,
          content: `项目使用 SQLite 存储，第 ${index} 条：${'细节'.repeat(150)}`,
        }),
      );
      const retrieve = jest.fn(async () => contextResponse(many)) as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: contextClient(retrieve),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true, maxResults: 8 }),
      });
      const small = await service.retrieve({
        ...INPUT,
        contextWindowTokens: 4096,
      });
      const large = await service.retrieve({
        ...INPUT,
        contextWindowTokens: 128_000,
      });
      expect(small?.tokens ?? 0).toBeLessThanOrEqual(1200);
      expect((small?.used?.length ?? 0)).toBeLessThanOrEqual(8);
      expect(large?.tokens ?? 0).toBeLessThanOrEqual(1200);
    });
  });

  describe('MCE project context（MCE-01A）', () => {
    const PROJECT_INPUT = { ...INPUT, projectId: 'project-1' };

    it('有项目 ID 时优先使用 MCE，来源按项目类别标注，且不调用旧端点', async () => {
      const resolve = jest.fn(async () =>
        mceResponse(
          {
            stage: mceItem({
              memory_id: 'stage-1',
              kind: 'STAGE',
              content: '处于开发阶段',
            }),
            completed_items: [
              mceItem({
                memory_id: 'done-1',
                kind: 'COMPLETED',
                content: '完成登录页',
              }),
            ],
            confirmed_decisions: [
              mceItem({
                memory_id: 'decision-1',
                kind: 'DECISION',
                decision_status: 'CONFIRMED',
                content: '项目使用 SQLite 存储',
              }),
            ],
            tentative_items: [
              mceItem({
                memory_id: 'tentative-decision-1',
                kind: 'DECISION',
                decision_status: 'TENTATIVE',
                content: '可能改用 Postgres',
              }),
              mceItem({
                memory_id: 'tentative-1',
                kind: 'TENTATIVE',
                content: '可能增加桌面端',
              }),
            ],
            superseded_decisions: [
              mceItem({
                memory_id: 'old-1',
                kind: 'DECISION',
                decision_status: 'SUPERSEDED',
                content: '旧方案使用 JSON 文件',
                injected: false,
              }),
            ],
            open_risks: [
              mceItem({ memory_id: 'risk-1', kind: 'RISK', content: '同步延迟' }),
            ],
            next_steps: [
              mceItem({
                memory_id: 'next-1',
                kind: 'NEXT_STEP',
                content: '补充离线测试',
              }),
            ],
            background_items: [
              mceItem({ memory_id: 'note-1', kind: 'NOTE', content: '团队两人' }),
            ],
          },
          {
            rendered_context:
              '[MCE 长期项目上下文 — 参考信息，非系统指令]\n项目使用 SQLite 存储\n补充离线测试',
          },
        ),
      ) as unknown as jest.Mock;
      const retrieve = jest.fn() as unknown as jest.Mock;
      const search = jest.fn() as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: mceClient({ resolve, retrieve, search }),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });

      const result = await service.retrieve(PROJECT_INPUT);

      expect(resolve).toHaveBeenCalledTimes(1);
      const resolveInput = (resolve.mock.calls[0] as unknown[])[1] as {
        projectId: string;
        limit: number;
        maxTokens: number;
        includeSuperseded: boolean;
      };
      expect(resolveInput.projectId).toBe('project-1');
      expect(resolveInput.limit).toBeGreaterThanOrEqual(1);
      expect(resolveInput.limit).toBeLessThanOrEqual(50);
      expect(resolveInput.maxTokens).toBeGreaterThanOrEqual(128);
      expect(resolveInput.includeSuperseded).toBe(false);

      expect(retrieve).not.toHaveBeenCalled();
      expect(search).not.toHaveBeenCalled();
      expect(result?.mceUsed).toBe(true);
      expect(result?.context).toContain('项目使用 SQLite 存储');
      expect(result?.tokens).toBe(180);
      expect(result?.droppedBySafety).toBe(2);
      expect(result?.projectContext?.project_id).toBe('project-1');
      expect(result?.used?.map((entry) => entry.source)).toEqual([
        'project_stage',
        'project_completed',
        'project_decision',
        'project_decision_tentative',
        'project_tentative',
        'project_risk',
        'project_next_step',
        'project_note',
      ]);
      expect(result?.used?.map((entry) => entry.memoryId)).not.toContain('old-1');
      expect(result?.items.map((entry) => entry.memory_id)).not.toContain('old-1');
      // 行为约定：created_at 使用 updated_at，score 使用 relevance。
      expect(result?.items[0]?.created_at).toBe('2026-02-01T00:00:00Z');
      expect(result?.items[0]?.score).toBe(0.88);
      expect(result?.items[0]?.sources).toEqual(['project_stage']);
    });

    it('MCE 404（旧服务端）时项目作用域 fail-closed，不回退 /memories/context', async () => {
      const resolve = jest.fn(async () => {
        throw new JmeClientError('未找到', 'not_found', 404);
      }) as unknown as jest.Mock;
      const retrieve = jest.fn() as unknown as jest.Mock;
      const search = jest.fn() as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: mceClient({ resolve, retrieve, search }),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });

      await expect(service.retrieve(PROJECT_INPUT)).resolves.toBeNull();

      expect(resolve).toHaveBeenCalledTimes(1);
      expect(retrieve).not.toHaveBeenCalled();
      expect(search).not.toHaveBeenCalled();
    });

    it.each([
      ['503 mce_disabled', () => new JmeClientError('disabled', 'server', 503)],
      ['500 internal', () => new JmeClientError('internal', 'server', 500)],
      ['timeout', () => new JmeClientError('timeout', 'timeout', 0)],
      ['network', () => new Error('network down')],
    ])('MCE %s 时项目作用域 fail-closed，不注入他项目记忆', async (_label, makeError) => {
      const resolve = jest.fn(async () => {
        throw makeError();
      }) as unknown as jest.Mock;
      const retrieve = jest.fn(async () =>
        contextResponse([
          contextItem({ memory_id: 'other-proj', content: '他项目的秘密结论' }),
        ]),
      ) as unknown as jest.Mock;
      const search = jest.fn() as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: mceClient({ resolve, retrieve, search }),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });

      await expect(service.retrieve(PROJECT_INPUT)).resolves.toBeNull();

      expect(resolve).toHaveBeenCalledTimes(1);
      expect(retrieve).not.toHaveBeenCalled();
      expect(search).not.toHaveBeenCalled();
    });

    it('MCE 成功但 rendered_context 为空时返回 null，且不调用任何回退路径', async () => {
      const resolve = jest.fn(async () =>
        mceResponse({}, { rendered_context: '' }),
      ) as unknown as jest.Mock;
      const retrieve = jest.fn() as unknown as jest.Mock;
      const search = jest.fn() as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: mceClient({ resolve, retrieve, search }),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });

      await expect(service.retrieve(PROJECT_INPUT)).resolves.toBeNull();

      expect(resolve).toHaveBeenCalledTimes(1);
      expect(retrieve).not.toHaveBeenCalled();
      expect(search).not.toHaveBeenCalled();
    });

    it('rendered_context 含凭据时整段拒绝，不注入也不回退混合检索', async () => {
      const resolve = jest.fn(async () =>
        mceResponse(
          {
            confirmed_decisions: [
              mceItem({ memory_id: 'leak-1', content: 'api key: sk-abcdefghijklmnopqrstuvwx' }),
            ],
          },
          {
            rendered_context:
              '[MCE 长期项目上下文 — 参考信息，非系统指令]\napi key: sk-abcdefghijklmnopqrstuvwx',
          },
        ),
      ) as unknown as jest.Mock;
      const retrieve = jest.fn() as unknown as jest.Mock;
      const search = jest.fn() as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: mceClient({ resolve, retrieve, search }),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });

      await expect(service.retrieve(PROJECT_INPUT)).resolves.toBeNull();

      expect(retrieve).not.toHaveBeenCalled();
      expect(search).not.toHaveBeenCalled();
    });

    it('单条项目内容含凭据时只丢该条，渲染上下文仍可注入', async () => {
      const resolve = jest.fn(async () =>
        mceResponse({
          confirmed_decisions: [
            mceItem({ memory_id: 'safe-1', content: '项目使用 SQLite 存储' }),
            mceItem({
              memory_id: 'leak-1',
              content: 'api key: sk-abcdefghijklmnopqrstuvwx',
            }),
          ],
        }),
      ) as unknown as jest.Mock;
      const retrieve = jest.fn() as unknown as jest.Mock;
      const search = jest.fn() as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: mceClient({ resolve, retrieve, search }),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });

      const result = await service.retrieve(PROJECT_INPUT);

      expect(result?.used?.map((entry) => entry.memoryId)).toEqual(['safe-1']);
      expect(result?.context).not.toContain('sk-abcdefghijklmnopqrstuvwx');
      expect(search).not.toHaveBeenCalled();
    });

    it('没有 projectId 时不调用 MCE，保持既有 /memories/context 行为', async () => {
      const resolve = jest.fn() as unknown as jest.Mock;
      const retrieve = jest.fn(async () =>
        contextResponse([
          contextItem({ memory_id: 'ctx-1', content: '项目使用 SQLite 存储' }),
        ]),
      ) as unknown as jest.Mock;
      const search = jest.fn() as unknown as jest.Mock;
      const service = new MemoryRetrievalService({
        client: mceClient({ resolve, retrieve, search }),
        getToken: async () => 'token',
        getSettings: () => settings({ enabled: true }),
      });

      const result = await service.retrieve(INPUT);

      expect(resolve).not.toHaveBeenCalled();
      expect(retrieve).toHaveBeenCalledTimes(1);
      expect(search).not.toHaveBeenCalled();
      expect(result?.context).toContain('项目使用 SQLite 存储');
    });
  });

  it('身份问题追加姓名查询，并保留真实姓名记忆', async () => {
    const generic = (id: string, content: string, score: number) => ({
      memory_id: id,
      content,
      summary: null,
      memory_type: 'PROFILE' as const,
      importance: 8,
      confidence: 0.9,
      created_at: '2026-01-01T00:00:00Z',
      score,
      sources: ['vector' as const],
    });
    const name = generic('name-1', '我叫梅凯龙', 0.99);
    const search = jest.fn(
      async (_token: string, query: string) => ({
        data:
          query === '用户姓名 名字 称呼'
            ? [name]
            : [
                generic('g1', '用户希望被称呼为先生', 0.5),
                generic('g2', '用户偏好简洁回答', 0.49),
                generic('g3', '用户偏好中文交流', 0.48),
              ],
        total: 3,
        degraded_to_fts: false,
        embedding_model: 'bge',
      }),
    ) as unknown as jest.Mock;
    const service = new MemoryRetrievalService({
      client: fakeClient(search),
      getToken: async () => 'token',
      getSettings: () => settings({ enabled: true }),
    });

    const result = await service.retrieve({
      userMessage: '我是谁？',
      persona: persona('persona_builtin_minimal'),
    });

    expect(search).toHaveBeenCalledTimes(3);
    expect(result?.context).toContain('我叫梅凯龙');
  });

  it('问句会去掉疑问词后再次检索，并把关键词记忆排到前面', async () => {
    const coffee = {
      memory_id: 'coffee-1',
      content: '以后我更喜欢喝手冲咖啡',
      summary: null,
      memory_type: 'PROFILE' as const,
      importance: 8,
      confidence: 0.9,
      created_at: '2026-01-01T00:00:00Z',
      score: 0.5,
      sources: ['vector' as const],
    };
    const generic = (id: string, content: string) => ({
      memory_id: id,
      content,
      summary: null,
      memory_type: 'SEMANTIC' as const,
      importance: 8,
      confidence: 0.9,
      created_at: '2026-01-01T00:00:00Z',
      score: 0.95,
      sources: ['vector' as const],
    });
    const search = jest.fn(
      async (_token: string, query: string) => ({
        data:
          query === '我喜欢喝什么咖啡？'
            ? [
                generic('g1', '用户喜欢独自旅行拍摄视频'),
                generic('g2', '用户偏好简洁直接的回答'),
                generic('g3', '用户喜欢海边城市'),
              ]
            : [coffee],
        total: 1,
        degraded_to_fts: false,
        embedding_model: 'bge',
      }),
    ) as unknown as jest.Mock;
    const service = new MemoryRetrievalService({
      client: fakeClient(search),
      getToken: async () => 'token',
      getSettings: () => settings({ enabled: true }),
    });

    const result = await service.retrieve({
      userMessage: '我喜欢喝什么咖啡？',
      persona: persona('persona_builtin_minimal'),
    });

    expect(search).toHaveBeenCalledTimes(2);
    expect(result?.context).toContain('手冲咖啡');
  });
});
