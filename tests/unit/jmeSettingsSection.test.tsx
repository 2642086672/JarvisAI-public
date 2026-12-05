import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render, screen, waitFor } from '@testing-library/react-native';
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
  listProviders: jest.fn(async () => []),
  getDefaultProviderId: jest.fn(async () => null),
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
  getDesktopLinkStore: async () => ({
    readLink: async () => null,
    saveLink: async () => undefined,
    deleteLink: async () => undefined,
    hasLink: async () => false,
    readLinkEnabled: async () => false,
    setLinkEnabled: async () => undefined,
  }),
}));

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('expo-router', () => ({
  router: {
    back: jest.fn(),
    canGoBack: () => false,
    navigate: jest.fn(),
    push: jest.fn(),
    replace: jest.fn(),
  },
}));

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

describe('settings JME & desktop link section', () => {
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

  it('renders unified desktop link switch and memory/JKG entries on settings', async () => {
    await render(
      <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
        <SettingsScreen />
      </SafeAreaProvider>,
    );

    expect(screen.getByText('接受服务端连接')).toBeTruthy();
    expect(screen.getByLabelText('允许电脑端连接本机')).toBeTruthy();
    expect(screen.getByText('记忆')).toBeTruthy();
    expect(screen.getByText('知识图谱')).toBeTruthy();
  });

  it('persists JME enabled state and display preference via useJmeStore', async () => {
    await useJmeStore.getState().hydrate();
    await useJmeStore.getState().updateSettings({ enabled: true });

    await waitFor(() => {
      expect(useJmeStore.getState().settings.enabled).toBe(true);
    });
    expect(mockRepo.setJmeSettings).toHaveBeenCalledTimes(1);

    await useJmeStore.getState().updateSettings({ showMemorySources: false });
    await waitFor(() => {
      expect(useJmeStore.getState().settings.showMemorySources).toBe(false);
    });
  });

  it('saving a token writes through SecureStore only', async () => {
    await useJmeStore.getState().saveToken('jme-token-from-test');

    expect(mockTokenStore.saveJmeToken).toHaveBeenCalledWith(
      'jme-token-from-test',
    );
  });
});
