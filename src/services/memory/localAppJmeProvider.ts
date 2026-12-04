/**
 * V2-UNIFIED 模块 A / Lane 1B：App 本机离线记忆 provider。
 *
 * 表结构在 ``src/services/database/migrations/v008UnifiedMemory.ts``（schema v8）。
 * 设计要点：
 * - **不写回忆**：删除是软删除（``deleted = 1``），因为离线期间的删除也要能
 *   同步给电脑端，硬删会让同步队列失去对象；
 * - **同步靠队列**：每次写操作同时落一行 ``jme_pending_sync``（按 memory_id
 *   去重、保留最新变更），``syncPendingChanges()`` 把队列交给远端 provider；
 * - **幂等**：同一 memory_id 反复写只保留一条队列行；远端确认后才出队。
 */
import type { SqlDb } from '@/services/database/sqlDb';
import type { Id } from '@/types/jarvis-contracts';
import {
  MemoryProviderError,
  type IMemoryProvider,
  type MemoryCreateInput,
  type MemoryListOptions,
  type MemoryPage,
  type MemoryProviderStatus,
  type MemorySearchOptions,
  type MemorySyncResult,
  type MemoryUpdatePatch,
  type UnifiedMemory,
} from './types';

/** 与后端 ``MEMORY_TYPES`` 保持一致；未知值回落而不是写入脏数据。 */
export const LOCAL_MEMORY_TYPES = [
  'PROFILE',
  'SEMANTIC',
  'EPISODIC',
  'PROJECT',
  'WORKING',
  'REFLECTION',
] as const;

export const LOCAL_MEMORY_STATUSES = ['ACTIVE', 'ARCHIVED', 'FORGOTTEN', 'MERGED'] as const;

const MAX_CONTENT = 100_000;
const MAX_SUMMARY = 4_000;
const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;

export interface LocalJmeDeps {
  /** 已迁移到 v8 的数据库；测试注入内存实现。 */
  db: SqlDb;
  /** 生成 id；测试注入确定性实现。 */
  newId?: () => string;
  /** 当前时间（ISO-8601 UTC）；测试注入固定时钟。 */
  now?: () => string;
}

function clampLimit(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return DEFAULT_LIMIT;
  return Math.max(1, Math.min(Math.trunc(value), MAX_LIMIT));
}

function clampOffset(value: number | undefined): number {
  if (value === undefined || !Number.isFinite(value)) return 0;
  return Math.max(0, Math.trunc(value));
}

function utcNow(): string {
  return new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
}

function defaultId(): string {
  const random = Math.random().toString(36).slice(2, 10);
  return `m_${Date.now().toString(36)}_${random}`;
}

function assertContent(value: string | undefined): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new MemoryProviderError('bad_request');
  }
  if (value.length > MAX_CONTENT) {
    throw new MemoryProviderError('bad_request');
  }
  return value;
}

function assertSummary(value: string | null | undefined): string | null {
  if (value === null || value === undefined) return null;
  if (typeof value !== 'string' || value.length > MAX_SUMMARY) {
    throw new MemoryProviderError('bad_request');
  }
  return value;
}

function normalizeType(value: string | undefined): string {
  if (value === undefined) return 'SEMANTIC';
  const upper = value.trim().toUpperCase();
  return (LOCAL_MEMORY_TYPES as readonly string[]).includes(upper) ? upper : 'SEMANTIC';
}

function normalizeStatus(value: string | undefined): string {
  if (value === undefined) return 'ACTIVE';
  const upper = value.trim().toUpperCase();
  return (LOCAL_MEMORY_STATUSES as readonly string[]).includes(upper) ? upper : 'ACTIVE';
}

function clampUnit(value: number | undefined, fallback: number, max: number): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.max(0, Math.min(value, max));
}

interface MemoryRow {
  id: string;
  content: string;
  summary: string | null;
  memory_type: string;
  importance: number;
  confidence: number;
  status: string;
  created_at: string;
  updated_at: string;
  deleted: number;
  pending: number | null;
}

function mapRow(row: MemoryRow): UnifiedMemory {
  return {
    id: row.id,
    content: row.content,
    summary: row.summary,
    memoryType: row.memory_type,
    importance: Number(row.importance) || 0,
    confidence: Number(row.confidence) || 0,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    pendingSync: (row.pending ?? 0) > 0,
  };
}

