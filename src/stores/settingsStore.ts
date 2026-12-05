import { create } from 'zustand';
import type { AiRunMode, ThemePreference } from '@/types/settings';
import { DEFAULT_JAI_SETTINGS, type JaiSettings } from '@/services/jai/types';
import { getProviderRepository, initializeProviderRepository } from '@/services/repositories/providerRepositoryProvider';
import { logger } from '@/utils/logger';

/**
 * 应用设置状态。
 *
 * iOS-REMEDIATION-01 / T03：主题偏好持久化到 app_settings（键 ui.theme_preference）。
 * JAI-01：智能中枢开关与轻量模型偏好持久化到 app_settings（键 ai.jai）。
 */
type SettingsState = {
  themePreference: ThemePreference;
  aiRunMode: AiRunMode;
  /** 是否已完成启动时的持久化读取。 */
  themeHydrated: boolean;
  /** JAI-01：是否启用智能中枢（默认开启）。 */
  jaiEnabled: boolean;
  /** JAI-01：可选轻量推理模型 ID（null = 跟随主力模型）。 */
  jaiFastModelRef: string | null;
  hydrate: () => Promise<void>;
  setThemePreference: (preference: ThemePreference) => void;
  setJaiEnabled: (enabled: boolean) => void;
  setJaiFastModelRef: (modelRef: string | null) => void;
  reset: () => void;
};

export const useSettingsStore = create<SettingsState>((set, get) => ({
  themePreference: 'system',
  aiRunMode: 'local_mock',
  themeHydrated: false,
  jaiEnabled: DEFAULT_JAI_SETTINGS.enabled,
  jaiFastModelRef: DEFAULT_JAI_SETTINGS.fastModelRef,

  hydrate: async () => {
    try {
      const repository =
        getProviderRepository() ?? (await initializeProviderRepository());
      const [storedTheme, storedJai] = await Promise.all([
        repository.getThemePreference(),
        repository.getJaiSettings ? repository.getJaiSettings() : Promise.resolve(DEFAULT_JAI_SETTINGS),
      ]);
      set({
        themePreference: storedTheme ?? 'system',
        themeHydrated: true,
        jaiEnabled: storedJai.enabled,
        jaiFastModelRef: storedJai.fastModelRef,
      });
    } catch (error) {
      logger.warn('Theme preference hydrate failed; using system default', {
        message: error instanceof Error ? error.name : 'unknown',
      });
      set({
        themePreference: 'system',
        themeHydrated: true,
        jaiEnabled: DEFAULT_JAI_SETTINGS.enabled,
        jaiFastModelRef: DEFAULT_JAI_SETTINGS.fastModelRef,
      });
    }
  },

  setThemePreference: (themePreference) => {
    set({ themePreference });
    void persistThemePreference(themePreference);
  },

  setJaiEnabled: (jaiEnabled) => {
    set({ jaiEnabled });
    void persistJaiSettings({
      enabled: jaiEnabled,
      fastModelRef: get().jaiFastModelRef,
    });
  },

  setJaiFastModelRef: (jaiFastModelRef) => {
    const normalized =
      typeof jaiFastModelRef === 'string' && jaiFastModelRef.trim().length > 0
        ? jaiFastModelRef.trim()
        : null;
    set({ jaiFastModelRef: normalized });
    void persistJaiSettings({
      enabled: get().jaiEnabled,
      fastModelRef: normalized,
    });
  },

  reset: () =>
    set({
      themePreference: 'system',
      aiRunMode: 'local_mock',
      themeHydrated: false,
      jaiEnabled: DEFAULT_JAI_SETTINGS.enabled,
      jaiFastModelRef: DEFAULT_JAI_SETTINGS.fastModelRef,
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

async function persistJaiSettings(settings: JaiSettings): Promise<void> {
  try {
    const repository =
      getProviderRepository() ?? (await initializeProviderRepository());
    if (repository.setJaiSettings) {
      await repository.setJaiSettings(settings);
    }
  } catch (error) {
    logger.warn('JAI settings persist failed; kept in memory only', {
      message: error instanceof Error ? error.name : 'unknown',
    });
  }
}
