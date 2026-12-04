/**
 * V2-UNIFIED 模块 A / Lane 1B：统一记忆服务。
 *
 * 职责边界：**只做路由与合并，不实现任何存储**。
 * - 电脑端可达 → 读写都走 `RemoteDesktopJmeProvider`（桌面是权威）；
 * - 电脑端不可达 → 读写都走 `LocalAppJmeProvider`，变更进待同步队列；
 * - 每次调用前后做一次「该用哪个后端」的决策，并把这个决策暴露给 UI。
 *
 * 失败哲学：**降级优先于报错**。
 * 用户在地铁里发消息不应该看到「无法连接电脑端记忆服务」。网络类失败自动
 * 落到本机后端；只有「两个后端都失败」才抛出错误。但鉴权失败不降级 ——
 * 令牌错时静默切成本机写入，等令牌修好会留下两份冲突数据。
 */
import { logger } from '@/utils/logger';
import type { IMemoryProvider } from './types';
import type { LocalAppJmeProvider } from './localAppJmeProvider';
import type { RemoteDesktopJmeProvider } from './remoteDesktopJmeProvider';
import {
  type MemoryCreateInput,
  type MemoryListOptions,
  type MemoryPage,
  type MemoryProviderStatus,
  type MemorySearchOptions,
  type MemorySyncResult,
  type MemoryUpdatePatch,
  type UnifiedMemory,
} from './types';

/** 这些错误代表「电脑端现在指望不上」，可以安全降级到本机。 */
const DEGRADABLE: ReadonlySet<string> = new Set([
  'unreachable',
  'timeout',
  'not_configured',
  'server_error',
  'invalid_response',
]);

/**
 * 这些错误代表「请求本身有问题」，换后端只会制造第二份坏数据。
 *
 * 用 ``code`` 鸭子类型而不是 ``instanceof``：Babel 的 class 降级、React Native
 * 的多份模块副本、以及动态 import 都会让同一类的两个实例互不相等。
 * 那时 ``instanceof`` 会把「鉴权失败」误判成可降级，静默写出一份冲突数据。
 */
function isDegradable(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    // 非 Error 形状的抛出（字符串、undefined）没有可靠信息，保守降级。
    return true;
  }
  const code = (error as { code?: unknown }).code;
  if (typeof code !== 'string') {
    // 没有 code 的通常是网络层原始异常（TypeError: Network request failed）。
    return true;
  }
  return DEGRADABLE.has(code);
}

export type ActiveBackend = 'remote_desktop' | 'local_app';

export interface UnifiedMemoryDeps {
  local: LocalAppJmeProvider;
  /** 未配对时为 null —— 此时一切操作都只能落在本机。 */
  remote: RemoteDesktopJmeProvider | null;
  /** 连电脑端的主动探测预算；超时即视为离线，不重试。 */
  probeTimeoutMs?: number;
  now?: () => number;
}

export interface UnifiedMemoryState {
  active: ActiveBackend;
  status: MemoryProviderStatus;
  /** 最近一次降级原因；null 表示当前没有降级。 */
  degradedReason: string | null;
  checkedAt: number;
}

const STATUS_CACHE_MS = 5_000;
const PULL_PAGE_SIZE = 200;
const SYNC_DEBOUNCE_MS = 800;

export class UnifiedJmeService {
  private readonly local: LocalAppJmeProvider;
  private readonly remote: RemoteDesktopJmeProvider | null;
  private readonly probeTimeoutMs: number;
  private readonly now: () => number;
  private cached: UnifiedMemoryState | null = null;
  private inflightSync: Promise<MemorySyncResult> | null = null;
  private syncTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(deps: UnifiedMemoryDeps) {
    this.local = deps.local;
    this.remote = deps.remote;
    this.probeTimeoutMs = deps.probeTimeoutMs ?? 2_500;
    this.now = deps.now ?? (() => Date.now());
  }

