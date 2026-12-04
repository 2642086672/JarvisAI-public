/**
 * V2-UNIFIED 模块 A：统一记忆接口（``IMemoryProvider``）。
 *
 * 两种后端，一套接口：
 * - ``RemoteDesktopJmeProvider``：已配对且电脑端在线 → 调用电脑端内置 JME，
 *   享受完整语义检索与桌面历史记忆；
 * - ``LocalAppJmeProvider``：未连接或电脑端离线 → App 本机 SQLite 记忆表，
 *   断网照常读写，变更记入 ``jme_pending_sync`` 队列。
 *
 * 上层（chatStore / memory 页 / 检索服务）只认这个接口，不再感知本地或远端差异。
 */

/** 与后端 ``GET /api/v1/jme/status`` 的四个契约字段严格对应。 */
export interface MemoryProviderStatus {
  mode: 'remote_desktop' | 'local_app';
  connected: boolean;
  memoryCount: number;
  pendingSyncCount: number;
}

/** 统一记忆项。字段是两边后端的交集，不做任何一边独有的假设。 */
export interface UnifiedMemory {
  id: string;
  content: string;
  summary: string | null;
  memoryType: string;
  importance: number;
  confidence: number;
  status: string;
  createdAt: string;
  updatedAt: string;
  /** 仅本机有未同步变更时为 true。 */
  pendingSync?: boolean;
  /** 服务端增量同步序号（仅拉取/对账使用）。 */
  syncSeq?: number;
}

export interface MemorySearchOptions {
  limit?: number;
  offset?: number;
  memoryType?: string | null;
  status?: string | null;
}

export interface MemoryListOptions extends MemorySearchOptions {
  /** 只取该序号之后的记录（增量同步用）。 */
  sinceSeq?: number | null;
}

export interface MemoryCreateInput {
  content: string;
  summary?: string | null;
  memoryType?: string;
  importance?: number;
  confidence?: number;
  status?: string;
}

export interface MemoryUpdatePatch {
  content?: string;
  summary?: string | null;
  memoryType?: string;
  importance?: number;
  confidence?: number;
  status?: string;
}

export interface MemoryPage {
  items: readonly UnifiedMemory[];
  total: number;
  /** 后端告诉调用方「这次不是精确检索，已降级」。 */
  degraded: boolean;
}

export interface MemorySyncResult {
  inserted: number;
  updated: number;
  unchanged: number;
  skipped: number;
  errors: readonly string[];
}

/**
 * 冻结的接口。任何实现都必须能：
 * 1. 在没有网络时返回 ``connected: false`` 而不是抛错；
 * 2. 让 ``syncPendingChanges`` 可以被重复调用而不产生重复记录；
 * 3. 在失败时抛 ``MemoryProviderError``，绝不把令牌或地址拼进 message。
 */
export interface IMemoryProvider {
  /** 稳定标识，用于日志与 UI（``remote_desktop`` / ``local_app``）。 */
  readonly kind: 'remote_desktop' | 'local_app';
  getStatus(): Promise<MemoryProviderStatus>;
  searchMemories(query: string, opts?: MemorySearchOptions): Promise<MemoryPage>;
  listMemories(opts?: MemoryListOptions): Promise<MemoryPage>;
  createMemory(input: MemoryCreateInput): Promise<UnifiedMemory>;
  updateMemory(id: string, patch: MemoryUpdatePatch): Promise<UnifiedMemory>;
  deleteMemory(id: string): Promise<void>;
  /** 幂等：重复调用不会产生重复记录，返回的是本轮真实变化计数。 */
  syncPendingChanges(): Promise<MemorySyncResult>;
}

export type MemoryProviderErrorCode =
  | 'not_configured'
  | 'unauthorized'
  | 'unreachable'
  | 'timeout'
  | 'not_found'
  | 'conflict'
  | 'bad_request'
  | 'storage_failed'
  | 'invalid_response'
  | 'server_error';

