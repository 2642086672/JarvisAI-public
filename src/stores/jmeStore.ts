import { create } from 'zustand';
import {
  DEFAULT_JME_SETTINGS,
  type JmeHealthStatus,
  type JmeSettings,
} from '@/types/jme';
import {
  getProviderRepository,
  initializeProviderRepository,
} from '@/services/repositories/providerRepositoryProvider';
import {
  checkJmeHealth,
  refreshJmeRuntime,
} from '@/services/jme/jmeProvider';
import {
  getJmeTokenStore,
} from '@/services/security/apiKeyStore';
import { logger } from '@/utils/logger';

/**
 * JME 设置状态（JME-6）。
 *
 * 设置持久化在 SQLite app_settings（JSON），不新增表；
 * Token 只写入 SecureStore，不进入本 store 的持久化结构。
 */

export type JmeHealthState =
  | 'unknown'
  | 'ok'
  | 'unreachable'
  | 'unauthorized'
  | 'missing_token'
  | 'disabled';

type JmeState = {
  settings: JmeSettings;
  isHydrated: boolean;
  health: JmeHealthState;
  healthInfo: JmeHealthStatus | null;
  hydrate: () => Promise<void>;
  updateSettings: (patch: Partial<JmeSettings>) => Promise<void>;
  saveToken: (token: string) => Promise<void>;
  clearToken: () => Promise<void>;
  refreshHealth: () => Promise<void>;
  reset: () => void;
};

function healthCodeToState(code: string): JmeHealthState {
  if (
    code === 'disabled' ||
    code === 'missing_token' ||
    code === 'unauthorized' ||
    code === 'unreachable'
  ) {
    return code;
  }
  return 'unreachable';
}

export const useJmeStore = create<JmeState>((set, get) => {
  const persistSettings = async (settings: JmeSettings): Promise<void> => {
    const repository =
      getProviderRepository() ?? (await initializeProviderRepository());
    await repository.setJmeSettings(settings);
    set({ settings });
    // 设置变化后重建 JME 客户端与服务（Base URL / 超时）。
    try {
      await refreshJmeRuntime();
    } catch (error) {
      logger.warn('Refresh JME runtime failed', {
        message: error instanceof Error ? error.message : 'unknown',
      });
    }
  };

  return {
    settings: { ...DEFAULT_JME_SETTINGS },
    isHydrated: false,
    health: 'unknown',
    healthInfo: null,

    hydrate: async () => {
      if (get().isHydrated) {
        return;
      }
      try {
        const repository =
          getProviderRepository() ?? (await initializeProviderRepository());
        const settings = await repository.getJmeSettings();
        set({ settings, isHydrated: true });
      } catch (error) {
        logger.warn('JME settings load failed; using defaults', {
          message: error instanceof Error ? error.message : 'unknown',
        });
        set({ settings: { ...DEFAULT_JME_SETTINGS }, isHydrated: true });
      }
    },

    updateSettings: async (patch) => {
      const next: JmeSettings = { ...get().settings, ...patch };
      await persistSettings(next);
    },

    saveToken: async (token) => {
      const store = await getJmeTokenStore();
      await store.saveJmeToken(token);
      await get().refreshHealth();
    },

    clearToken: async () => {
      const store = await getJmeTokenStore();
      await store.deleteJmeToken();
      set({ health: 'missing_token', healthInfo: null });
    },

    refreshHealth: async () => {
      const result = await checkJmeHealth();
      if (result.ok) {
        set({ health: 'ok', healthInfo: result.status });
        return;
      }
      set({
        health: healthCodeToState(result.code),
        healthInfo: null,
      });
    },

    reset: () => {
      set({
        settings: { ...DEFAULT_JME_SETTINGS },
        isHydrated: false,
        health: 'unknown',
        healthInfo: null,
      });
    },
  };
});