  /**
   * 判断该用哪个后端。结果缓存 5 秒：一次聊天会连调 search + create +
   * sync，每次都探活会让首字延迟变成 3 倍。
   */
  async resolveBackend(force = false): Promise<UnifiedMemoryState> {
    if (!force && this.cached !== null && this.now() - this.cached.checkedAt < STATUS_CACHE_MS) {
      return this.cached;
    }
    const previousActive = this.cached?.active ?? null;
    let state: UnifiedMemoryState;
    if (this.remote === null) {
      const localStatus = await this.safeLocalStatus();
      state = {
        active: 'local_app',
        status: localStatus,
        degradedReason: null,
        checkedAt: this.now(),
      };
    } else {
      const remoteStatus = await this.probeRemote();
      if (remoteStatus.connected) {
        state = {
          active: 'remote_desktop',
          status: remoteStatus,
          degradedReason: null,
          checkedAt: this.now(),
        };
      } else {
        const localStatus = await this.safeLocalStatus();
        state = {
          active: 'local_app',
          status: {
            mode: 'local_app',
            connected: true,
            memoryCount: localStatus.memoryCount,
            // 降级到本机时，真正待同步的数量来自本机队列。
            pendingSyncCount: localStatus.pendingSyncCount,
          },
          degradedReason: 'remote_unreachable',
          checkedAt: this.now(),
        };
      }
    }
    this.cached = state;
    // 连接从本地降级恢复到桌面端时，后台防抖触发一次双向增量同步。
    if (previousActive === 'local_app' && state.active === 'remote_desktop') {
      this.scheduleSync();
    }
    return state;
  }

  private async probeRemote(): Promise<MemoryProviderStatus> {
    const offline: MemoryProviderStatus = {
      mode: 'remote_desktop',
      connected: false,
      memoryCount: 0,
      pendingSyncCount: 0,
    };
    if (this.remote === null) {
      return offline;
    }
    // getStatus 内部已把网络错误收敛为 connected:false；这里只兜「探活本身
    // 挂住」与「抛了非网络错误」两种情形。定时器必须显式清除，否则每次
    // 探活都会留下一个悬挂 timer（Jest 也会因为未关闭的 handle 不退出）。
    let timer: ReturnType<typeof setTimeout> | null = null;
    const deadline = new Promise<MemoryProviderStatus>((resolve) => {
      timer = setTimeout(() => resolve(offline), this.probeTimeoutMs);
    });
    try {
      return await Promise.race([this.remote.getStatus(), deadline]);
    } catch {
      return offline;
    } finally {
      if (timer !== null) {
        clearTimeout(timer);
      }
    }
  }

  private async safeLocalStatus(): Promise<MemoryProviderStatus> {
    try {
      return await this.local.getStatus();
    } catch {
      // 本机库都读不出来时如实上报 0，但 connected 仍为 true：
      // 「连自己都连不上」这个说法对用户没有意义，明细由调用方从错误里取。
      return {
        mode: 'local_app',
        connected: true,
        memoryCount: 0,
        pendingSyncCount: 0,
      };
    }
  }

  /** 契约状态：active 字段告诉 UI 当前写到哪里。 */
  async getStatus(): Promise<UnifiedMemoryState> {
    return this.resolveBackend();
  }

  /** 强制重新探活（页面下拉刷新、手动重连）。 */
  async getStatusFresh(): Promise<UnifiedMemoryState> {
    return this.resolveBackend(true);
  }

  async searchMemories(
    query: string,
    opts: MemorySearchOptions = {},
  ): Promise<MemoryPage & { backend: ActiveBackend }> {
    const state = await this.resolveBackend();
    const backend = this.backendFor(state);
    try {
      const page = await backend.searchMemories(query, opts);
      return { ...page, backend: state.active };
    } catch (error) {
      if (!isDegradable(error) || backend === this.local) {
        throw error;
      }
      logger.warn('memory search degraded to local backend');
      const page = await this.local.searchMemories(query, opts);
      return { ...page, backend: 'local_app' };
    }
  }