const ERROR_MESSAGES: Record<MemoryProviderErrorCode, string> = {
  not_configured: '尚未配置记忆后端。',
  unauthorized: '鉴权失败：令牌无效或已过期。',
  unreachable: '无法连接电脑端记忆服务。',
  timeout: '连接记忆服务超时。',
  not_found: '记忆不存在。',
  conflict: '记忆已被修改，请刷新后重试。',
  bad_request: '请求参数不合法。',
  storage_failed: '本机记忆库读写失败。',
  invalid_response: '记忆服务返回了无法识别的数据。',
  server_error: '记忆服务返回异常。',
};

/**
 * 固定中文文案的错误。绝不拼接 URL、令牌或服务端原文——
 * 那些都会顺着错误链进入日志与崩溃报告。
 */
export class MemoryProviderError extends Error {
  constructor(
    readonly code: MemoryProviderErrorCode,
    readonly status: number | null = null,
  ) {
    super(ERROR_MESSAGES[code]);
    this.name = 'MemoryProviderError';
  }
}

export function memoryErrorForStatus(status: number): MemoryProviderError {
  switch (status) {
    case 400:
    case 422:
      return new MemoryProviderError('bad_request', status);
    case 401:
    case 403:
      return new MemoryProviderError('unauthorized', status);
    case 404:
      return new MemoryProviderError('not_found', status);
    case 409:
      return new MemoryProviderError('conflict', status);
    default:
      return new MemoryProviderError('server_error', status);
  }
}

/** 后端 snake_case → 前端 camelCase 的唯一转换点。 */
export function mapMemoryRow(raw: unknown): UnifiedMemory | null {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return null;
  }
  const row = raw as Record<string, unknown>;
  const id = typeof row.id === 'string' ? row.id : null;
  const content = typeof row.content === 'string' ? row.content : null;
  if (id === null || content === null) {
    return null;
  }
  const text = (value: unknown): string | null =>
    typeof value === 'string' && value.length > 0 ? value : null;
  const num = (value: unknown, fallback: number): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const seqRaw = Number(row.sync_seq);
  const syncSeq = Number.isFinite(seqRaw) && seqRaw >= 0 ? Math.trunc(seqRaw) : undefined;
  return {
    id,
    content,
    summary: text(row.summary),
    memoryType: text(row.memory_type) ?? 'SEMANTIC',
    importance: num(row.importance, 5),
    confidence: num(row.confidence, 0.5),
    status: text(row.status) ?? 'ACTIVE',
    createdAt: text(row.created_at) ?? '',
    updatedAt: text(row.updated_at) ?? '',
    ...(syncSeq !== undefined ? { syncSeq } : {}),
  };
}

/** 统一的响应体解包：接受 ``{data, meta}`` 与裸数组两种历史形状。 */
export function mapMemoryPage(
  payload: unknown,
): MemoryPage {
  const record =
    typeof payload === 'object' && payload !== null && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : null;
  const rawItems = Array.isArray(payload)
    ? payload
    : Array.isArray(record?.data)
      ? (record?.data as unknown[])
      : [];
  const items = rawItems
    .map(mapMemoryRow)
    .filter((item): item is UnifiedMemory => item !== null);
  const meta =
    typeof record?.meta === 'object' && record?.meta !== null
      ? (record.meta as Record<string, unknown>)
      : null;
  const total = Number(meta?.total);
  return {
    items,
    total: Number.isFinite(total) ? total : items.length,
    degraded: record?.degraded_to_fts === true,
  };
}

/** 契约字段读取：缺字段时回落而不是编造「已连接」。 */
export function mapProviderStatus(payload: unknown): MemoryProviderStatus {
  const record =
    typeof payload === 'object' && payload !== null && !Array.isArray(payload)
      ? (payload as Record<string, unknown>)
      : {};
  const count = (value: unknown): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
  };
  return {
    mode: record.mode === 'remote_desktop' ? 'remote_desktop' : 'local_app',
    connected: record.connected === true,
    memoryCount: count(record.memoryCount ?? record.memory_count),
    pendingSyncCount: count(record.pendingSyncCount ?? record.pending_sync_count),
  };
}
