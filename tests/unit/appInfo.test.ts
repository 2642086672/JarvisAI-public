import { describe, expect, it } from '@jest/globals';
import {
  displayValue,
  normalizeSemverSpec,
  resolveAppInfo,
  resolveRuntimeKind,
  type AppInfoSource,
} from '@/services/appInfo';

function source(overrides: Partial<AppInfoSource> = {}): AppInfoSource {
  return {
    expoConfig: {
      name: 'JarvisAI',
      version: '1.2.3',
      sdkVersion: '58.0.0',
      ios: { buildNumber: '42' },
      android: null,
    },
    iosBuildNumber: '42',
    expoGoConfig: null,
    expoVersion: null,
    executionEnvironment: 'standalone',
    appOwnership: null,
    platformOS: 'ios',
    platformVersion: '18.1',
    isDev: false,
    packageVersion: '9.9.9',
    expoDependency: '~58.0.23',
    ...overrides,
  };
}

describe('appInfo', () => {
  it('reads version and build dynamically from the app metadata', () => {
    const info = resolveAppInfo(source());

    expect(info.version).toBe('1.2.3');
    expect(info.buildNumber).toBe('42');
    expect(info.packageVersion).toBe('9.9.9');
    expect(info.expoSdk).toBe('58.0.0');
    expect(info.platformLabel).toBe('iOS');
    expect(info.runtimeKind).toBe('standalone');
  });

  it('reflects a changed version and build instead of a hardcoded value', () => {
    const first = resolveAppInfo(source());
    const second = resolveAppInfo(
      source({
        expoConfig: {
          name: 'JarvisAI',
          version: '2.0.0',
          sdkVersion: '58.0.0',
          ios: { buildNumber: '7' },
          android: null,
        },
        iosBuildNumber: '7',
      }),
    );

    expect(first.version).toBe('1.2.3');
    expect(second.version).toBe('2.0.0');
    expect(first.buildNumber).toBe('42');
    expect(second.buildNumber).toBe('7');
  });

  it('keeps unknown metadata unknown instead of inventing a version', () => {
    const info = resolveAppInfo(
      source({
        expoConfig: null,
        iosBuildNumber: null,
        packageVersion: null,
        expoDependency: null,
      }),
    );

    expect(info.version).toBeNull();
    expect(info.buildNumber).toBeNull();
    expect(info.expoSdk).toBeNull();
    expect(info.packageVersion).toBeNull();
    expect(displayValue(info.version)).toBe('未提供');
  });

  it('distinguishes Expo Go, dev client, standalone and web', () => {
    expect(
      resolveRuntimeKind(
        source({
          executionEnvironment: 'storeClient',
          expoGoConfig: { debuggerHost: 'localhost' },
        }),
      ),
    ).toBe('expo-go');
    expect(
      resolveRuntimeKind(
        source({ executionEnvironment: 'storeClient', expoGoConfig: null }),
      ),
    ).toBe('dev-client');
    expect(resolveRuntimeKind(source({ executionEnvironment: 'bare' }))).toBe(
      'bare',
    );
    expect(resolveRuntimeKind(source({ platformOS: 'web' }))).toBe('web');
  });

  it('falls back to the project Expo dependency when the runtime has no SDK value', () => {
    const info = resolveAppInfo(
      source({
        expoConfig: {
          name: 'JarvisAI',
          version: '1.2.3',
          sdkVersion: null,
          ios: { buildNumber: '42' },
          android: null,
        },
        expoDependency: '~58.0.23',
      }),
    );

    expect(info.expoSdk).toBe('58.0.23');
    expect(info.expoSdkFromDependency).toBe(true);
    expect(normalizeSemverSpec('^58.0.23')).toBe('58.0.23');
  });
});