  async listMemories(
    opts: MemoryListOptions = {},
  ): Promise<MemoryPage & { backend: ActiveBackend }> {
    const state = await this.resolveBackend();
    const backend = this.backendFor(state);
    try {
      const page = await backend.listMemories(opts);
      return { ...page, backend: state.active };
    } catch (error) {
      if (!isDegradable(error) || backend === this.local) {
        throw error;
      }
      logger.warn('memory list degraded to local backend');
      const page = await this.local.listMemories(opts);
      return { ...page, backend: 'local_app' };
    }
  }

  /**
   * 写入永远写「当前活跃后端」。
   *
   * 刻意不做双写：双写会在两端制造两条不同 id 的记录，而同步队列的幂等
   * 依赖 id 相等。离线时写本机、上线后同步，才是唯一不会分叉的路径。
   */
  async createMemory(input: MemoryCreateInput): Promise<UnifiedMemory> {
    const state = await this.resolveBackend();
    // 写入会改变 memoryCount / pendingSyncCount，缓存的快照立刻过时。
    this.cached = null;
    if (state.active === 'remote_desktop' && this.remote !== null) {
      try {
        return await this.remote.createMemory(input);
      } catch (error) {
        if (!isDegradable(error)) {
          throw error;
        }
        logger.warn('memory create degraded to local backend');
        this.cached = null;
      }
    }
    return this.local.createMemory(input);
  }

  async updateMemory(id: string, patch: MemoryUpdatePatch): Promise<UnifiedMemory> {
    const state = await this.resolveBackend();
    this.cached = null;
    if (state.active === 'remote_desktop' && this.remote !== null) {
      try {
        return await this.remote.updateMemory(id, patch);
      } catch (error) {
        if (!isDegradable(error)) {
          throw error;
        }
        logger.warn('memory update degraded to local backend');
        this.cached = null;
      }
    }
    // 本机没有这条记录（它只在电脑端存在）时，远端故障不应变成 404 误导。
    return this.local.updateMemory(id, patch);
  }

  async deleteMemory(id: string): Promise<void> {
    const state = await this.resolveBackend();
    this.cached = null;
    if (state.active === 'remote_desktop' && this.remote !== null) {
      try {
        await this.remote.deleteMemory(id);
        return;
      } catch (error) {
        if (!isDegradable(error)) {
          throw error;
        }
        logger.warn('memory delete degraded to local backend');
        this.cached = null;
      }
    }
    await this.local.deleteMemory(id);
  }

  /**
   * 双向增量同步（先推后拉）。
   * 1. Push：把手机离线期间的待同步变更幂等推到电脑端，确认后出队；
   * 2. Pull：以本地游标 `jme_last_pulled_seq` 为起点分页拉取电脑端增量，
   *    幂等落入本机 `jme_memories`（不产生新的待同步变更），并推进游标。
   *
   * 并发保护：同时来两次同步只跑一次，第二个调用复用同一个 Promise。
   */
  async syncWithDesktop(): Promise<MemorySyncResult> {
    if (this.inflightSync !== null) {
      return this.inflightSync;
    }
    const run = this.runSync().finally(() => {
      this.inflightSync = null;
    });
    this.inflightSync = run;
    return run;
  }

  /** 向后兼容旧调用名。 */
  async syncPendingChanges(): Promise<MemorySyncResult> {
    return this.syncWithDesktop();
  }

