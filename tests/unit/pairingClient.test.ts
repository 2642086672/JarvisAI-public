import { describe, expect, it, jest } from '@jest/globals';
import {
  applyPairingBundle,
  claimPairingBundle,
  normalizeBaseUrl,
  parsePairingUri,
  PAIRING_CODE_LENGTH,
  PairingError,
  type PairingBundle,
} from '@/services/pairing/pairingClient';
import { DEFAULT_JME_SETTINGS, type JmeSettings } from '@/types/jme';

/**
 * DESKTOP-WIN-QR-V1 §3 配对客户端契约测试。
 *
 * 重点是三条红线，而不是 happy path：
 * 1. `parsePairingUri` 绝不接受夹带额外字段或非 http(s) 地址的 URI；
 * 2. `claimPairingBundle` 的错误信息绝不回显服务端原文或令牌；
 * 3. `applyPairingBundle` 只把令牌交给 SecureStore，地址交给 repository。
 */

const CODE = 'A'.repeat(PAIRING_CODE_LENGTH);
const BASE = 'http://192.168.1.23:17890';

function uri(query?: string): string {
  return query ?? `jarvisai://pair?v=1&url=${encodeURIComponent(BASE)}&code=${CODE}`;
}

function jsonResponse(status: number, body: unknown): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as unknown as Response;
}

async function expectPairingError(promise: Promise<unknown>, code: string) {
  const error = await promise.then(
    () => null,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(PairingError);
  expect((error as PairingError).code).toBe(code);
  return error as PairingError;
}

// ------------------------------------------------------------------- parsing

describe('parsePairingUri', () => {
  it('accepts the frozen contract URI', () => {
    const parsed = parsePairingUri(uri());
    expect(parsed).toEqual({ baseUrl: BASE, code: CODE, version: 1 });
  });

  it('ignores surrounding whitespace from a paste', () => {
    expect(parsePairingUri(`  ${uri()}\n`).baseUrl).toBe(BASE);
  });

  it('rejects a foreign scheme or host', () => {
    expect(() => parsePairingUri(`https://pair?v=1&url=${encodeURIComponent(BASE)}&code=${CODE}`)).toThrow(
      PairingError,
    );
    expect(() => parsePairingUri(`jarvisai://other?v=1&url=${encodeURIComponent(BASE)}&code=${CODE}`)).toThrow(
      PairingError,
    );
  });

  it('rejects any extra query key — a token must never hide in the QR', () => {
    for (const extra of ['token=abc', 'jme_token=abc', 'debug=1']) {
      expect(() => parsePairingUri(`${uri()}&${extra}`)).toThrow(PairingError);
    }
  });

  it('rejects a new pairing version instead of guessing', () => {
    const error = (() => {
      try {
        parsePairingUri(`jarvisai://pair?v=2&url=${encodeURIComponent(BASE)}&code=${CODE}`);
        return null;
      } catch (caught) {
        return caught as PairingError;
      }
    })();
    expect(error?.code).toBe('unsupported_version');
  });

  it('rejects a malformed code and a non-http base URL', () => {
    expect(() => parsePairingUri(`jarvisai://pair?v=1&url=${encodeURIComponent(BASE)}&code=short`)).toThrow(
      PairingError,
    );
    expect(() => parsePairingUri(`jarvisai://pair?v=1&url=${encodeURIComponent(BASE)}&code=${CODE}&t=1`)).toThrow(
      PairingError,
    );
    expect(() =>
      parsePairingUri(`jarvisai://pair?v=1&url=${encodeURIComponent('ftp://192.168.1.23:17890')}&code=${CODE}`),
    ).toThrow(PairingError);
  });

  it('normalizes a trailing slash off the base URL', () => {
    const withSlash = `jarvisai://pair?v=1&url=${encodeURIComponent(`${BASE}/`)}&code=${CODE}`;
    expect(parsePairingUri(withSlash).baseUrl).toBe(BASE);
    expect(normalizeBaseUrl(`${BASE}///`)).toBe(BASE);
  });

  it('rejects base URLs that carry a path, credentials or a query', () => {
    for (const bad of [`${BASE}/api`, 'http://u:p@192.168.1.23:17890', `${BASE}?x=1`, 'localhost:17890']) {
      expect(() => normalizeBaseUrl(bad)).toThrow(PairingError);
    }
  });
});

// --------------------------------------------------------------------- claim

describe('claimPairingBundle', () => {
  const parsed = parsePairingUri(uri());

  it('posts the code to the contract path without any bearer token', async () => {
    const calls: Array<{ url: string; init: RequestInit }> = [];
    const fetchImpl = (async (url: string | URL | Request, init?: RequestInit) => {
      calls.push({ url: String(url), init: init ?? {} });
      return jsonResponse(200, {
        version: 1,
        device_name: 'Windows-PC',
        platform: 'win32',
        services: { bridge: { enabled: true, base_url: BASE, token: 'tok-1' } },
      });
    }) as unknown as typeof fetch;
    const bundle = await claimPairingBundle(parsed, { fetchImpl });

    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call?.url).toBe(`${BASE}/api/v1/pairing/claim`);
    expect(call?.init.method).toBe('POST');
    const headers = call?.init.headers as Record<string, string>;
    expect(headers.Authorization).toBeUndefined();
    expect(JSON.parse(String(call?.init.body))).toEqual({
      code: CODE,
      client_name: 'JarvisAI Mobile',
    });
    expect(bundle.services.bridge).toEqual({ enabled: true, baseUrl: BASE, token: 'tok-1' });
  });

  it('drops services that were not enabled or have no address', async () => {
    const bundle = await claimPairingBundle(parsed, {
      fetchImpl: async () =>
        jsonResponse(200, {
          version: 1,
          services: {
            jme: { enabled: true, base_url: 'http://192.168.1.23:8000' },
            jkg: { enabled: false, base_url: 'http://192.168.1.23:8000' },
            bridge: { enabled: true },
          },
        }),
    });
    expect(Object.keys(bundle.services)).toEqual(['jme']);
    expect(bundle.deviceName).toBe('');
    expect(bundle.platform).toBe('');
  });

  it('maps 401/410/429 to distinct codes', async () => {
    const cases: [number, string][] = [
      [401, 'code_invalid'],
      [410, 'code_used'],
      [429, 'locked'],
      [500, 'bad_response'],
    ];
    for (const [status, code] of cases) {
      await expectPairingError(
        claimPairingBundle(parsed, { fetchImpl: async () => jsonResponse(status, { error: { message: 'x' } }) }),
        code,
      );
    }
  });

  it('never echoes the server body, the code, or a token', async () => {
    const leaky = `token=${CODE}&secret=tok-LEAK-0123456789`;
    const error = await expectPairingError(
      claimPairingBundle(parsed, {
        fetchImpl: async () => jsonResponse(410, { error: { message: leaky } }),
      }),
      'code_used',
    );
    expect(error.message).not.toContain(CODE);
    expect(error.message).not.toContain('tok-LEAK');
    expect(error.message).not.toContain('410');
  });

  it('separates unreachable from timeout', async () => {
    await expectPairingError(
      claimPairingBundle(parsed, {
        fetchImpl: async () => {
          throw new TypeError('Network request failed');
        },
      }),
      'unreachable',
    );

    const aborted = Object.assign(new Error('Aborted'), { name: 'AbortError' });
    await expectPairingError(
      claimPairingBundle(parsed, {
        fetchImpl: async () => {
          throw aborted;
        },
      }),
      'timeout',
    );
  });

  it('rejects a response with no usable service', async () => {
    await expectPairingError(
      claimPairingBundle(parsed, {
        fetchImpl: async () => jsonResponse(200, { version: 1, services: {} }),
      }),
      'nothing_to_apply',
    );
  });
});

