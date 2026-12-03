import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  setProviderRepository,
} from '@/services/repositories/providerRepositoryProvider';
import type { ProviderRepository } from '@/services/repositories/contracts';
import { useSettingsStore } from '@/stores/settingsStore';

jest.mock('@/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

type ThemeRepo = Pick<ProviderRepository, 'getThemePreference' | 'setThemePreference'>;

function makeRepo(overrides: Partial<ThemeRepo> = {}) {
  const saved: string[] = [];
  const repo = {
    getThemePreference: jest.fn(async () => null),
    setThemePreference: jest.fn(async (value: 'system' | 'light' | 'dark') => {
      saved.push(value);
    }),
    ...overrides,
  } as unknown as ProviderRepository;
  return { repo, saved };
}

describe('theme preference persistence (T03)', () => {
  beforeEach(() => {
    useSettingsStore.getState().reset();
  });

  afterEach(() => {
    setProviderRepository(null);
    useSettingsStore.getState().reset();
  });

  it('restores the last saved theme on hydrate (simulated restart)', async () => {
    const { repo } = makeRepo({
      getThemePreference: jest.fn(async () => 'dark' as const),
    });
    setProviderRepository(repo);

    await useSettingsStore.getState().hydrate();

    const state = useSettingsStore.getState();
    expect(state.themePreference).toBe('dark');
    expect(state.themeHydrated).toBe(true);
  });

  it('falls back to system when nothing is stored', async () => {
    const { repo } = makeRepo({ getThemePreference: jest.fn(async () => null) });
    setProviderRepository(repo);

    await useSettingsStore.getState().hydrate();

    expect(useSettingsStore.getState().themePreference).toBe('system');
    expect(useSettingsStore.getState().themeHydrated).toBe(true);
  });

  it('falls back to system when the read throws, without raising', async () => {
    const { repo } = makeRepo({
      getThemePreference: jest.fn(async () => {
        throw new Error('db unavailable');
      }),
    });
    setProviderRepository(repo);

    await expect(useSettingsStore.getState().hydrate()).resolves.toBeUndefined();

    expect(useSettingsStore.getState().themePreference).toBe('system');
    expect(useSettingsStore.getState().themeHydrated).toBe(true);
  });

  it('persists a user choice to the repository', async () => {
    const { repo, saved } = makeRepo();
    setProviderRepository(repo);

    useSettingsStore.getState().setThemePreference('light');
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(useSettingsStore.getState().themePreference).toBe('light');
    expect(saved).toEqual(['light']);
  });

  it('keeps the in-memory choice when persisting fails', async () => {
    const { repo } = makeRepo({
      setThemePreference: jest.fn(async () => {
        throw new Error('disk full');
      }),
    });
    setProviderRepository(repo);

    useSettingsStore.getState().setThemePreference('dark');
    await new Promise((resolve) => setTimeout(resolve, 0));

    // 写入失败不回滚用户选择，界面仍按选择显示。
    expect(useSettingsStore.getState().themePreference).toBe('dark');
  });

  it('does not change other settings when theme is hydrated', async () => {
    const { repo } = makeRepo({
      getThemePreference: jest.fn(async () => 'light' as const),
    });
    setProviderRepository(repo);

    await useSettingsStore.getState().hydrate();

    expect(useSettingsStore.getState().aiRunMode).toBe('local_mock');
  });
});
