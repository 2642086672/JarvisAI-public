import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { NodeSqlDb } from '../db/nodeSqlDb';
import { migrate } from '@/services/database/migrate';
import { LocalAppJmeProvider } from '@/services/memory/localAppJmeProvider';
import { UnifiedJmeService } from '@/services/memory/unifiedJmeService';
import { MemoryProviderError } from '@/services/memory/types';
import { setMemoryRuntimeForTests } from '@/services/memory/memoryRuntime';
import { useUnifiedMemoryStore } from '@/stores/unifiedMemoryStore';

/**
 * V2-UNIFIED 模块 A / Lane 1B：记忆页 store。
 *
 * 重点：
 * 1. 未配对（remote = null）时页面必须有用 —— 本机后端直接可用；
 * 2. 同步返回真实计数，而不是布尔「成功」；
 * 3. 错误只暴露固定中文文案，绝不带地址/令牌/服务端原文。
 */

let db: NodeSqlDb;
let service: UnifiedJmeService;

beforeEach(async () => {
  db = new NodeSqlDb(':memory:');
  await migrate(db);
  let sequence = 0;
  const local = new LocalAppJmeProvider({
    db,
    newId: () => `mem-${++sequence}`,
    now: () => '2026-12-04T00:00:00Z',
  });
  service = new UnifiedJmeService({ local, remote: null });
  setMemoryRuntimeForTests(service);
  useUnifiedMemoryStore.getState().reset();
});

afterEach(async () => {
  setMemoryRuntimeForTests(null);
  useUnifiedMemoryStore.getState().reset();
  await db.closeAsync();
});

describe('useUnifiedMemoryStore without a paired desktop', () => {
  it('reports the local backend and an empty list', async () => {
    await useUnifiedMemoryStore.getState().refresh();
    const state = useUnifiedMemoryStore.getState();
    expect(state.backend).toBe('local_app');
    // 未配对不是错误状态：本机后端本身就是完整可用的。
    expect(state.degraded).toBe(false);
    expect(state.connected).toBe(true);
    expect(state.items).toHaveLength(0);
    expect(state.error).toBeNull();
  });

  it('creates a memory and refreshes the list', async () => {
    const ok = await useUnifiedMemoryStore.getState().createMemory('用户偏好深色主题');
    expect(ok).toBe(true);
    const state = useUnifiedMemoryStore.getState();
    expect(state.items).toHaveLength(1);
    expect(state.items[0]?.content).toBe('用户偏好深色主题');
    // 离线写入必然入队，页面要能显示这个数字。
    expect(state.pendingSyncCount).toBe(1);
  });

  it('rejects an empty memory without touching the backend', async () => {
    const ok = await useUnifiedMemoryStore.getState().createMemory('   ');
    expect(ok).toBe(false);
    expect(useUnifiedMemoryStore.getState().error).toBe('记忆内容不能为空。');
  });

  it('searches through the active backend', async () => {
    await useUnifiedMemoryStore.getState().createMemory('我最喜欢的城市是杭州西湖');
    await useUnifiedMemoryStore.getState().createMemory('明天下午三点开会');
    await useUnifiedMemoryStore.getState().refresh('杭州');
    const state = useUnifiedMemoryStore.getState();
    expect(state.items).toHaveLength(1);
    expect(state.items[0]?.content).toContain('杭州');
  });

  it('updates and deletes', async () => {
    await useUnifiedMemoryStore.getState().createMemory('第一版');
    const id = useUnifiedMemoryStore.getState().items[0]?.id as string;

    const updated = await useUnifiedMemoryStore.getState().updateMemory(id, {
      content: '第二版',
    });
    expect(updated).toBe(true);
    expect(useUnifiedMemoryStore.getState().items[0]?.content).toBe('第二版');

    const deleted = await useUnifiedMemoryStore.getState().deleteMemory(id);
    expect(deleted).toBe(true);
    expect(useUnifiedMemoryStore.getState().items).toHaveLength(0);
  });

  it('reports queue depth on sync instead of a bare success flag', async () => {
    await useUnifiedMemoryStore.getState().createMemory('待同步一');
    await useUnifiedMemoryStore.getState().createMemory('待同步二');

    const result = await useUnifiedMemoryStore.getState().syncNow();
    expect(result).not.toBeNull();
    // 没有电脑端：一条都发不出去，必须如实上报 2 条被跳过。
    expect(result?.skipped).toBe(2);
    expect(result?.inserted).toBe(0);
    expect(useUnifiedMemoryStore.getState().pendingSyncCount).toBe(2);
    // 没成功就不该写 lastSyncedAt。
    expect(useUnifiedMemoryStore.getState().lastSyncedAt).toBeNull();
  });

  it('surfaces a backend failure as fixed Chinese text', async () => {
    setMemoryRuntimeForTests({
      getStatus: async () => {
        throw new MemoryProviderError('storage_failed');
      },
      getStatusFresh: async () => {
        throw new MemoryProviderError('storage_failed');
      },
      searchMemories: async () => {
        throw new MemoryProviderError('storage_failed');
      },
      listMemories: async () => {
        throw new MemoryProviderError('storage_failed');
      },
    } as unknown as UnifiedJmeService);

    await useUnifiedMemoryStore.getState().refresh();
    const state = useUnifiedMemoryStore.getState();
    expect(state.loading).toBe(false);
    expect(state.error).toBe('本机记忆库读写失败。');
    // 错误文案里不能出现路径、地址或令牌。
    expect(state.error).not.toContain('/');
    expect(state.error).not.toContain('tok');
  });
});

describe('useUnifiedMemoryStore with a paired desktop', () => {
  it('switches to the desktop backend when it is reachable', async () => {
    const remote = {
      getStatus: async () => ({
        mode: 'remote_desktop' as const,
        connected: true,
        memoryCount: 12,
        pendingSyncCount: 0,
      }),
      listMemories: async () => ({
        items: [
          {
            id: 'r1',
            content: '电脑端记忆',
            summary: null,
            memoryType: 'SEMANTIC',
            importance: 5,
            confidence: 0.5,
            status: 'ACTIVE',
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-01T00:00:00Z',
          },
        ],
        total: 1,
        degraded: false,
      }),
    };
    const paired = new UnifiedJmeService({
      local: new LocalAppJmeProvider({ db }),
      remote: remote as never,
    });
    setMemoryRuntimeForTests(paired);

    await useUnifiedMemoryStore.getState().refresh();
    const state = useUnifiedMemoryStore.getState();
    expect(state.backend).toBe('remote_desktop');
    expect(state.memoryCount).toBe(12);
    expect(state.items[0]?.content).toBe('电脑端记忆');
  });

  it('shows the degraded flag when the desktop is offline', async () => {
    await useUnifiedMemoryStore.getState().createMemory('本机离线记忆');

    const remote = {
      getStatus: async () => ({
        mode: 'remote_desktop' as const,
        connected: false,
        memoryCount: 0,
        pendingSyncCount: 0,
      }),
    };
    const paired = new UnifiedJmeService({
      local: new LocalAppJmeProvider({ db }),
      remote: remote as never,
    });
    setMemoryRuntimeForTests(paired);

    await useUnifiedMemoryStore.getState().refresh();
    const state = useUnifiedMemoryStore.getState();
    expect(state.backend).toBe('local_app');
    expect(state.degraded).toBe(true);
    // 降级不影响可用性：本机那条记忆照样列出来。
    expect(state.items[0]?.content).toBe('本机离线记忆');
  });
});
