import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import SettingsScreen from '../../app/(tabs)/settings';
import { getAppInfo } from '@/services/appInfo';
import { useSettingsStore } from '@/stores/settingsStore';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

const mockPush = jest.fn();

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    canGoBack: () => false,
    get push() {
      return mockPush;
    },
    replace: jest.fn(),
  },
}));
const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

describe('settings screen', () => {
  beforeEach(() => {
    useSettingsStore.getState().reset();
    mockPush.mockClear();
  });

  afterEach(() => {
    cleanup();
    useSettingsStore.getState().reset();
  });

  it('shows the real local status and switches the theme preference', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <SettingsScreen />
      </SafeAreaProvider>,
    );

    // 头部状态卡：真实本地状态，未知显示「未检测 / 未设置」。
    expect(screen.getByTestId('settings-status-header')).toBeTruthy();
    expect(screen.getByText('本地优先状态')).toBeTruthy();
    expect(screen.getByText('当前人格')).toBeTruthy();
    expect(screen.getByText('JME')).toBeTruthy();
    expect(screen.getByText('JKG')).toBeTruthy();
    expect(screen.getByText('默认模型')).toBeTruthy();
    expect(screen.getAllByText('未设置').length).toBeGreaterThan(0);

    // 不提供任何假入口 / 假账号。
    expect(screen.queryByText('账户与安全')).toBeNull();
    expect(screen.queryByText('退出登录')).toBeNull();
    expect(screen.queryByText('user_001')).toBeNull();
    expect(screen.queryByText('ID: user_001')).toBeNull();

    // 只承接真实存在的分组。
    expect(screen.getByText('外观')).toBeTruthy();
    expect(screen.getByText('隐私与数据')).toBeTruthy();
    expect(screen.getByText('关于')).toBeTruthy();

    await fireEvent.press(screen.getByText('深色'));
    expect(useSettingsStore.getState().themePreference).toBe('dark');

    await fireEvent.press(screen.getByText('浅色'));
    expect(useSettingsStore.getState().themePreference).toBe('light');

    await fireEvent.press(screen.getByText('跟随系统'));
    expect(useSettingsStore.getState().themePreference).toBe('system');
  });

  it('opens the real about and licenses pages and shows metadata-derived version', async () => {
    const appInfo = getAppInfo();
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <SettingsScreen />
      </SafeAreaProvider>,
    );

    // 版本号来自真实安装包元数据；取不到时不显示，不写死。
    if (appInfo.version !== null) {
      expect(screen.getAllByText(appInfo.version).length).toBeGreaterThan(0);
    }

    await fireEvent.press(screen.getByText('关于 JarvisAI'));
    expect(mockPush).toHaveBeenCalledWith('/about');

    await fireEvent.press(screen.getByText('开源许可'));
    expect(mockPush).toHaveBeenCalledWith('/licenses');
  });
});