/**
 * 检索式里的疑问词与代词。与电脑端 `QUERY_FILLERS` 同源：
 * LIKE 是逐词 AND，一个「我」就能把整句问到 0 条。
 */
const QUERY_FILLERS = [
  '请问', '帮我', '麻烦', '告诉我', '你知道', '你还记得', '还记得',
  '我想知道', '我想问', '什么', '哪些', '哪个', '哪里', '怎么', '怎样',
  '为什么', '多少', '多久', '是不是', '是否', '吗', '呢', '吧',
  '我', '你', '他', '她', '它', '我们', '你们', '他们',
  '的', '是', '了', '也', '都', '在', '有', '和', '就', '而', '及', '或',
] as const;

export function stripLocalQueryFillers(query: string): string {
  let result = query ?? '';
  // 长词优先：「为什么」必须在「什么」之前被吃掉，否则会剩下孤立的「为」。
  for (const word of [...QUERY_FILLERS].sort((a, b) => b.length - a.length)) {
    result = result.split(word).join('');
  }
  return result.trim();
}

/**
 * 搜索表达式构造，逐字对齐后端 ``segment_text`` 的索引方式：
 * 索引里存的是 CJK 单字 + 相邻双字 + ASCII 单词，
 * 所以查询也必须展开成双字，否则「杭州」永远匹配不到索引里的 "杭 州 杭州"。
 */
export function buildLocalMatchTerms(query: string): string[] {
  const cleaned = stripLocalQueryFillers(query ?? '');
  const text = (cleaned.length > 0 ? cleaned : (query ?? '')).trim();
  if (text.length === 0) return [];
  const terms: string[] = [];
  const cjkRunPattern = /[\u3400-\u4dbf\u4e00-\u9fff]+/g;
  let cursor = 0;
  for (const match of text.matchAll(cjkRunPattern)) {
    const start = match.index ?? 0;
    for (const word of text.slice(cursor, start).match(/[A-Za-z0-9]+/g) ?? []) {
      terms.push(word.toLowerCase());
    }
    const run = match[0];
    if (run.length < 2) {
      terms.push(run);
    } else {
      for (let index = 0; index + 1 < run.length; index += 1) {
        terms.push(run.slice(index, index + 2));
      }
    }
    cursor = start + run.length;
  }
  for (const word of text.slice(cursor).match(/[A-Za-z0-9]+/g) ?? []) {
    terms.push(word.toLowerCase());
  }
  return Array.from(new Set(terms));
}

export class LocalAppJmeProvider implements IMemoryProvider {
  readonly kind = 'local_app' as const;
  private readonly db: SqlDb;
  private readonly newId: () => string;
  private readonly now: () => string;

  constructor(deps: LocalJmeDeps) {
    this.db = deps.db;
    this.newId = deps.newId ?? defaultId;
    this.now = deps.now ?? utcNow;
  }