  /** 防抖后台触发一次双向增量同步。 */
  scheduleSync(delayMs = SYNC_DEBOUNCE_MS): void {
    if (this.remote === null) {
      return;
    }
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer);
    }
    this.syncTimer = setTimeout(() => {
      this.syncTimer = null;
      void this.syncWithDesktop().catch((error) => {
        logger.warn('background memory sync failed', {
          code: error instanceof Error ? error.name : 'unknown',
        });
      });
    }, Math.max(0, delayMs));
  }

  private async runSync(): Promise<MemorySyncResult> {
    const state = await this.resolveBackend(true);
    if (state.active !== 'remote_desktop' || this.remote === null) {
      // 离线：队列原样保留，报告「还有多少条没走」而不是假装同步成功。
      const pending = await this.local.pendingBatch();
      return {
        inserted: 0,
        updated: 0,
        unchanged: 0,
        skipped: pending.length,
        errors: [],
      };
    }

    const batch = await this.local.pendingBatch();
    let pushed: MemorySyncResult = {
      inserted: 0,
      updated: 0,
      unchanged: 0,
      skipped: 0,
      errors: [],
    };

    if (batch.length > 0) {
      const records = batch.map((entry) => ({
        id: entry.id,
        content: entry.content,
        summary: entry.summary,
        memory_type: entry.memoryType,
        importance: entry.importance,
        confidence: entry.confidence,
        status: entry.status,
        created_at: entry.createdAt,
        updated_at: entry.updatedAt,
        ...(entry.operation === 'delete' ? { deleted: true } : {}),
      }));

      try {
        pushed = await this.remote.pushBatch(records);
      } catch (error) {
        if (!isDegradable(error)) {
          throw error;
        }
        // 推送失败：队列一条都不清，等下次重连。
        logger.warn('memory sync push failed; queue retained');
        this.cached = null;
        return {
          inserted: 0,
          updated: 0,
          unchanged: 0,
          skipped: batch.length,
          errors: ['push_failed'],
        };
      }

      // 只有整批被接受才出队：部分失败时保留全部，避免丢失未确认的变更。
      if (pushed.errors.length === 0) {
        await this.local.clearSynced(batch.map((entry) => entry.id));
      }
    }

    await this.pullRemote();
    this.cached = null;
    return pushed;
  }

  /**
   * 从电脑端增量拉取（since_seq = jme_last_pulled_seq）并幂等落回本机；
   * 仅当全部页拉取成功时推进游标。
   */
  private async pullRemote(): Promise<number> {
    if (this.remote === null) {
      return 0;
    }
    try {
      const sinceSeq = await this.local.getLastPulledSeq();
      let offset = 0;
      let totalApplied = 0;
      let maxSeq = sinceSeq;

      while (true) {
        const page = await this.remote.listMemories({
          sinceSeq,
          limit: PULL_PAGE_SIZE,
          offset,
        });
        if (page.items.length === 0) {
          break;
        }
        totalApplied += await this.local.applyRemote(page.items);
        for (const item of page.items) {
          if (typeof item.syncSeq === 'number' && item.syncSeq > maxSeq) {
            maxSeq = item.syncSeq;
          }
        }
        offset += page.items.length;
        if (page.items.length < PULL_PAGE_SIZE || offset >= page.total) {
          break;
        }
      }

      if (maxSeq > sinceSeq) {
        await this.local.setLastPulledSeq(maxSeq);
      }
      return totalApplied;
    } catch (error) {
      logger.warn('memory pull failed; local store unchanged');
      return 0;
    }
  }

  private backendFor(state: UnifiedMemoryState): IMemoryProvider {
    return state.active === 'remote_desktop' && this.remote !== null
      ? this.remote
      : this.local;
  }

  /** 设置变化或手动「重连」时清缓存与待执行定时器。 */
  invalidate(): void {
    this.cached = null;
    if (this.syncTimer !== null) {
      clearTimeout(this.syncTimer);
      this.syncTimer = null;
    }
  }
}

let instance: UnifiedJmeService | null = null;

export function setUnifiedJmeService(next: UnifiedJmeService | null): void {
  instance = next;
}

export function getUnifiedJmeService(): UnifiedJmeService | null {
  return instance;
}
