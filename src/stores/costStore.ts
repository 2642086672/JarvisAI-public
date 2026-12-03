import { create } from 'zustand';
import { initializeBudgetGuard } from '@/services/budget/budgetProvider';
import type { BudgetConfig } from '@/services/budget/budgetSettings';
import { readCostCenterSnapshot } from '@/services/cost/costCenterProvider';
import type { CostCenterSnapshot, CostRange } from '@/types/cost';
import { logger } from '@/utils/logger';

/**
 * 成本 Tab 的只读数据源（COST-UI-01）。
 *
 * 只读取本机 SQLite 的 api_usage_logs / budget_periods / budget_reservations；
 * 不读取演示数据，不写入流水，不初始化或修改预算。
 */

export type CostCenterStatus = 'idle' | 'loading' | 'ready' | 'error';

type CostCenterState = {
  status: CostCenterStatus;
  snapshot: CostCenterSnapshot | null;
  range: CostRange;
  errorMessage: string | null;
  load: (range?: CostRange) => Promise<void>;
  refresh: () => Promise<void>;
  /** 保存预算配置；成功返回 null，失败返回可展示的中文错误。 */
  saveBudgetConfig: (config: BudgetConfig) => Promise<string | null>;
  reset: () => void;
};

let requestSequence = 0;

export const useCostStore = create<CostCenterState>((set, get) => ({
  status: 'idle',
  snapshot: null,
  range: 'today',
  errorMessage: null,

  load: async (range) => {
    const nextRange = range ?? get().range;
    if (get().status === 'loading' && get().range === nextRange) {
      return;
    }

    const sequence = ++requestSequence;
    set({
      status: 'loading',
      range: nextRange,
      snapshot: null,
      errorMessage: null,
    });

    try {
      const snapshot = await readCostCenterSnapshot({
        range: nextRange,
        nowMs: Date.now(),
      });
      if (sequence !== requestSequence) {
        return;
      }
      set({ status: 'ready', snapshot, errorMessage: null });
    } catch (error) {
      if (sequence !== requestSequence) {
        return;
      }
      logger.warn('Cost center read failed', {
        message: error instanceof Error ? error.message : 'unknown error',
      });
      set({
        status: 'error',
        snapshot: null,
        errorMessage: '读取本机成本账本失败，请稍后重试。',
      });
    }
  },

  refresh: async () => {
    await get().load(get().range);
  },

  saveBudgetConfig: async (config) => {
    try {
      const guard = await initializeBudgetGuard();
      await guard.saveConfig(config);
    } catch (error) {
      logger.warn('Budget config save failed', {
        message: error instanceof Error ? error.message : 'unknown error',
      });
      return '保存预算失败，请稍后重试。';
    }
    await get().load(get().range);
    return null;
  },

  reset: () => {
    requestSequence += 1;
    set({
      status: 'idle',
      snapshot: null,
      range: 'today',
      errorMessage: null,
    });
  },
}));
