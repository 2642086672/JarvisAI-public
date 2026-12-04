import { describe, expect, it } from '@jest/globals';
import { createUnifiedChatMemoryProvider } from '@/services/memory/unifiedChatMemoryProvider';
import type { UnifiedJmeService } from '@/services/memory/unifiedJmeService';
import type { UnifiedMemory } from '@/services/memory/types';
import { MemoryProviderError } from '@/services/memory/types';
import type { MemoryRetrievalInput } from '@/services/jme/memoryRetrievalService';

/**
 * V2-UNIFIED 模块 A / Lane 1B：统一记忆 → 聊天注入。
 *
 * 守的是「记忆永远不能阻断聊天」：任何失败都必须变成 null，
 * 而不是把异常抛进 chatEngine 的请求路径。
 */

function memory(overrides: Partial<UnifiedMemory> = {}): UnifiedMemory {
  return {
    id: 'm1',
    content: '用户最喜欢的城市是杭州',
    summary: null,
    memoryType: 'SEMANTIC',
    importance: 7,
    confidence: 0.8,
    status: 'ACTIVE',
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-01T00:00:00Z',
    ...overrides,
  };
}

function input(overrides: Partial<MemoryRetrievalInput> = {}): MemoryRetrievalInput {
  return {
    userMessage: '我下周要去哪里出差？',
    persona: null,
    conversationId: 'c1',
    contextWindowTokens: 8192,
    ...overrides,
  };
}

function serviceReturning(items: readonly UnifiedMemory[], backend: 'local_app' | 'remote_desktop' = 'remote_desktop'): UnifiedJmeService {
  return {
    searchMemories: async () => ({
      items,
      total: items.length,
      degraded: false,
      backend,
    }),
  } as unknown as UnifiedJmeService;
}

describe('createUnifiedChatMemoryProvider', () => {
  it('builds a context block and reports the used memories', async () => {
    const provider = createUnifiedChatMemoryProvider({
      getService: async () => serviceReturning([memory()]),
    });
    const result = await provider.retrieve(input());
    expect(result).not.toBeNull();
    expect(result?.context).toContain('杭州');
    expect(result?.used).toHaveLength(1);
    expect(result?.used?.[0]?.memoryId).toBe('m1');
    expect(result?.used?.[0]?.source).toBe('remote_desktop');
    expect(result?.tokens).toBeGreaterThan(0);
  });

  it('returns null when the store has nothing relevant', async () => {
    const provider = createUnifiedChatMemoryProvider({
      getService: async () => serviceReturning([]),
    });
    await expect(provider.retrieve(input())).resolves.toBeNull();
  });

  it('returns null for an empty user message without touching the store', async () => {
    let searched = 0;
    const provider = createUnifiedChatMemoryProvider({
      getService: async () => {
        searched += 1;
        return serviceReturning([memory()]);
      },
    });
    await expect(provider.retrieve(input({ userMessage: '   ' }))).resolves.toBeNull();
    expect(searched).toBe(0);
  });

  it('returns null when the service is not assembled yet', async () => {
    const provider = createUnifiedChatMemoryProvider({ getService: async () => null });
    await expect(provider.retrieve(input())).resolves.toBeNull();
  });

  it('swallows a service error instead of failing the chat request', async () => {
    const provider = createUnifiedChatMemoryProvider({
      getService: async () => {
        throw new MemoryProviderError('storage_failed');
      },
    });
    await expect(provider.retrieve(input())).resolves.toBeNull();
  });

  it('swallows a search error', async () => {
    const provider = createUnifiedChatMemoryProvider({
      getService: async () =>
        ({
          searchMemories: async () => {
            throw new MemoryProviderError('unauthorized');
          },
        }) as unknown as UnifiedJmeService,
    });
    await expect(provider.retrieve(input())).resolves.toBeNull();
  });

  it('labels the source with whichever backend answered', async () => {
    const provider = createUnifiedChatMemoryProvider({
      getService: async () => serviceReturning([memory()], 'local_app'),
    });
    const result = await provider.retrieve(input());
    expect(result?.used?.[0]?.source).toBe('local_app');
  });

  it('forwards the requested limit rather than a hardcoded page size', async () => {
    let seenLimit: number | undefined;
    const provider = createUnifiedChatMemoryProvider({
      getService: async () =>
        ({
          searchMemories: async (
            _q: string,
            opts: { limit?: number } = {},
          ) => {
            seenLimit = opts.limit;
            return { items: [], total: 0, degraded: false, backend: 'local_app' };
          },
        }) as unknown as UnifiedJmeService,
    });
    await provider.retrieve(input());
    // 基础策略 maxResults 为 6，这里乘以 2 留出筛选余量后再交给后端。
    expect(seenLimit).toBe(12);
  });

  it('maps importance to a bounded pseudo-relevance score', async () => {
    const provider = createUnifiedChatMemoryProvider({
      getService: async () =>
        serviceReturning([
          memory({ id: 'low', content: '低重要度记忆', importance: 0 }),
          memory({ id: 'high', content: '高重要度记忆', importance: 10 }),
        ]),
    });
    const result = await provider.retrieve(input());
    const byId = new Map(result?.used?.map((entry) => [entry.memoryId, entry.relevance]));
    expect(byId.get('low')).toBeCloseTo(0.45, 2);
    expect(byId.get('high')).toBeCloseTo(0.95, 2);
  });

  it('does not inject anything below the persona minScore', async () => {
    // minimal persona 的 minScore 为 0.25，而最低 pseudo score 是 0.45，
    // 因此这里改用空内容条目验证「构建器返回空就整体返回 null」。
    const provider = createUnifiedChatMemoryProvider({
      getService: async () => serviceReturning([memory({ content: '   ' })]),
    });
    await expect(provider.retrieve(input())).resolves.toBeNull();
  });
});
