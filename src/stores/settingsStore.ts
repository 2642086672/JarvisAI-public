import { create } from 'zustand';
import type { AiRunMode, ThemePreference } from '@/types/settings';
import { getProviderRepository, initializeProviderRepository } from '@/services/repositories/providerRepositoryProvider';
import { logger } from '@/utils/logger';

/**
 * 应用设置状态。
 *
 * iOS-REMEDIATION-01 / T03：主题偏好持久化到 app_settings（键 ui.theme_preference）。
 * - 启动时 hydrate() 读取；读取失败或值非法时回退为 'system'；
 * - setThemePreference() 立即更新内存（界面即时生效），再异步写入存储；
 *   写入失败只记录脱敏日志，不回滚用户的选择，也不抛出未捕获异常。
 */
type SettingsState = {
  themePreference: ThemePreference;
  aiRunMode: AiRunMode;
  /** 是否已完成启动时的持久化读取。 */
  themeHydrated: boolean;
  hydrate: () => Promise<void>;
  setThemePreference: (preference: ThemePreference) => void;
  reset: () => void;
};

export const useSettingsStore = create<SettingsState>((set) => ({
  themePreference: 'system',
  aiRunMode: 'local_mock',
  themeHydrated: false,

  hydrate: async () => {
    try {
      const repository =
        getProviderRepository() ?? (await initializeProviderRepository());
      const stored = await repository.getThemePreference();
      set({
        themePreference: stored ?? 'system',
        themeHydrated: true,
      });
    } catch (error) {
      logger.warn('Theme preference hydrate failed; using system default', {
        message: error instanceof Error ? error.name : 'unknown',
      });
      set({ themePreference: 'system', themeHydrated: true });
    }
  },

  setThemePreference: (themePreference) => {
    set({ themePreference });
    void persistThemePreference(themePreference);
  },

  reset: () =>
    set({
      themePreference: 'system',
      aiRunMode: 'local_mock',
      themeHydrated: false,
    }),
}));

async function persistThemePreference(preference: ThemePreference): Promise<void> {
  try {
    const repository =
      getProviderRepository() ?? (await initializeProviderRepository());
    await repository.setThemePreference(preference);
  } catch (error) {
    logger.warn('Theme preference persist failed; kept in memory only', {
      message: error instanceof Error ? error.name : 'unknown',
    });
  }
}
