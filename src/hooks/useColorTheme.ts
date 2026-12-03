import { useColorScheme } from 'react-native';
import {
  darkTheme,
  lightTheme,
  type Theme,
  type ThemeColorScheme,
} from '@/constants/theme';
import { useSettingsStore } from '@/stores/settingsStore';
import type { ThemePreference } from '@/types/settings';

/** 兼容旧调用点的命名。 */
export type ColorSchemePreference = ThemePreference;

/**
 * 解析主题。显式偏好优先；system 时跟随系统深浅色。
 */
export function resolveTheme(
  preference: ThemePreference,
  systemScheme: ThemeColorScheme | null | undefined,
): Theme {
  const colorScheme: ThemeColorScheme =
    preference === 'system'
      ? systemScheme === 'dark'
        ? 'dark'
        : 'light'
      : preference;

  return colorScheme === 'dark' ? darkTheme : lightTheme;
}

/**
 * 全应用统一主题入口。传入 preference 时用于纯展示/测试；
 * 否则读取设置页的内存偏好，因此切换主题会实时刷新所有使用该 hook 的组件。
 */
export function useColorTheme(preference?: ThemePreference): Theme {
  const systemScheme = useColorScheme();
  const storedPreference = useSettingsStore((state) => state.themePreference);
  return resolveTheme(preference ?? storedPreference, systemScheme);
}
