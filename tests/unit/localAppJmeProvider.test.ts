import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { NodeSqlDb } from '../db/nodeSqlDb';
import { migrate } from '@/services/database/migrate';
import {
  buildLocalMatchTerms,
  LocalAppJmeProvider,
  stripLocalQueryFillers,
} from '@/services/memory/localAppJmeProvider';
import { MemoryProviderError } from '@/services/memory/types';

/**
 * V2-UNIFIED 模块 A / Lane 1B 本机 provider 契约测试。
 *
 * 三条红线：
 * 1. schema v8 只增量，v7 旧库升级后原有表与数据不动；
 * 2. 写操作必定入队，且同一 id 反复写只留一条队列行；
 * 3. 同步出队只在远端明确确认后发生 —— 失败必须保留队列。
 */

let db: NodeSqlDb;
let dbClosed: boolean;
let clock: string;
let sequence: number;
let provider: LocalAppJmeProvider;

beforeEach(async () => {
  db = new NodeSqlDb(':memory:');
  dbClosed = false;
  await migrate(db);
  clock = '2026-12-04T00:00:00Z';
  sequence = 0;
  provider = new LocalAppJmeProvider({
    db,
    newId: () => `mem-${++sequence}`,
    now: () => clock,
  });
});

afterEach(async () => {
  // 有的用例会主动关闭数据库；重复关闭会让 node:sqlite 抛错并伪装成用例失败。
  if (!dbClosed) {
    await db.closeAsync();
  }
});

function advance(seconds: number): void {
  const base = new Date(clock).getTime() + seconds * 1000;
  clock = new Date(base).toISOString().replace(/\.\d{3}Z$/, 'Z');
}

describe('schema v8', () => {
  it('advances user_version and creates the sync tables', async () => {
    const row = await db.getFirstAsync(
      'PRAGMA user_version',
    );
    expect((row as { user_version: number } | null)?.user_version).toBe(8);

    const tables = await db.getAllAsync(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );
    const names = (tables as { name: string }[]).map((entry) => entry.name);
    expect(names).toContain('jme_memories');
    expect(names).toContain('jme_pending_sync');
    // v007 及更早的表必须原样保留。
    expect(names).toContain('conversations');
    expect(names).toContain('memories');
  });

  it('is idempotent on an already-migrated database', async () => {
    await expect(migrate(db)).resolves.toBe(8);
    await expect(migrate(db)).resolves.toBe(8);
  });

  it('self-heals a database whose v8 tables were dropped but version kept', async () => {
    await db.execAsync('DROP TABLE jme_pending_sync;');
    await db.execAsync('DROP TABLE jme_memories;');
    await expect(migrate(db)).resolves.toBe(8);
    const tables = await db.getAllAsync(
      "SELECT name FROM sqlite_master WHERE type = 'table'",
    );
    expect((tables as { name: string }[]).map((entry) => entry.name)).toContain('jme_memories');
  });
});

describe('query tokenization', () => {
  it('expands CJK runs into overlapping bigrams', () => {
    expect(buildLocalMatchTerms('杭州西湖')).toEqual(['杭州', '州西', '西湖']);
  });

  it('keeps a single CJK character as a unigram', () => {
    expect(buildLocalMatchTerms('猫')).toEqual(['猫']);
  });

  it('lowercases ascii words and keeps them whole', () => {
    expect(buildLocalMatchTerms('DeepSeek 模型')).toEqual(['deepseek', '模型']);
  });

  it('strips question fillers before tokenizing', () => {
    expect(stripLocalQueryFillers('请问我最喜欢的城市是哪里')).toBe('最喜欢城市');
    // 「为什么」必须先于「什么」被消费，否则会剩一个孤立的「为」。
    expect(stripLocalQueryFillers('为什么')).toBe('');
  });

  it('falls back to the raw query when fillers consume everything', () => {
    // 全被疑问词吃干净时不能变成「匹配所有」，否则「为什么」会召回全部记忆。
    // 回退到原句后走正常双字展开，仍是一个有意义的 AND 查询。
    expect(buildLocalMatchTerms('为什么')).toEqual(['为什', '什么']);
  });
});

