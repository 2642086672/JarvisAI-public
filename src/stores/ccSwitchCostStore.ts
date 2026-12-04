import { create } from 'zustand';
import { clampCcSwitchSummaryDays } from '@/services/bridge/bridgeClient';
import {
  CC_SWITCH_MESSAGES,
  DEFAULT_CC_SWITCH_SYNC_SETTINGS,
  DEFAULT_SYNC_DAYS,
  readCcSwitchSyncSettingsRuntime,
  saveCcSwitchSyncSettingsRuntime,
  syncCcSwitchUsage,
  validateCcSwitchSyncSettings,
  type CcSwitchSyncDeps,
} from '@/services/cost/ccSwitchSyncService';
import type {
  CcSwitchSummary,
  CcSwitchSyncSettings,
} from '@/types/ccSwitchUsage';
import { logger } from '@/utils/logger';

/**
 * COST-CCSWITCH-01：电脑端（CC Switch）用量状态。
 *
 * - 只做展示数据，不参与任何预算拦截；100% 硬停仍只作用于手机端新请求；
 * - 所有失败都转成状态 + 固定中文 message，绝不 throw、绝不阻塞手机端账本；
 * - 未配置 pc-bridge / 离线 / 数据库不可用时保持「手机端可用」这一事实不变。
 */

export type CcSwitchCostStatus =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'unavailable'
  | 'error';

export interface CcSwitchCostState {
  status: CcSwitchCostStatus;
  summary: CcSwitchSummary | null;
  /** 固定中文提示；成功为 null。 */
  message: string | null;
  settings: CcSwitchSyncSettings;
  lastSyncedAt: number | null;
  days: number;
  startDate: string | null;
  endDate: string | null;
  /** 读取设置；失败静默保留默认值。 */
  hydrateSettings: () => Promise<void>;
  /** 保存设置：null=成功，中文字符串=可展示错误。 */
  saveSettings: (patch: Partial<CcSwitchSyncSettings>) => Promise<string | null>;
  /** 拉取电脑端用量；永不 throw。 */
  sync: (
    days?: number,
    options?: { startDate?: string; endDate?: string },
  ) => Promise<void>;
  reset: () => void;
}

let syncSequence = 0;
let syncDeps: CcSwitchSyncDeps = {};

/** 仅测试使用：注入 sync 的客户端 / 时钟。 */
export function setCcSwitchCostSyncDeps(next: CcSwitchSyncDeps): void {
  syncDeps = next;
}

function messageOf(error: unknown): string {
  return error instanceof Error && error.message.length > 0
    ? error.message
    : CC_SWITCH_MESSAGES.network;
}

export const useCcSwitchCostStore = create<CcSwitchCostState>((set, get) => ({
  status: 'idle',
  summary: null,
  message: null,
  settings: { ...DEFAULT_CC_SWITCH_SYNC_SETTINGS },
  lastSyncedAt: null,
  days: DEFAULT_SYNC_DAYS,
  startDate: null,
  endDate: null,

  hydrateSettings: async () => {
    try {
      const settings = await readCcSwitchSyncSettingsRuntime();
      set({ settings });
    } catch (error) {
      logger.warn('CC switch settings read failed', {
        message: messageOf(error),
      });
      set({ settings: { ...DEFAULT_CC_SWITCH_SYNC_SETTINGS } });
    }
  },

  saveSettings: async (patch) => {
    const current = get().settings;
    const merged: CcSwitchSyncSettings = {
      enabled: patch.enabled ?? current.enabled,
      usdToCnyRate: patch.usdToCnyRate ?? current.usdToCnyRate,
      includeInAlerts: patch.includeInAlerts ?? current.includeInAlerts,
    };
    const checked = validateCcSwitchSyncSettings(merged);
    if (!checked.ok) {
      return checked.message;
    }
    try {
      await saveCcSwitchSyncSettingsRuntime(checked.settings);
    } catch (error) {
      logger.warn('CC switch settings save failed', {
        message: messageOf(error),
      });
      return CC_SWITCH_MESSAGES.saveFailed;
    }
    set({ settings: checked.settings });
    return null;
  },

  sync: async (days, options) => {
    const state = get();
    const nextStart = options?.startDate ?? null;
    const nextEnd = options?.endDate ?? null;
    const nextDays = clampCcSwitchSummaryDays(days ?? state.days);
    // 关闭同步后不发任何请求；手机端本地账本完全不受影响。
    if (!state.settings.enabled) {
      set({
        status: 'unavailable',
        days: nextDays,
        startDate: nextStart,
        endDate: nextEnd,
        summary: null,
        message: CC_SWITCH_MESSAGES.disabled,
      });
      return;
    }

    const sequence = ++syncSequence;
    set({
      status: 'loading',
      days: nextDays,
      startDate: nextStart,
      endDate: nextEnd,
      message: null,
    });

    try {
      const result = await syncCcSwitchUsage(
        nextDays,
        syncDeps,
        nextStart || nextEnd
          ? {
              ...(nextStart ? { startDate: nextStart } : {}),
              ...(nextEnd ? { endDate: nextEnd } : {}),
            }
          : undefined,
      );
      if (sequence !== syncSequence) {
        return;
      }
      if (result.available) {
        set({
          status: 'ready',
          summary: result.summary,
          message: null,
          lastSyncedAt: result.fetchedAt,
        });
        return;
      }
      set({
        status:
          result.reason === 'network' ? 'error' : 'unavailable',
        summary: result.summary,
        message: result.message ?? CC_SWITCH_MESSAGES.network,
      });
    } catch (error) {
      if (sequence !== syncSequence) {
        return;
      }
      logger.warn('CC switch sync failed', { message: messageOf(error) });
      set({
        status: 'error',
        summary: null,
        message: CC_SWITCH_MESSAGES.network,
      });
    }
  },

  reset: () => {
    syncSequence += 1;
    set({
      status: 'idle',
      summary: null,
      message: null,
      settings: { ...DEFAULT_CC_SWITCH_SYNC_SETTINGS },
      lastSyncedAt: null,
      days: DEFAULT_SYNC_DAYS,
      startDate: null,
      endDate: null,
    });
  },
}));
