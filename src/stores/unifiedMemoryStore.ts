import { create } from 'zustand';
import { logger } from '@/utils/logger';
import {
  initializeUnifiedMemory,
  refreshUnifiedMemory,
} from '@/services/memory/memoryRuntime';
import type { UnifiedJmeService } from '@/services/memory/unifiedJmeService';
import { getUnifiedJmeService } from '@/services/memory/unifiedJmeService';
import {
  MemoryProviderError,
  type MemorySyncResult,
  type MemoryUpdatePatch,
  type UnifiedMemory,
} from '@/services/memory/types';

/**
 * V2-UNIFIED 模块 A / Lane 1B：记忆页的统一状态。
 *
 * 与 `jmeManagementStore` 的分工：
 * - `jmeManagementStore` 是 v1 外部 JME 的「管理台」（候选、治理、汇总），
 *   依赖用户手工配好的服务与令牌；
 * - 本 store 是 v2 的**记忆主列表**，默认就能用 —— 本机 SQLite 永远是可用
 *   后端，电脑端在线时自动切到电脑端。
 *
 * 刻意不做的事：不把令牌、地址、错误原文放进 state。错误只保留固定中文
 * 文案（`MemoryProviderError.message`），因为 store 会被调试工具整份序列化。
 */

export type UnifiedMemoryBackend = 'remote_desktop' | 'local_app';

interface UnifiedMemoryState {
  backend: UnifiedMemoryBackend;
  /** 当前是否在使用降级后端（电脑端离线）。 */
  degraded: boolean;
  connected: boolean;
  memoryCount: number;
  pendingSyncCount: number;

  items: readonly UnifiedMemory[];
  total: number;
  /** 后端明确告知「本次不是精确检索」。 */
  searchDegraded: boolean;
  loading: boolean;
  syncing: boolean;
  error: string | null;
  lastSyncedAt: string | null;

  refresh: (query?: string) => Promise<void>;
  createMemory: (content: string) => Promise<boolean>;
  updateMemory: (id: string, patch: MemoryUpdatePatch) => Promise<boolean>;
  deleteMemory: (id: string) => Promise<boolean>;
  syncNow: () => Promise<MemorySyncResult | null>;
  reset: () => void;
}

const INITIAL = {
  backend: 'local_app' as UnifiedMemoryBackend,
  degraded: false,
  connected: true,
  memoryCount: 0,
  pendingSyncCount: 0,
  items: [] as readonly UnifiedMemory[],
  total: 0,
  searchDegraded: false,
  loading: false,
  syncing: false,
  error: null as string | null,
  lastSyncedAt: null as string | null,
};

/**
 * 错误一律归一成固定中文文案；绝不拼接地址、令牌或服务端原文。
 *
 * 按 ``code`` 匹配而不是 ``instanceof``：多份模块副本下 ``instanceof`` 会失配，
 * 那时就会丢掉「本机库读写失败」这类有信息量的文案，退化成笼统的一句话。
 */
const ERROR_MESSAGES: Record<string, string> = {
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

function messageFor(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const code = (error as { code?: unknown }).code;
    if (typeof code === 'string' && code in ERROR_MESSAGES) {
      return ERROR_MESSAGES[code] as string;
    }
  }
  return '记忆操作失败，请稍后重试。';
}

async function resolveService(): Promise<UnifiedJmeService> {
  // 已装配（或测试注入）的实例优先：重复装配会重新开数据库并丢掉待同步队列。
  const existing = getUnifiedJmeService();
  if (existing !== null) {
    return existing;
  }
  const runtime = await initializeUnifiedMemory();
  return runtime.service;
}

export const useUnifiedMemoryStore = create<UnifiedMemoryState>((set) => ({
  ...INITIAL,

  refresh: async (query) => {
    set({ loading: true, error: null });
    try {
      const service = await resolveService();
      // 用户主动刷新 → 重新探活，而不是用 5 秒内的旧判定。
      const state = await service.getStatusFresh();
      const text = (query ?? '').trim();
      const page =
        text.length > 0
          ? await service.searchMemories(text, { limit: 100 })
          : await service.listMemories({ limit: 100 });
      set({
        backend: state.active,
        degraded: state.active === 'local_app' && state.degradedReason !== null,
        connected: state.status.connected,
        memoryCount: state.status.memoryCount,
        pendingSyncCount: state.status.pendingSyncCount,
        items: page.items,
        total: page.total,
        searchDegraded: page.degraded,
        loading: false,
        error: null,
      });
    } catch (error) {
      logger.warn('unified memory refresh failed', {
        code: error instanceof MemoryProviderError ? error.code : 'unknown',
      });
      set({ loading: false, error: messageFor(error) });
    }
  },

  createMemory: async (content) => {
    const text = content.trim();
    if (text.length === 0) {
      set({ error: '记忆内容不能为空。' });
      return false;
    }
    set({ error: null });
    try {
      const service = await resolveService();
      await service.createMemory({ content: text });
      // 写入后必须重建状态：后端可能因为这次失败而降级。
      await useUnifiedMemoryStore.getState().refresh();
      return true;
    } catch (error) {
      set({ error: messageFor(error) });
      return false;
    }
  },

  updateMemory: async (id, patch) => {
    set({ error: null });
    try {
      const service = await resolveService();
      await service.updateMemory(id, patch);
      await useUnifiedMemoryStore.getState().refresh();
      return true;
    } catch (error) {
      set({ error: messageFor(error) });
      return false;
    }
  },

  deleteMemory: async (id) => {
    set({ error: null });
    try {
      const service = await resolveService();
      await service.deleteMemory(id);
      await useUnifiedMemoryStore.getState().refresh();
      return true;
    } catch (error) {
      set({ error: messageFor(error) });
      return false;
    }
  },

  /**
   * 手动同步。返回真实计数，而不是布尔「成功」：
   * 离线时 UI 需要显示「还有 N 条待同步」，而不是一个绿色勾。
   */
  syncNow: async () => {
    set({ syncing: true, error: null });
    try {
      const service = await resolveService();
      const result = await service.syncPendingChanges();
      // 同步可能改变后端判定（推送失败会清缓存），刷新一次状态。
      await useUnifiedMemoryStore.getState().refresh();
      // 成功 = 真的没有剩下未推送的东西。离线路径返回 ``errors: []`` 但
      // ``skipped > 0``，那时写 lastSyncedAt 会是一个假装成功的绿灯。
      const settled = result.errors.length === 0 && result.skipped === 0;
      set({
        syncing: false,
        lastSyncedAt: settled
          ? new Date().toISOString().replace(/\.\d{3}Z$/, 'Z')
          : null,
      });
      return result;
    } catch (error) {
      set({ syncing: false, error: messageFor(error) });
      return null;
    }
  },

  reset: () => set({ ...INITIAL }),
}));

/**
 * 配对成功或设置变更后调用：重建运行期并刷新列表。
 * 单独导出而不是放进 store，避免 store 持有运行期单例的引用。
 */
export async function reloadUnifiedMemoryAfterPairing(): Promise<void> {
  await refreshUnifiedMemory().catch(() => undefined);
  await useUnifiedMemoryStore.getState().refresh();
}