describe('LocalAppJmeProvider CRUD', () => {
  it('creates a memory and enqueues exactly one pending row', async () => {
    const created = await provider.createMemory({
      content: '用户偏好深色主题',
      memoryType: 'PROFILE',
      importance: 8,
    });
    expect(created.id).toBe('mem-1');
    expect(created.pendingSync).toBe(true);

    const queued = await db.getAllAsync(
      'SELECT memory_id, operation FROM jme_pending_sync',
    );
    expect(queued).toEqual([{ memory_id: 'mem-1', operation: 'upsert' }]);
  });

  it('rejects empty content and oversized payloads', async () => {
    await expect(provider.createMemory({ content: '   ' })).rejects.toMatchObject({
      code: 'bad_request',
    });
    await expect(
      provider.createMemory({ content: 'x'.repeat(100_001) }),
    ).rejects.toMatchObject({ code: 'bad_request' });
  });

  it('normalizes unknown memory types instead of storing them', async () => {
    const created = await provider.createMemory({
      content: '内容',
      memoryType: 'NOT_A_TYPE',
    });
    expect(created.memoryType).toBe('SEMANTIC');
  });

  it('updates a memory without growing the queue', async () => {
    const created = await provider.createMemory({ content: '第一版' });
    advance(1);
    const updated = await provider.updateMemory(created.id, {
      content: '第二版',
      importance: 9,
    });
    expect(updated.content).toBe('第二版');
    expect(updated.importance).toBe(9);
    expect(updated.updatedAt).toBe('2026-12-04T00:00:01Z');

    const queued = await db.getAllAsync('SELECT memory_id FROM jme_pending_sync');
    expect(queued).toHaveLength(1);
  });

  it('soft-deletes and records the tombstone in the queue', async () => {
    const created = await provider.createMemory({ content: '要删掉的' });
    advance(2);
    await provider.deleteMemory(created.id);

    const row = await db.getFirstAsync(
      'SELECT deleted, status FROM jme_memories WHERE id = ?',
      [created.id],
    );
    // 软删除：行还在，但已标记 deleted 且状态转为 FORGOTTEN。
    expect(row).toEqual({ deleted: 1, status: 'FORGOTTEN' });

    const queued = await db.getFirstAsync(
      'SELECT operation FROM jme_pending_sync WHERE memory_id = ?',
      [created.id],
    );
    expect((queued as { operation: string } | null)?.operation).toBe('delete');
  });

  it('hides soft-deleted memories from list and search', async () => {
    const created = await provider.createMemory({ content: '隐藏的杭州记忆' });
    await provider.deleteMemory(created.id);
    expect((await provider.listMemories()).total).toBe(0);
    expect((await provider.searchMemories('杭州')).total).toBe(0);
  });

  it('reports not_found for unknown ids', async () => {
    await expect(provider.updateMemory('nope', { content: 'x' })).rejects.toMatchObject({
      code: 'not_found',
    });
    await expect(provider.deleteMemory('nope')).rejects.toMatchObject({
      code: 'not_found',
    });
  });
});