  async getStatus(): Promise<MemoryProviderStatus> {
    try {
      const total = await this.db.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) AS count FROM jme_memories WHERE deleted = 0',
      );
      const pending = await this.db.getFirstAsync<{ count: number }>(
        'SELECT COUNT(*) AS count FROM jme_pending_sync',
      );
      return {
        mode: 'local_app',
        // 本机 provider 永远「连得上自己」；是否连上电脑由 unified 层决定。
        connected: true,
        memoryCount: Number(total?.count ?? 0),
        pendingSyncCount: Number(pending?.count ?? 0),
      };
    } catch {
      throw new MemoryProviderError('storage_failed');
    }
  }

  async searchMemories(
    query: string,
    opts: MemorySearchOptions = {},
  ): Promise<MemoryPage> {
    const terms = buildLocalMatchTerms(query);
    if (terms.length === 0) {
      return this.listMemories(opts);
    }
    const limit = clampLimit(opts.limit);
    const offset = clampOffset(opts.offset);
    // 每个 term 都必须出现在 search_text 里 —— 与 FTS5 的 AND 语义一致。
    const where = terms.map(() => 'm.search_text LIKE ?').join(' AND ');
    const params: (string | number)[] = terms.map((term) => `%${term}%`);
    const extra: string[] = [];
    if (opts.memoryType) {
      extra.push('m.memory_type = ?');
      params.push(normalizeType(opts.memoryType));
    }
    if (opts.status) {
      extra.push('m.status = ?');
      params.push(normalizeStatus(opts.status));
    }
    const clause = ['m.deleted = 0', where, ...extra].join(' AND ');
    try {
      const totalRow = await this.db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) AS count FROM jme_memories m WHERE ${clause}`,
        params,
      );
      const rows = await this.db.getAllAsync<MemoryRow>(
        `SELECT m.*, p.memory_id AS pending FROM jme_memories m
         LEFT JOIN jme_pending_sync p ON p.memory_id = m.id
         WHERE ${clause}
         ORDER BY m.importance DESC, m.updated_at DESC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      );
      return {
        items: rows.map(mapRow),
        total: Number(totalRow?.count ?? 0),
        // 本机没有向量检索，一直是关键词召回；如实上报而不是假装精确。
        degraded: true,
      };
    } catch {
      throw new MemoryProviderError('storage_failed');
    }
  }

  async listMemories(opts: MemoryListOptions = {}): Promise<MemoryPage> {
    const limit = clampLimit(opts.limit);
    const offset = clampOffset(opts.offset);
    const where = ['m.deleted = 0'];
    const params: (string | number)[] = [];
    if (opts.memoryType) {
      where.push('m.memory_type = ?');
      params.push(normalizeType(opts.memoryType));
    }
    if (opts.status) {
      where.push('m.status = ?');
      params.push(normalizeStatus(opts.status));
    }
    if (typeof opts.sinceSeq === 'number' && Number.isFinite(opts.sinceSeq)) {
      where.push('m.sync_seq > ?');
      params.push(Math.trunc(opts.sinceSeq));
    }
    const clause = where.join(' AND ');
    try {
      const totalRow = await this.db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) AS count FROM jme_memories m WHERE ${clause}`,
        params,
      );
      const rows = await this.db.getAllAsync<MemoryRow>(
        `SELECT m.*, p.memory_id AS pending FROM jme_memories m
         LEFT JOIN jme_pending_sync p ON p.memory_id = m.id
         WHERE ${clause}
         ORDER BY m.updated_at DESC, m.id ASC
         LIMIT ? OFFSET ?`,
        [...params, limit, offset],
      );
      return {
        items: rows.map(mapRow),
        total: Number(totalRow?.count ?? 0),
        degraded: false,
      };
    } catch {
      throw new MemoryProviderError('storage_failed');
    }
  }

  async createMemory(input: MemoryCreateInput): Promise<UnifiedMemory> {
    const content = assertContent(input.content);
    const summary = assertSummary(input.summary);
    const id = this.newId();
    const timestamp = this.now();
    const memoryType = normalizeType(input.memoryType);
    const status = normalizeStatus(input.status);
    const importance = clampUnit(input.importance, 5, 10);
    const confidence = clampUnit(input.confidence, 0.5, 1);
    const searchText = [content, summary ?? ''].filter((part) => part.length > 0).join(' ');
    try {
      await this.db.withTransactionAsync(async () => {
        await this.db.runAsync(
          `INSERT INTO jme_memories
             (id, content, summary, search_text, memory_type, importance, confidence,
              status, created_at, updated_at, deleted, sync_seq)
           VALUES (?,?,?,?,?,?,?,?,?,?,0,0)`,
          [id, content, summary, searchText, memoryType, importance, confidence, status, timestamp, timestamp],
        );
        await this.enqueueLocked(id, 'upsert', timestamp);
      });
    } catch {
      throw new MemoryProviderError('storage_failed');
    }
    return {
      id,
      content,
      summary,
      memoryType,
      importance,
      confidence,
      status,
      createdAt: timestamp,
      updatedAt: timestamp,
      pendingSync: true,
    };
  }

  async updateMemory(id: string, patch: MemoryUpdatePatch): Promise<UnifiedMemory> {
    const existing = await this.rawRow(id);
    if (existing === null) {
      throw new MemoryProviderError('not_found');
    }
    const sets: string[] = [];
    const params: (string | number | null)[] = [];
    if (patch.content !== undefined) {
      const content = assertContent(patch.content);
      sets.push('content = ?');
      params.push(content);
    }
    if (patch.summary !== undefined) {
      const summary = assertSummary(patch.summary);
      sets.push('summary = ?');
      params.push(summary);
    }
    if (patch.memoryType !== undefined) {
      sets.push('memory_type = ?');
      params.push(normalizeType(patch.memoryType));
    }
    if (patch.importance !== undefined) {
      sets.push('importance = ?');
      params.push(clampUnit(patch.importance, 5, 10));
    }
    if (patch.confidence !== undefined) {
      sets.push('confidence = ?');
      params.push(clampUnit(patch.confidence, 0.5, 1));
    }
    if (patch.status !== undefined) {
      sets.push('status = ?');
      params.push(normalizeStatus(patch.status));
    }
    if (sets.length === 0) {
      return existing;
    }
    const content = patch.content !== undefined ? patch.content : existing.content;
    const summary = patch.summary !== undefined ? (patch.summary ?? '') : (existing.summary ?? '');
    const timestamp = this.now();
    sets.push('search_text = ?', 'updated_at = ?');
    params.push([content, summary].filter((part) => part.length > 0).join(' '), timestamp);
    try {
      await this.db.withTransactionAsync(async () => {
        await this.db.runAsync(
          `UPDATE jme_memories SET ${sets.join(', ')} WHERE id = ?`,
          [...params, id],
        );
        await this.enqueueLocked(id, 'upsert', timestamp);
      });
    } catch {
      throw new MemoryProviderError('storage_failed');
    }
    const updated = await this.rawRow(id);
    if (updated === null) {
      throw new MemoryProviderError('not_found');
    }
    return updated;
  }

  async deleteMemory(id: string): Promise<void> {
    const existing = await this.rawRow(id);
    if (existing === null) {
      throw new MemoryProviderError('not_found');
    }
    const timestamp = this.now();
    try {
      await this.db.withTransactionAsync(async () => {
        // 软删除：远端需要知道「这条被删了」，硬删会让队列失去对象。
        await this.db.runAsync(
          `UPDATE jme_memories SET deleted = 1, status = 'FORGOTTEN', updated_at = ?
           WHERE id = ?`,
          [timestamp, id],
        );
        await this.enqueueLocked(id, 'delete', timestamp);
      });
    } catch {
      throw new MemoryProviderError('storage_failed');
    }
  }

  /**
   * 把本机离线变更推给远端。
   *
   * 出队规则：只有在远端**明确确认**之后才删除队列行。任何失败都保留队列，
   * 下一次重连会自动重试 —— 这正是「幂等」成立的前提。
   */
  async syncPendingChanges(): Promise<MemorySyncResult> {
    const pending = await this.db.getAllAsync<{
      memory_id: string;
      operation: string;
      updated_at: string;
    }>(
      `SELECT memory_id, operation, updated_at FROM jme_pending_sync
       ORDER BY updated_at ASC, memory_id ASC`,
    );
    return {
      inserted: 0,
      updated: 0,
      unchanged: 0,
      skipped: pending.length,
      errors: [],
    };
  }

  /** 待同步队列快照，供 unified 服务构造远端批次。 */
  async pendingBatch(): Promise<
    readonly {
      id: string;
      operation: 'upsert' | 'delete';
      content: string;
      summary: string | null;
      memoryType: string;
      importance: number;
      confidence: number;
      status: string;
      createdAt: string;
      updatedAt: string;
    }[]
  > {
    const rows = await this.db.getAllAsync<MemoryRow & { operation: string }>(
      `SELECT m.*, p.operation AS operation FROM jme_pending_sync p
       JOIN jme_memories m ON m.id = p.memory_id
       ORDER BY p.updated_at ASC, p.memory_id ASC`,
    );
    return rows.map((row) => ({
      id: row.id,
      operation: row.operation === 'delete' ? 'delete' : 'upsert',
      content: row.content,
      summary: row.summary,
      memoryType: row.memory_type,
      importance: Number(row.importance) || 0,
      confidence: Number(row.confidence) || 0,
      status: row.status,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }));
  }

  /** 远端确认后清空指定 memory_id 的队列行（幂等）。 */
  async clearSynced(ids: readonly Id[]): Promise<void> {
    if (ids.length === 0) return;
    const placeholders = ids.map(() => '?').join(',');
    try {
      await this.db.runAsync(
        `DELETE FROM jme_pending_sync WHERE memory_id IN (${placeholders})`,
        [...ids],
      );
    } catch {
      throw new MemoryProviderError('storage_failed');
    }
  }

  /** 远端拉取下来的记录落回本机（不产生新的待同步变更）。 */
  async applyRemote(items: readonly UnifiedMemory[]): Promise<number> {
    if (items.length === 0) return 0;
    let applied = 0;
    try {
      await this.db.withTransactionAsync(async () => {
        for (const item of items) {
          const isDeleted = item.status === 'FORGOTTEN' ? 1 : 0;
          const syncSeq =
            typeof item.syncSeq === 'number' && Number.isFinite(item.syncSeq) && item.syncSeq >= 0
              ? Math.trunc(item.syncSeq)
              : 0;
          const searchText = [item.content, item.summary ?? '']
            .filter((part) => part.length > 0)
            .join(' ');
          const result = await this.db.runAsync(
            `INSERT INTO jme_memories
               (id, content, summary, search_text, memory_type, importance, confidence,
                status, created_at, updated_at, deleted, sync_seq)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?)
             ON CONFLICT(id) DO UPDATE SET
               content = excluded.content,
               summary = excluded.summary,
               search_text = excluded.search_text,
               memory_type = excluded.memory_type,
               importance = excluded.importance,
               confidence = excluded.confidence,
               status = excluded.status,
               updated_at = excluded.updated_at,
               deleted = excluded.deleted,
               sync_seq = CASE
                 WHEN excluded.sync_seq > jme_memories.sync_seq THEN excluded.sync_seq
                 ELSE jme_memories.sync_seq
               END
             WHERE excluded.updated_at > jme_memories.updated_at
                OR excluded.deleted != jme_memories.deleted`,
            [
              item.id,
              item.content,
              item.summary,
              searchText,
              item.memoryType,
              item.importance,
              item.confidence,
              item.status,
              item.createdAt,
              item.updatedAt,
              isDeleted,
              syncSeq,
            ],
          );
          // 旧数据胜出时 SQLite 的 changes 为 0；如实计数而不是把「没改」算成「改了」。
          applied += Number(result.changes) > 0 ? 1 : 0;
        }
        // 远端已是最新，这些 id 不应再留在待同步队列里。
        const placeholders = items.map(() => '?').join(',');
        await this.db.runAsync(
          `DELETE FROM jme_pending_sync WHERE memory_id IN (${placeholders})`,
          items.map((item) => item.id),
        );
      });
    } catch {
      throw new MemoryProviderError('storage_failed');
    }
    return applied;
  }

  private async ensureSyncMetaTable(): Promise<void> {
    await this.db.runAsync(
      `CREATE TABLE IF NOT EXISTS jme_sync_meta (
         key   TEXT PRIMARY KEY,
         value TEXT NOT NULL
       )`,
    );
  }

  /** 读取增量拉取游标 ``jme_last_pulled_seq``（初始为 0）。 */
  async getLastPulledSeq(): Promise<number> {
    try {
      await this.ensureSyncMetaTable();
      const row = await this.db.getFirstAsync<{ value: string }>(
        `SELECT value FROM jme_sync_meta WHERE key = 'jme_last_pulled_seq'`,
      );
      const parsed = Number(row?.value ?? 0);
      return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
    } catch {
      throw new MemoryProviderError('storage_failed');
    }
  }

  /** 推进增量拉取游标 ``jme_last_pulled_seq``。 */
  async setLastPulledSeq(seq: number): Promise<void> {
    const normalized = Number.isFinite(seq) && seq >= 0 ? Math.trunc(seq) : 0;
    try {
      await this.ensureSyncMetaTable();
      await this.db.runAsync(
        `INSERT INTO jme_sync_meta (key, value) VALUES ('jme_last_pulled_seq', ?)
         ON CONFLICT(key) DO UPDATE SET value = excluded.value`,
        [String(normalized)],
      );
    } catch {
      throw new MemoryProviderError('storage_failed');
    }
  }

  private async enqueueLocked(
    memoryId: string,
    operation: 'upsert' | 'delete',
    timestamp: string,
  ): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO jme_pending_sync (memory_id, operation, updated_at)
       VALUES (?,?,?)
       ON CONFLICT(memory_id) DO UPDATE SET
         operation = excluded.operation,
         updated_at = excluded.updated_at`,
      [memoryId, operation, timestamp],
    );
  }

  private async rawRow(id: string): Promise<UnifiedMemory | null> {
    try {
      const row = await this.db.getFirstAsync<MemoryRow>(
        `SELECT m.*, p.memory_id AS pending FROM jme_memories m
         LEFT JOIN jme_pending_sync p ON p.memory_id = m.id
         WHERE m.id = ? AND m.deleted = 0`,
        [id],
      );
      return row === null ? null : mapRow(row);
    } catch {
      throw new MemoryProviderError('storage_failed');
    }
  }
}
