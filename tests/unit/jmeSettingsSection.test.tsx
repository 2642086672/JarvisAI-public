import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import SettingsScreen from '../../app/(tabs)/settings';
import { useJmeStore } from '@/stores/jmeStore';
import { setJmeRuntime } from '@/services/jme/jmeProvider';

const mockRepo = {
  getJmeSettings: jest.fn(async () => ({
    enabled: false,
    memorySearchEnabled: true,
    autoExtractionEnabled: false,
    baseUrl: 'http://127.0.0.1:8777',
    timeoutMs: 8000,
    maxResults: 6,
    maxContextChars: 2400,
    extractionMode: 'local',
    minExtractLength: 20,
  })),
  setJmeSettings: jest.fn(async () => undefined),
};

const mockTokenStore = {
  saveJmeToken: jest.fn() as jest.Mock,
  readJmeToken: jest.fn(async () => null),
  deleteJmeToken: jest.fn(async () => undefined),
  hasJmeToken: jest.fn(async () => false),
};

jest.mock('@/services/repositories/providerRepositoryProvider', () => ({
  getProviderRepository: () => mockRepo,
  initializeProviderRepository: async () => mockRepo,
}));

jest.mock('@/services/security/apiKeyStore', () => ({
  getJmeTokenStore: async () => mockTokenStore,
  JME_TOKEN_STORAGE_KEY: 'jarvisai.jme.token',
}));

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    canGoBack: () => false,
    push: jest.fn(),
    replace: jest.fn(),
  },
}));

const fireSwitchValueChange = fireEvent as unknown as (
  element: unknown,
  event: string,
  payload?: unknown,
) => void;

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

/**
 * V2-UNIFIED：默认界面上只留「接受服务端连接」一个开关，旧的 JME / PC Bridge /
 * 扫码配对入口都收进「高级连接」。所以凡是要断言那些控件的用例，必须先把折
 * 叠区展开 —— 这是产品有意的分层，不是控件消失。
 */
async function expandAdvanced(): Promise<void> {
  await fireEvent.press(screen.getByText('手动配置连接'));
}

describe('settings JME section', () => {
  beforeEach(() => {
    useJmeStore.getState().reset();
    setJmeRuntime(null);
    mockRepo.getJmeSettings.mockClear();
    mockRepo.setJmeSettings.mockClear();
    mockTokenStore.saveJmeToken.mockClear();
  });

  afterEach(() => {
    cleanup();
    useJmeStore.getState().reset();
    setJmeRuntime(null);
  });

  it('renders JME toggles and management entries', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <SettingsScreen />
      </SafeAreaProvider>,
    );
    await expandAdvanced();

    expect(screen.getByText('长期记忆 · JME')).toBeTruthy();
    expect(screen.getByText('启用 JME')).toBeTruthy();
    expect(screen.getByText('聊天前检索记忆')).toBeTruthy();
    expect(screen.getByText('显示本次使用的记忆')).toBeTruthy();
    expect(screen.getByText('聊天后自动提取')).toBeTruthy();
    expect(screen.getByText('候选审批')).toBeTruthy();
    expect(screen.getByText('记忆管理')).toBeTruthy();
    expect(screen.getByLabelText('JME 服务地址')).toBeTruthy();
    expect(screen.getByLabelText('JME API Token')).toBeTruthy();
  });

  it('toggling 启用 JME persists settings and rebuilds the runtime', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <SettingsScreen />
      </SafeAreaProvider>,
    );
    await expandAdvanced();

    const enabledSwitch = screen.getByLabelText('启用 JME');
    fireSwitchValueChange(enabledSwitch, 'valueChange', true);

    await waitFor(() => {
      expect(useJmeStore.getState().settings.enabled).toBe(true);
    });
    expect(mockRepo.setJmeSettings).toHaveBeenCalledTimes(1);
  });

  it('saving a token writes through SecureStore only', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <SettingsScreen />
      </SafeAreaProvider>,
    );
    await expandAdvanced();

    await fireEvent.changeText(
      screen.getByLabelText('JME API Token'),
      'jme-token-from-test',
    );
    await fireEvent.press(screen.getByText('保存 Token'));

    await waitFor(() => {
      expect(mockTokenStore.saveJmeToken).toHaveBeenCalledWith(
        'jme-token-from-test',
      );
    });
  });

  it('toggling 显示本次使用的记忆 persists the display preference', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <SettingsScreen />
      </SafeAreaProvider>,
    );
    await expandAdvanced();

    const enabledSwitch = screen.getByLabelText('启用 JME');
    fireSwitchValueChange(enabledSwitch, 'valueChange', true);
    await waitFor(() => {
      expect(useJmeStore.getState().settings.enabled).toBe(true);
    });

    const sourcesSwitch = screen.getByLabelText('显示本次使用的记忆');
    fireSwitchValueChange(sourcesSwitch, 'valueChange', false);

    await waitFor(() => {
      expect(useJmeStore.getState().settings.showMemorySources).toBe(false);
    });
  });
});