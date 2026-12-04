import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { NodeSqlDb } from '../db/nodeSqlDb';
import { migrate } from '@/services/database/migrate';
import { LocalAppJmeProvider } from '@/services/memory/localAppJmeProvider';
import { UnifiedJmeService } from '@/services/memory/unifiedJmeService';
import { MemoryProviderError, type UnifiedMemory } from '@/services/memory/types';

/**
 * V2-UNIFIED 模块 A / Lane 1B 统一路由测试。
 *
 * 这层的价值全在「什么时候降级、什么时候不降级」上：
 * - 网络类失败 → 落到本机，用户不被打断；
 * - 鉴权/参数类失败 → 必须冒泡，否则会写第二份冲突数据；
 * - 推送没被确认 → 队列一条都不清。
 */

let db: NodeSqlDb;
let clock: string;
let local: LocalAppJmeProvider;

beforeEach(async () => {
  db = new NodeSqlDb(':memory:');
  await migrate(db);
  clock = '2026-12-04T00:00:00Z';
  let sequence = 0;
  local = new LocalAppJmeProvider({
    db,
    newId: () => `mem-${++sequence}`,
    now: () => clock,
  });
});

afterEach(async () => {
  await db.closeAsync();
});

interface RemoteStub {
  getStatus: () => Promise<{
    mode: 'remote_desktop';
    connected: boolean;
    memoryCount: number;
    pendingSyncCount: number;
  }>;
  searchMemories: () => Promise<never>;
  listMemories: () => Promise<unknown>;
  createMemory: () => Promise<unknown>;
  updateMemory: () => Promise<unknown>;
  deleteMemory: () => Promise<void>;
  syncPendingChanges: () => Promise<unknown>;
  pushBatch: (records?: readonly Record<string, unknown>[]) => Promise<unknown>;
}

/**
 * 远端替身。故意用结构化类型而不是真的 class：
 * UnifiedJmeService 只依赖那份公开方法表，注入一张简单的对象就能覆盖全部分支。
 */
function remoteStub(overrides: Partial<RemoteStub> = {}): RemoteStub {
  return {
    getStatus: async () => ({
      mode: 'remote_desktop',
      connected: true,
      memoryCount: 5,
      pendingSyncCount: 0,
    }),
    searchMemories: async () => {
      throw new Error('unused in this test');
    },
    listMemories: async () => ({
      items: [],
      total: 0,
      degraded: false,
    }),
    createMemory: async () => {
      throw new Error('unused in this test');
    },
    updateMemory: async () => {
      throw new Error('unused in this test');
    },
    deleteMemory: async () => undefined,
    syncPendingChanges: async () => ({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      errors: [],
    }),
    pushBatch: async () => ({
      inserted: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      errors: [],
    }),
    ...overrides,
  };
}

function service(remote: RemoteStub | null): UnifiedJmeService {
  return new UnifiedJmeService({
    local,
    remote: remote as never,
    now: () => Date.parse(clock),
  });
}

describe('backend selection', () => {
  it('uses the local backend when no desktop is paired', async () => {
    const state = await service(null).resolveBackend();
    expect(state.active).toBe('local_app');
    expect(state.degradedReason).toBeNull();
  });

  it('prefers the desktop when it reports connected', async () => {
    const state = await service(remoteStub()).resolveBackend();
    expect(state.active).toBe('remote_desktop');
    expect(state.status.memoryCount).toBe(5);
  });

  it('falls back to local and names the reason when the desktop is offline', async () => {
    const offline = remoteStub({
      getStatus: async () => ({
        mode: 'remote_desktop',
        connected: false,
        memoryCount: 0,
        pendingSyncCount: 0,
      }),
    });
    const state = await service(offline).resolveBackend();
    expect(state.active).toBe('local_app');
    expect(state.degradedReason).toBe('remote_unreachable');
    // 降级状态下，待同步数量取自本机队列而不是远端的 0。
    expect(state.status.pendingSyncCount).toBe(0);
  });

  it('caches the decision to keep chat latency flat', async () => {
    let probes = 0;
    const remote = remoteStub({
      getStatus: async () => {
        probes += 1;
        return {
          mode: 'remote_desktop',
          connected: true,
          memoryCount: 1,
          pendingSyncCount: 0,
        };
      },
    });
    const unified = service(remote);
    await unified.getStatus();
    await unified.getStatus();
    await unified.getStatus();
    expect(probes).toBe(1);
  });

  it('re-probes after the cache window expires', async () => {
    let probes = 0;
    const remote = remoteStub({
      getStatus: async () => {
        probes += 1;
        return {
          mode: 'remote_desktop',
          connected: true,
          memoryCount: 1,
          pendingSyncCount: 0,
        };
      },
    });
    const unified = service(remote);
    await unified.getStatus();
    clock = '2026-12-04T00:00:06Z';
    await unified.getStatus();
    expect(probes).toBe(2);
  });

  it('treats a rejecting getStatus as offline rather than propagating', async () => {
    const broken = remoteStub({
      getStatus: async () => {
        throw new Error('boom');
      },
    });
    const state = await service(broken).resolveBackend();
    expect(state.active).toBe('local_app');
  });
});

