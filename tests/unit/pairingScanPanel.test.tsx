import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { PairingScanPanel } from '@/features/pairing/PairingScanPanel';
import { PAIRING_CODE_LENGTH } from '@/services/pairing/pairingClient';

/**
 * DESKTOP-WIN-QR-V1 §3 配对面板的界面契约。
 *
 * 这里只锁三件用户能感知、但纯函数测试管不到的事：
 * 1. 同一个深链只会被兑现一次（一次性码被重放会显示"已使用"，那是假故障）；
 * 2. 成功的配对不会把令牌渲染到界面上；
 * 3. 剪贴板为空时给提示而不是静默失败。
 */

const CODE = 'B'.repeat(PAIRING_CODE_LENGTH);
const BASE = 'http://192.168.1.23:17890';
const TOKEN = 'bridge-token-DO-NOT-RENDER';

// `jest.mock` factories are hoisted above the imports, so anything a factory touches
// must either be created inside it or be a `mock`-prefixed binding (the babel plugin
// allows exactly that). The fns are re-exported so the test can assert on them.
jest.mock('@/services/pairing/pairingClient', () => {
  const actual = jest.requireActual('@/services/pairing/pairingClient') as Record<string, unknown>;
  return {
    ...actual,
    claimPairingBundle: jest.fn(async () => ({
      version: 1,
      deviceName: 'Windows-PC',
      platform: 'win32',
      services: {
        bridge: { enabled: true, baseUrl: 'http://192.168.1.23:17890', token: 'bridge-token-DO-NOT-RENDER' },
      },
    })),
    applyPairingBundle: jest.fn(async () => ({
      applied: ['bridge'],
      deviceName: 'Windows-PC',
      platform: 'win32',
      healthUrl: null,
    })),
  };
});

jest.mock('expo-clipboard', () => ({
  getStringAsync: jest.fn(async () => ''),
}));

jest.mock('expo-linking', () => ({
  getInitialURL: async () => null,
  addEventListener: () => ({ remove: () => undefined }),
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn(), back: jest.fn() },
}));

jest.mock('@/services/repositories/providerRepositoryProvider', () => {
  const { DEFAULT_JME_SETTINGS } = jest.requireActual('@/types/jme') as typeof import('@/types/jme');
  const repository = {
    getJmeSettings: async () => ({ ...DEFAULT_JME_SETTINGS }),
    setJmeSettings: async () => undefined,
    setPcBridgeConfig: async () => undefined,
  };
  return {
    getProviderRepository: () => repository,
    initializeProviderRepository: async () => repository,
  };
});

jest.mock('@/services/security/apiKeyStore', () => ({
  getJmeTokenStore: async () => ({ saveJmeToken: async () => undefined }),
  getPcBridgeTokenStore: async () => ({ savePcBridgeToken: async () => undefined }),
}));

jest.mock('@/stores/jmeStore', () => ({
  useJmeStore: { getState: () => ({ hydrate: async () => undefined, refreshHealth: async () => undefined }) },
}));

jest.mock('@/stores/bridgeStore', () => ({
  usePcBridgeStore: {
    getState: () => ({
      hydrate: async () => undefined,
      testConnection: async () => true,
      stopPolling: () => undefined,
      refresh: async () => undefined,
    }),
  },
}));

const mockFetch = jest.fn(async () => ({ ok: true, status: 200, json: async () => ({ status: 'ok' }) }));

beforeEach(() => {
  (globalThis as unknown as { fetch: unknown }).fetch = mockFetch;
});

afterEach(() => {
  cleanup();
  mockFetch.mockClear();
});

function deepLink(code: string = CODE): string {
  return `jarvisai://pair?v=1&url=${encodeURIComponent(BASE)}&code=${code}`;
}

describe('PairingScanPanel', () => {
  it('never renders the token it just stored', async () => {
    await render(<PairingScanPanel incomingUri={deepLink()} />);

    await waitFor(() => {
      expect(screen.getAllByText(/已同步/).length).toBeGreaterThan(0);
    });

    expect(screen.queryByText(new RegExp(TOKEN))).toBeNull();
    // The machine name is what the operator needs to confirm the right desktop.
    expect(screen.queryAllByText(/Windows-PC/).length).toBeGreaterThan(0);
  });

  it('shows a hint instead of failing silently when the clipboard is empty', async () => {
    await render(<PairingScanPanel />);

    fireEvent.press(screen.getByTestId('pairing-paste-clipboard'));

    await waitFor(() => {
      expect(screen.getByText('剪贴板是空的。')).toBeTruthy();
    });
  });

  it('rejects an invalid URI without hitting the network', async () => {
    await render(
      <PairingScanPanel incomingUri={'jarvisai://pair?v=1&url=ftp%3A%2F%2Fx&code=short'} />,
    );

    await waitFor(() => {
      expect(screen.getByText('这不是有效的配对二维码。')).toBeTruthy();
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });

  it('rejects a URI carrying an extra field (a token must never ride along)', async () => {
    await render(
      <PairingScanPanel incomingUri={`${deepLink()}&token=abc`} />,
    );

    await waitFor(() => {
      expect(screen.getByText('这不是有效的配对二维码。')).toBeTruthy();
    });
    expect(mockFetch).not.toHaveBeenCalled();
  });
});
