/**
 * V2-UNIFIED 模块 A / Lane 1B：远端（电脑端内置 JME）provider。
 *
 * 只做三件事：把统一接口翻译成 `/api/v1/jme/*` 请求、把响应翻译回统一模型、
 * 把网络/鉴权故障翻译成 ``MemoryProviderError``。
 *
 * 安全边界：
 * - 令牌只从调用方注入，绝不出现在 URL、日志或错误信息里；
 * - 错误信息只用固定中文文案，不拼接服务端原文（服务端原文可能回显输入）。
 */
import {
  mapMemoryPage,
  mapMemoryRow,
  memoryErrorForStatus,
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

export type JmeFetch = (url: string, init?: RequestInit) => Promise<Response>;

export const REMOTE_JME_TIMEOUT_MS = 8_000;
export const REMOTE_JME_PATH = '/api/v1/jme';

export interface RemoteDesktopJmeOptions {
  baseUrl: string;
  /** 返回当前令牌；每次请求现取，避免缓存到过期值。 */
  getToken: () => Promise<string | null>;
  fetchImpl?: JmeFetch;
  timeoutMs?: number;
}

/** 去掉末尾斜杠；只接受 http/https，其他一律视为未配置。 */
export function normalizeRemoteBaseUrl(raw: string): string | null {
  const trimmed = (raw ?? '').trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s]+$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

interface Wire {
  id: string;
  content: string;
  summary: string | null;
  memory_type: string;
  importance: number;
  confidence: number;
  status: string;
  created_at: string;
  updated_at: string;
}

function toWireBody(input: MemoryCreateInput | MemoryUpdatePatch): Record<string, unknown> {
  const body: Record<string, unknown> = {};
  if (input.content !== undefined) body.content = input.content;
  if (input.summary !== undefined) body.summary = input.summary;
  if (input.memoryType !== undefined) body.memory_type = input.memoryType;
  if (input.importance !== undefined) body.importance = input.importance;
  if (input.confidence !== undefined) body.confidence = input.confidence;
  if (input.status !== undefined) body.status = input.status;
  return body;
}

export class RemoteDesktopJmeProvider implements IMemoryProvider {
  readonly kind = 'remote_desktop' as const;
  private readonly baseUrl: string | null;
  private readonly getToken: () => Promise<string | null>;
  private readonly fetchImpl: JmeFetch;
  private readonly timeoutMs: number;

  constructor(options: RemoteDesktopJmeOptions) {
    this.baseUrl = normalizeRemoteBaseUrl(options.baseUrl);
    this.getToken = options.getToken;
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? REMOTE_JME_TIMEOUT_MS;
  }

  private async request<T>(
    path: string,
    init: { method: string; body?: unknown; query?: Record<string, string | number | undefined> },
  ): Promise<T> {
    if (this.baseUrl === null) {
      throw new MemoryProviderError('not_configured');
    }
    const token = await this.getToken();
    if (token === null || token.length === 0) {
      throw new MemoryProviderError('unauthorized');
    }
    const url = new URL(`${this.baseUrl}${REMOTE_JME_PATH}${path}`);
    for (const [key, value] of Object.entries(init.query ?? {})) {
      if (value !== undefined && value !== null && `${value}`.length > 0) {
        url.searchParams.set(key, String(value));
      }
    }
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    let response: Response;
    try {
      response = await this.fetchImpl(url.toString(), {
        method: init.method,
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          Authorization: `Bearer ${token}`,
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: controller.signal,
      });
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError';
      throw new MemoryProviderError(aborted ? 'timeout' : 'unreachable');
    } finally {
      clearTimeout(timer);
    }
    if (!response.ok) {
      throw memoryErrorForStatus(response.status);
    }
    try {
      return (await response.json()) as T;
    } catch {
      throw new MemoryProviderError('invalid_response', response.status);
    }
  }

  async getStatus(): Promise<MemoryProviderStatus> {
    try {
      const payload = await this.request<Record<string, unknown>>('/status', { method: 'GET' });
      const count = (value: unknown): number => {
        const parsed = Number(value);
        return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
      };
      return {
        mode: 'remote_desktop',
        connected: payload.connected === true,
        memoryCount: count(payload.memoryCount ?? payload.memory_count),
        pendingSyncCount: count(payload.pendingSyncCount ?? payload.pending_sync_count),
      };
    } catch (error) {
      if (error instanceof MemoryProviderError) {
        // 状态查询失败本身就是「离线」，对外是一个合法状态而不是异常。
        return {
          mode: 'remote_desktop',
          connected: false,
          memoryCount: 0,
          pendingSyncCount: 0,
        };
      }
      throw error;
    }
  }

  async searchMemories(query: string, opts: MemorySearchOptions = {}): Promise<MemoryPage> {
    const payload = await this.request<unknown>('/memories', {
      method: 'GET',
      query: {
        q: query,
        limit: opts.limit,
        offset: opts.offset,
        memory_type: opts.memoryType ?? undefined,
        status: opts.status ?? undefined,
      },
    });
    return mapMemoryPage(payload);
  }

  async listMemories(opts: MemoryListOptions = {}): Promise<MemoryPage> {
    const payload = await this.request<unknown>('/memories', {
      method: 'GET',
      query: {
        limit: opts.limit,
        offset: opts.offset,
        memory_type: opts.memoryType ?? undefined,
        status: opts.status ?? undefined,
        since_seq: opts.sinceSeq ?? undefined,
      },
    });
    return mapMemoryPage(payload);
  }

  async createMemory(input: MemoryCreateInput): Promise<UnifiedMemory> {
    const payload = await this.request<{ data?: unknown }>('/memories', {
      method: 'POST',
      body: toWireBody(input),
    });
    const item = mapMemoryRow(payload?.data ?? payload);
    if (item === null) {
      throw new MemoryProviderError('invalid_response');
    }
    return item;
  }

  async updateMemory(id: string, patch: MemoryUpdatePatch): Promise<UnifiedMemory> {
    const payload = await this.request<{ data?: unknown }>(
      `/memories/${encodeURIComponent(id)}`,
      { method: 'PATCH', body: toWireBody(patch) },
    );
    const item = mapMemoryRow(payload?.data ?? payload);
    if (item === null) {
      throw new MemoryProviderError('invalid_response');
    }
    return item;
  }

  async deleteMemory(id: string): Promise<void> {
    await this.request<unknown>(`/memories/${encodeURIComponent(id)}`, { method: 'DELETE' });
  }

  /**
   * 把手机离线变更整批交给电脑端。
   *
   * ``POST /jme/sync`` 在后端是幂等的（同 id + 同内容 → ``unchanged``），
   * 所以这里是「重试安全」的：网络在响应途中断开，下一次重放不会产生重复。
   */
  async syncPendingChanges(): Promise<MemorySyncResult> {
    // 远端 provider 自身不持有离线队列；批次由 unified 服务从本地 provider 取。
    return { inserted: 0, updated: 0, unchanged: 0, skipped: 0, errors: [] };
  }

  /** unified 服务使用的显式批次接口。 */
  async pushBatch(records: readonly Record<string, unknown>[]): Promise<MemorySyncResult> {
    if (records.length === 0) {
      return { inserted: 0, updated: 0, unchanged: 0, skipped: 0, errors: [] };
    }
    const payload = await this.request<Record<string, unknown>>('/sync', {
      method: 'POST',
      body: { records },
    });
    const num = (value: unknown): number => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed >= 0 ? Math.trunc(parsed) : 0;
    };
    return {
      inserted: num(payload.inserted),
      updated: num(payload.updated),
      unchanged: num(payload.unchanged),
      skipped: num(payload.skipped),
      errors: Array.isArray(payload.errors)
        ? payload.errors.filter((entry): entry is string => typeof entry === 'string')
        : [],
    };
  }
}

export type { Wire };