describe('read routing and degradation', () => {
  it('reads from the desktop and labels the backend', async () => {
    const remote = remoteStub({
      searchMemories: async () =>
        ({
          items: [
            {
              id: 'r1',
              content: '桌面记忆',
              summary: null,
              memoryType: 'SEMANTIC',
              importance: 5,
              confidence: 0.5,
              status: 'ACTIVE',
              createdAt: '2026-12-01T00:00:00Z',
              updatedAt: '2026-12-01T00:00:00Z',
            } satisfies UnifiedMemory,
          ],
          total: 1,
          degraded: false,
        }) as never,
    });
    const page = await service(remote).searchMemories('桌面');
    expect(page.backend).toBe('remote_desktop');
    expect(page.items).toHaveLength(1);
  });

  it('degrades a network failure to the local store', async () => {
    await local.createMemory({ content: '本机记忆 杭州' });
    const remote = remoteStub({
      searchMemories: async () => {
        throw new MemoryProviderError('unreachable');
      },
    });
    const page = await service(remote).searchMemories('杭州');
    expect(page.backend).toBe('local_app');
    expect(page.items[0]?.content).toContain('杭州');
  });

  it('does not degrade an unauthorized failure', async () => {
    const remote = remoteStub({
      searchMemories: async () => {
        throw new MemoryProviderError('unauthorized');
      },
    });
    // 令牌错时静默写本机会留下两份冲突数据，所以必须冒泡。
    await expect(service(remote).searchMemories('x')).rejects.toMatchObject({
      code: 'unauthorized',
    });
  });
});

describe('write routing', () => {
  it('writes to the desktop when it is reachable', async () => {
    const remote = remoteStub({
      createMemory: async () =>
        ({
          id: 'r1',
          content: '写入桌面',
          summary: null,
          memoryType: 'SEMANTIC',
          importance: 5,
          confidence: 0.5,
          status: 'ACTIVE',
          createdAt: '2026-12-01T00:00:00Z',
          updatedAt: '2026-12-01T00:00:00Z',
        }) as never,
    });
    const created = await service(remote).createMemory({ content: '写入桌面' });
    expect(created.id).toBe('r1');
    // 桌面写入不产生本机待同步行。
    expect((await local.getStatus()).pendingSyncCount).toBe(0);
  });

  it('writes locally and queues when the desktop write fails on the network', async () => {
    const remote = remoteStub({
      createMemory: async () => {
        throw new MemoryProviderError('timeout');
      },
    });
    const created = await service(remote).createMemory({ content: '离线写入' });
    expect(created.pendingSync).toBe(true);
    expect((await local.getStatus()).pendingSyncCount).toBe(1);
  });

  it('propagates a bad_request instead of duplicating it locally', async () => {
    const remote = remoteStub({
      createMemory: async () => {
        throw new MemoryProviderError('bad_request');
      },
    });
    await expect(service(remote).createMemory({ content: 'x' })).rejects.toMatchObject({
      code: 'bad_request',
    });
    expect((await local.getStatus()).pendingSyncCount).toBe(0);
  });
});

