import { create } from 'zustand';
import type { JmeMemoryType } from '@/types/jme';
import { JmeClientError } from '@/services/jme/jmeClient';
import { initializeJmeRuntime } from '@/services/jme/jmeProvider';
import { logger } from '@/utils/logger';

/**
 * 记忆 Tab 的只读数据源（iOS-REMEDIATION-01 / T01）。
 *
 * - 只调用 JME 的 listMemories（GET /api/v1/memories）；
 * - 不调用 create / update / archive / delete / 审批接口；
 * - 不直接访问 JME 数据库；
 * - Token 每次从 SecureStore 读取，不进入本 store 状态。
 */

export type MemoryReadStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'disabled'
  | 'missing_token'
  | 'unavailable'
  | 'unauthorized'
  | 'timeout'
  | 'failed';

export interface JmeMemoryReadItem {
  id: string;
  content: string;
  memoryType: JmeMemoryType;
  importance: number;
  confidence: number;
  createdAt: string;
}

type JmeMemoryReadState = {
  status: MemoryReadStatus;
  items: readonly JmeMemoryReadItem[];
  total: number;
  errorMessage: string | null;
  load: () => Promise<void>;
  reset: () => void;
};

const PAGE_SIZE = 100;

/**
 * 将 JmeClientError 错误码映射为可展示的稳定状态，不暴露原始报文。
 * 错误码取值与 jmeClient.ts 中 JmeClientErrorCode 一致。
 */
function classifyError(error: unknown): { status: MemoryReadStatus; message: string } {
  const code = error instanceof JmeClientError ? error.code : null;
  switch (code) {
    case 'unauthorized':
      return { status: 'unauthorized', message: 'JME 鉴权失败，请在设置中检查 API Token。' };
    case 'timeout':
      return { status: 'timeout', message: 'JME 请求超时，请稍后重试。' };
    case 'network':
      return { status: 'unavailable', message: '无法连接 JME 服务，请检查网络或服务地址。' };
    case 'missing_token':
      return { status: 'missing_token', message: '缺少 JME API Token，请先在设置中填写。' };
    default:
      return { status: 'failed', message: '读取记忆失败，请稍后重试。' };
  }
}

export const useJmeMemoryReadStore = create<JmeMemoryReadState>((set, get) => ({
  status: 'idle',
  items: [],
  total: 0,
  errorMessage: null,

  load: async () => {
    if (get().status === 'loading') {
      return;
    }
    set({ status: 'loading', errorMessage: null });
    try {
      const runtime = await initializeJmeRuntime();
      const settings = await runtime.getSettings();
      if (!settings.enabled) {
        set({ status: 'disabled', items: [], total: 0, errorMessage: null });
        return;
      }
      const token = await runtime.tokenStore.readJmeToken();
      if (token === null) {
        set({ status: 'missing_token', items: [], total: 0, errorMessage: null });
        return;
      }
      const result = await runtime.client.listMemories(token, {
        status: 'ACTIVE',
        pageSize: PAGE_SIZE,
      });
      set({
        status: 'ready',
        items: result.data.map((row) => ({
          id: row.id,
          content: row.content,
          memoryType: row.memory_type,
          importance: row.importance,
          confidence: row.confidence,
          createdAt: row.created_at,
        })),
        total: result.total,
        errorMessage: null,
      });
    } catch (error) {
      const classified = classifyError(error);
      logger.warn('JME memory read failed', { code: classified.status });
      set({
        status: classified.status,
        items: [],
        total: 0,
        errorMessage: classified.message,
      });
    }
  },

  reset: () => set({ status: 'idle', items: [], total: 0, errorMessage: null }),
}));
