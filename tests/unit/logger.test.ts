import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { logger } from '@/utils/logger';

describe('logger', () => {
  afterEach(() => {
    jest.restoreAllMocks();
  });

  it('redacts credentials before writing logs', () => {
    const infoSpy = jest
      .spyOn(console, 'info')
      .mockImplementation(() => undefined);

    logger.info('provider key sk-test-1234567890abcdef');

    const output = infoSpy.mock.calls.flat().join(' ');
    expect(output).toContain('sk-***');
    expect(output).not.toContain('sk-test-1234567890abcdef');
  });

  it('redacts sensitive fields in nested metadata and arrays', () => {
    const warnSpy = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);

    logger.warn('provider config', {
      apiKey: 'test-api-key-value',
      providerApiKey: 'test-provider-api-key',
      nested: {
        access_token: 'test-access-token',
        customSecret: 'test-custom-secret',
      },
      list: [
        { password: 'test-password' },
        'Bearer test-token-1234567890',
      ],
      safe: 'visible',
    });

    const output = warnSpy.mock.calls.flat().join(' ');
    expect(output).toContain('[REDACTED]');
    expect(output).toContain('visible');
    expect(output).not.toContain('test-api-key-value');
    expect(output).not.toContain('test-provider-api-key');
    expect(output).not.toContain('test-access-token');
    expect(output).not.toContain('test-custom-secret');
    expect(output).not.toContain('test-password');
    expect(output).not.toContain('Bearer test-token-1234567890');
  });

  it('does not throw or leak secrets for circular metadata', () => {
    const warnSpy = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const circular: Record<string, unknown> = {
      apiKey: 'test-circular-key',
    };
    circular.self = circular;

    expect(() => logger.warn('circular metadata', circular)).not.toThrow();

    const output = warnSpy.mock.calls.flat().join(' ');
    expect(output).toContain('[Circular]');
    expect(output).not.toContain('test-circular-key');
  });

  it('sanitizes Error objects', () => {
    const errorSpy = jest
      .spyOn(console, 'error')
      .mockImplementation(() => undefined);

    logger.error(
      'request failed',
      new Error('failed with sk-test-1234567890abcdef'),
    );

    const output = errorSpy.mock.calls.flat().join(' ');
    expect(output).toContain('sk-***');
    expect(output).not.toContain('sk-test-1234567890abcdef');
  });

  it('does not leak data when metadata access throws', () => {
    const warnSpy = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const broken: Record<string, unknown> = {};
    Object.defineProperty(broken, 'payload', {
      enumerable: true,
      get() {
        throw new Error('getter failed with test-secret');
      },
    });

    expect(() => logger.warn('broken metadata', broken)).not.toThrow();

    const output = warnSpy.mock.calls.flat().join(' ');
    expect(output).toContain('[Unserializable]');
    expect(output).not.toContain('getter failed');
  });

  it('does not throw or leak data when metadata is an exceptional Proxy', () => {
    const warnSpy = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const proxies: object[] = [
      new Proxy(
        { apiKey: 'test-getPrototypeOf-secret' },
        {
          getPrototypeOf() {
            throw new Error('getPrototypeOf test-getPrototypeOf-secret');
          },
        },
      ),
      new Proxy(
        { apiKey: 'test-ownKeys-secret' },
        {
          ownKeys() {
            throw new Error('ownKeys test-ownKeys-secret');
          },
        },
      ),
      new Proxy(
        { apiKey: 'test-descriptor-secret' },
        {
          getOwnPropertyDescriptor() {
            throw new Error('descriptor test-descriptor-secret');
          },
        },
      ),
      new Proxy(
        { safe: 'test-get-secret' },
        {
          get(target, property, receiver) {
            if (property === 'safe') {
              throw new Error('get test-get-secret');
            }
            return Reflect.get(target, property, receiver);
          },
        },
      ),
    ];

    for (const [index, proxy] of proxies.entries()) {
      expect(() => logger.warn(`proxy ${index}`, proxy)).not.toThrow();
    }

    const output = warnSpy.mock.calls.flat().join(' ');
    expect(output.match(/\[Unserializable\]/g)).toHaveLength(proxies.length);
    expect(output).not.toContain('test-getPrototypeOf-secret');
    expect(output).not.toContain('test-ownKeys-secret');
    expect(output).not.toContain('test-descriptor-secret');
    expect(output).not.toContain('test-get-secret');
  });

  it('does not throw or leak original metadata when JSON serialization fails', () => {
    const warnSpy = jest
      .spyOn(console, 'warn')
      .mockImplementation(() => undefined);
    const stringifySpy = jest
      .spyOn(JSON, 'stringify')
      .mockImplementation(() => {
        throw new Error('serialization failed test-serialization-secret');
      });

    expect(() =>
      logger.warn('serialization failure', {
        safe: 'test-serialization-secret',
      }),
    ).not.toThrow();
    stringifySpy.mockRestore();

    const output = warnSpy.mock.calls.flat().join(' ');
    expect(output).toContain('[Unserializable]');
    expect(output).not.toContain('test-serialization-secret');
  });

  it('stays silent when __DEV__ is false', () => {
    const globalWithDev = globalThis as typeof globalThis & {
      __DEV__?: boolean;
    };
    const originalDev = globalWithDev.__DEV__;
    const infoSpy = jest
      .spyOn(console, 'info')
      .mockImplementation(() => undefined);

    try {
      globalWithDev.__DEV__ = false;
      logger.info('should not be logged');
      expect(infoSpy).not.toHaveBeenCalled();
    } finally {
      globalWithDev.__DEV__ = originalDev;
    }
  });
});