describe('sync orchestration', () => {
  it('pushes the queue, clears it on confirmation, then pulls', async () => {
    await local.createMemory({ content: '待同步一' });

    let pushedRecords: readonly Record<string, unknown>[] = [];
    const remote = remoteStub({
      pushBatch: async (records?: readonly Record<string, unknown>[]) => {
        pushedRecords = records as never;
        return { inserted: 1, updated: 0, unchanged: 0, skipped: 0, errors: [] };
      },
    });

    const result = await service(remote).syncPendingChanges();
    expect(result.inserted).toBe(1);
    expect(pushedRecords).toHaveLength(1);
    expect(pushedRecords[0]).toMatchObject({ content: '待同步一' });
    // 远端确认后才出队。
    expect((await local.getStatus()).pendingSyncCount).toBe(0);
  });

  it('keeps the queue when the push fails', async () => {
    await local.createMemory({ content: '推不上去' });
    const remote = remoteStub({
      pushBatch: async () => {
        throw new MemoryProviderError('unreachable');
      },
    });

    const result = await service(remote).syncPendingChanges();
    expect(result.skipped).toBe(1);
    expect(result.errors).toEqual(['push_failed']);
    expect((await local.getStatus()).pendingSyncCount).toBe(1);
  });

  it('keeps the queue when the remote reports per-record errors', async () => {
    await local.createMemory({ content: '部分失败' });
    const remote = remoteStub({
      pushBatch: async () => ({
        inserted: 0,
        updated: 0,
        unchanged: 0,
        skipped: 1,
        errors: ['mem-1: bad_request'],
      }),
    });

    await service(remote).syncPendingChanges();
    // 有错误就整批保留，等下次重试；不丢未确认的变更。
    expect((await local.getStatus()).pendingSyncCount).toBe(1);
  });

  it('reports queue depth without pretending success when offline', async () => {
    await local.createMemory({ content: '离线一条' });
    await local.createMemory({ content: '离线两条' });
    const offline = remoteStub({
      getStatus: async () => ({
        mode: 'remote_desktop',
        connected: false,
        memoryCount: 0,
        pendingSyncCount: 0,
      }),
    });

    const result = await service(offline).syncPendingChanges();
    expect(result.inserted).toBe(0);
    expect(result.skipped).toBe(2);
    expect((await local.getStatus()).pendingSyncCount).toBe(2);
  });

  it('de-duplicates concurrent sync calls', async () => {
    await local.createMemory({ content: '并发' });
    let pushes = 0;
    const remote = remoteStub({
      pushBatch: async () => {
        pushes += 1;
        return { inserted: 1, updated: 0, unchanged: 0, skipped: 0, errors: [] };
      },
    });
    const unified = service(remote);
    const [a, b] = await Promise.all([
      unified.syncPendingChanges(),
      unified.syncPendingChanges(),
    ]);
    expect(pushes).toBe(1);
    expect(a.inserted).toBe(b.inserted);
  });

  it('sends deletes as tombstones', async () => {
    const created = await local.createMemory({ content: '待删除' });
    await local.clearSynced([created.id]);
    await local.deleteMemory(created.id);

    let pushed: readonly Record<string, unknown>[] = [];
    const remote = remoteStub({
      pushBatch: async (records?: readonly Record<string, unknown>[]) => {
        pushed = records as never;
        return { inserted: 0, updated: 1, unchanged: 0, skipped: 0, errors: [] };
      },
    });
    await service(remote).syncPendingChanges();
    expect(pushed[0]).toMatchObject({ id: created.id, deleted: true });
  });

  it('performs initial full pull from since_seq=0 and advances jme_last_pulled_seq', async () => {
    const requestedSinceSeqs: Array<number | undefined> = [];
    const remote = remoteStub({
      listMemories: async (opts?: { sinceSeq?: number | null }) => {
        requestedSinceSeqs.push(opts?.sinceSeq ?? undefined);
        return {
          items: [
            {
              id: 'r1',
              content: '桌面记忆一',
              summary: null,
              memoryType: 'SEMANTIC',
              importance: 5,
              confidence: 0.8,
              status: 'ACTIVE',
              createdAt: '2026-12-01T00:00:00Z',
              updatedAt: '2026-12-01T00:00:00Z',
              syncSeq: 1,
            },
            {
              id: 'r2',
              content: '桌面记忆二',
              summary: null,
              memoryType: 'PROFILE',
              importance: 7,
              confidence: 0.9,
              status: 'ACTIVE',
              createdAt: '2026-12-01T00:01:00Z',
              updatedAt: '2026-12-01T00:01:00Z',
              syncSeq: 2,
            },
          ],
          total: 2,
          degraded: false,
        };
      },
    });

    expect(await local.getLastPulledSeq()).toBe(0);
    await service(remote).syncWithDesktop();

    expect(requestedSinceSeqs).toEqual([0]);
    expect(await local.getLastPulledSeq()).toBe(2);
    const localPage = await local.listMemories();
    expect(localPage.total).toBe(2);
    expect((await local.getStatus()).pendingSyncCount).toBe(0);
  });

  it('pulls only incremental changes using jme_last_pulled_seq on subsequent syncs', async () => {
    await local.setLastPulledSeq(2);
    const requestedSinceSeqs: Array<number | undefined> = [];
    const remote = remoteStub({
      listMemories: async (opts?: { sinceSeq?: number | null }) => {
        requestedSinceSeqs.push(opts?.sinceSeq ?? undefined);
        return {
          items: [
            {
              id: 'r5',
              content: '增量记忆五',
              summary: null,
              memoryType: 'SEMANTIC',
              importance: 6,
              confidence: 0.85,
              status: 'ACTIVE',
              createdAt: '2026-12-02T00:00:00Z',
              updatedAt: '2026-12-02T00:00:00Z',
              syncSeq: 5,
            },
          ],
          total: 1,
          degraded: false,
        };
      },
    });

    await service(remote).syncWithDesktop();
    expect(requestedSinceSeqs).toEqual([2]);
    expect(await local.getLastPulledSeq()).toBe(5);
    expect((await local.listMemories()).items.map((item) => item.id)).toContain('r5');
  });

  it('pushes offline writes then pulls remote updates without causing a sync loop', async () => {
    await local.createMemory({ content: '手机离线新增' });

    const callOrder: string[] = [];
    let pushCalls = 0;
    const remote = remoteStub({
      pushBatch: async () => {
        callOrder.push('push');
        pushCalls += 1;
        return { inserted: 1, updated: 0, unchanged: 0, skipped: 0, errors: [] };
      },
      listMemories: async () => {
        callOrder.push('pull');
        return {
          items: [
            {
              id: 'desktop-new',
              content: '电脑新增记忆',
              summary: null,
              memoryType: 'SEMANTIC',
              importance: 5,
              confidence: 0.8,
              status: 'ACTIVE',
              createdAt: '2026-12-02T01:00:00Z',
              updatedAt: '2026-12-02T01:00:00Z',
              syncSeq: 3,
            },
          ],
          total: 1,
          degraded: false,
        };
      },
    });

    const unified = service(remote);
    await unified.syncWithDesktop();

    expect(callOrder).toEqual(['push', 'pull']);
    expect((await local.getStatus()).pendingSyncCount).toBe(0);
    expect(await local.getLastPulledSeq()).toBe(3);

    // 再次同步不会再触发 push（无回环）。
    await unified.syncWithDesktop();
    expect(pushCalls).toBe(1);
    expect((await local.getStatus()).pendingSyncCount).toBe(0);
  });

  it('soft-deletes locally when remote syncs a FORGOTTEN memory', async () => {
    await local.applyRemote([
      {
        id: 'r-del',
        content: '将被遗忘的记忆',
        summary: null,
        memoryType: 'SEMANTIC',
        importance: 5,
        confidence: 0.8,
        status: 'ACTIVE',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
        syncSeq: 1,
      },
    ]);
    expect((await local.getStatus()).memoryCount).toBe(1);

    const remote = remoteStub({
      listMemories: async () => ({
        items: [
          {
            id: 'r-del',
            content: '将被遗忘的记忆',
            summary: null,
            memoryType: 'SEMANTIC',
            importance: 5,
            confidence: 0.8,
            status: 'FORGOTTEN',
            createdAt: '2026-12-01T00:00:00Z',
            updatedAt: '2026-12-03T00:00:00Z',
            syncSeq: 4,
          },
        ],
        total: 1,
        degraded: false,
      }),
    });

    await service(remote).syncWithDesktop();
    expect((await local.getStatus()).memoryCount).toBe(0);
    expect((await local.listMemories()).total).toBe(0);
    expect(await local.getLastPulledSeq()).toBe(4);
    expect((await local.getStatus()).pendingSyncCount).toBe(0);
  });
});