// --------------------------------------------------------------------- apply

describe('applyPairingBundle', () => {
  const bundle: PairingBundle = {
    version: 1,
    deviceName: 'Windows-PC',
    platform: 'win32',
    services: {
      jme: { enabled: true, baseUrl: 'http://192.168.1.23:8000', token: 'jme-tok-SECRET' },
      jkg: { enabled: true, baseUrl: 'http://192.168.1.23:8000' },
      bridge: { enabled: true, baseUrl: BASE, token: 'bridge-tok-SECRET', nodeId: 'n1' },
    },
  };

  /** Recording doubles; explicit parameter lists so `toHaveBeenCalledWith` type-checks. */
  function doubles() {
    // A complete JmeSettings object: pairing spreads it, so a partial fake would let a
    // real bug (clobbering timeoutMs / extractionMode) pass silently.
    const jmeSettings: JmeSettings = {
      ...DEFAULT_JME_SETTINGS,
      enabled: false,
      baseUrl: 'http://127.0.0.1:8777',
    };
    const repository = {
      getJmeSettings: jest.fn(async () => jmeSettings),
      setJmeSettings: jest.fn(async (_settings: JmeSettings) => undefined),
      setPcBridgeConfig: jest.fn(async (_config: { baseUrl: string }) => undefined),
    };
    const savedJme: string[] = [];
    const savedBridge: string[] = [];
    const jmeTokenStore = { saveJmeToken: jest.fn(async (token: string) => void savedJme.push(token)) };
    const pcBridgeTokenStore = {
      savePcBridgeToken: jest.fn(async (token: string) => void savedBridge.push(token)),
    };
    return { repository, jmeTokenStore, pcBridgeTokenStore, savedJme, savedBridge, jmeSettings };
  }

  it('writes addresses to the repository and tokens to SecureStore only', async () => {
    const { repository, jmeTokenStore, pcBridgeTokenStore, savedJme, savedBridge, jmeSettings } =
      doubles();

    const result = await applyPairingBundle(bundle, { repository, jmeTokenStore, pcBridgeTokenStore });

    expect(repository.setJmeSettings).toHaveBeenCalledWith({
      ...jmeSettings,
      enabled: true,
      baseUrl: 'http://192.168.1.23:8000',
    });
    expect(repository.setPcBridgeConfig).toHaveBeenCalledWith({ baseUrl: BASE });
    expect(savedJme).toEqual(['jme-tok-SECRET']);
    expect(savedBridge).toEqual(['bridge-tok-SECRET']);
    expect(result.applied).toEqual(['jme', 'jkg', 'bridge']);
    expect(result.deviceName).toBe('Windows-PC');
    expect(result.platform).toBe('win32');
    // The result is rendered in the UI, so it must never carry a token.
    expect(JSON.stringify(result)).not.toContain('SECRET');
  });

  it('never passes a token to the repository', async () => {
    const { repository, jmeTokenStore, pcBridgeTokenStore } = doubles();

    await applyPairingBundle(bundle, { repository, jmeTokenStore, pcBridgeTokenStore });

    const persisted = JSON.stringify([
      repository.setJmeSettings.mock.calls,
      repository.setPcBridgeConfig.mock.calls,
    ]);
    expect(persisted).not.toContain('SECRET');
  });

  it('inherits JME connection info when only JKG was ticked', async () => {
    const { repository, jmeTokenStore, pcBridgeTokenStore } = doubles();

    const result = await applyPairingBundle(
      {
        version: 1,
        deviceName: 'PC',
        platform: 'win32',
        services: { jkg: { enabled: true, baseUrl: 'http://192.168.1.23:8000', token: 'jkg-tok' } },
      },
      { repository, jmeTokenStore, pcBridgeTokenStore },
    );

    expect(repository.setJmeSettings).toHaveBeenCalledWith(
      expect.objectContaining({ enabled: true, baseUrl: 'http://192.168.1.23:8000' }),
    );
    expect(repository.setPcBridgeConfig).not.toHaveBeenCalled();
    // JKG reuses the JME process and token; a second copy would just drift.
    expect(jmeTokenStore.saveJmeToken).toHaveBeenCalledWith('jkg-tok');
    expect(result.applied).toEqual(['jme', 'jkg']);
    expect(result.healthUrl).toBe('http://192.168.1.23:8000');
  });

  it('refuses a bundle with nothing to apply', async () => {
    const { repository, jmeTokenStore, pcBridgeTokenStore } = doubles();
    await expectPairingError(
      applyPairingBundle(
        { version: 1, deviceName: '', platform: '', services: {} },
        { repository, jmeTokenStore, pcBridgeTokenStore },
      ),
      'nothing_to_apply',
    );
  });

  it('reports a storage failure without leaking the token', async () => {
    const { jmeTokenStore, pcBridgeTokenStore } = doubles();
    const error = await expectPairingError(
      applyPairingBundle(bundle, {
        repository: {
          getJmeSettings: async () => ({ ...DEFAULT_JME_SETTINGS, baseUrl: '' }),
          setJmeSettings: async () => {
            throw new Error('keyring rejected jme-tok-SECRET');
          },
          setPcBridgeConfig: async () => undefined,
        },
        jmeTokenStore,
        pcBridgeTokenStore,
      }),
      'storage_failed',
    );
    expect(error.message).not.toContain('SECRET');
  });

  it('rejects a bridge address that is not a bare http(s) origin', async () => {
    const { repository, jmeTokenStore, pcBridgeTokenStore } = doubles();
    await expectPairingError(
      applyPairingBundle(
        {
          version: 1,
          deviceName: '',
          platform: 'win32',
          services: { bridge: { enabled: true, baseUrl: 'ftp://192.168.1.23:17890' } },
        },
        { repository, jmeTokenStore, pcBridgeTokenStore },
      ),
      'invalid_uri',
    );
    expect(repository.setPcBridgeConfig).not.toHaveBeenCalled();
  });
});