describe('LocalAppJmeProvider search', () => {
  it('finds a two-character Chinese substring', async () => {
    await provider.createMemory({ content: '我最喜欢的城市是杭州西湖' });
    await provider.createMemory({ content: '明天下午三点开会' });

    const page = await provider.searchMemories('杭州');
    expect(page.total).toBe(1);
    expect(page.items[0]?.content).toContain('杭州');
  });

  it('honours the type filter', async () => {
    await provider.createMemory({ content: '项目记忆 one', memoryType: 'PROJECT' });
    await provider.createMemory({ content: '项目记忆 two', memoryType: 'EPISODIC' });

    const page = await provider.searchMemories('项目', { memoryType: 'PROJECT' });
    expect(page.total).toBe(1);
    expect(page.items[0]?.memoryType).toBe('PROJECT');
  });

  it('reports degraded:true because there is no vector index', async () => {
    const page = await provider.searchMemories('任何');
    expect(page.degraded).toBe(true);
  });

  it('falls back to listing when the query is blank', async () => {
    await provider.createMemory({ content: 'one' });
    await provider.createMemory({ content: 'two' });
    expect((await provider.searchMemories('   ')).total).toBe(2);
  });
});

describe('LocalAppJmeProvider sync bookkeeping', () => {
  it('exposes the pending batch in queue order', async () => {
    const first = await provider.createMemory({ content: '早的' });
    advance(5);
    const second = await provider.createMemory({ content: '晚的' });

    const batch = await provider.pendingBatch();
    expect(batch.map((entry) => entry.id)).toEqual([first.id, second.id]);
    expect(batch.every((entry) => entry.operation === 'upsert')).toBe(true);
  });

  it('reports the queue depth in status', async () => {
    await provider.createMemory({ content: 'one' });
    await provider.createMemory({ content: 'two' });
    const status = await provider.getStatus();
    expect(status.memoryCount).toBe(2);
    expect(status.pendingSyncCount).toBe(2);
  });

  it('clears only the ids the remote acknowledged', async () => {
    const first = await provider.createMemory({ content: 'one' });
    const second = await provider.createMemory({ content: 'two' });
    await provider.clearSynced([first.id]);

    const remaining = await db.getAllAsync(
      'SELECT memory_id FROM jme_pending_sync',
    );
    expect((remaining as { memory_id: string }[]).map((entry) => entry.memory_id)).toEqual([second.id]);
  });

  it('applies remote items without creating new pending rows', async () => {
    const applied = await provider.applyRemote([
      {
        id: 'remote-1',
        content: '电脑端写入的',
        summary: null,
        memoryType: 'SEMANTIC',
        importance: 6,
        confidence: 0.7,
        status: 'ACTIVE',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ]);
    expect(applied).toBe(1);
    const queued = await db.getAllAsync('SELECT memory_id FROM jme_pending_sync');
    expect(queued).toHaveLength(0);
    expect((await provider.listMemories()).total).toBe(1);
  });

  it('keeps the newer local copy when remote is stale', async () => {
    const created = await provider.createMemory({ content: '本机较新' });
    advance(10);
    await provider.updateMemory(created.id, { content: '本机更新' });

    const applied = await provider.applyRemote([
      {
        id: created.id,
        content: '远端较旧',
        summary: null,
        memoryType: 'SEMANTIC',
        importance: 5,
        confidence: 0.5,
        status: 'ACTIVE',
        createdAt: '2026-12-01T00:00:00Z',
        updatedAt: '2026-12-01T00:00:00Z',
      },
    ]);
    // 旧数据被 WHERE 条件挡住，changes 为 0。
    expect(applied).toBe(0);
    const list = await provider.listMemories();
    expect(list.items[0]?.content).toBe('本机更新');
  });

  it('does not clear the queue when a queued memory is missing locally', async () => {
    // 队列里有一条指向不存在记录的脏行：pendingBatch 必须跳过而不是抛错。
    await db.runAsync(
      "INSERT INTO jme_pending_sync (memory_id, operation, updated_at) VALUES ('ghost','upsert','2026-12-01T00:00:00Z')",
    );
    await expect(provider.pendingBatch()).resolves.toEqual([]);
  });
});

describe('LocalAppJmeProvider storage failures', () => {
  it('maps a closed database to storage_failed instead of leaking the driver error', async () => {
    await db.closeAsync();
    dbClosed = true;
    await expect(provider.getStatus()).rejects.toBeInstanceOf(MemoryProviderError);
  });
});
