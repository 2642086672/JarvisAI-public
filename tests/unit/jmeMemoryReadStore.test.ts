import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { JmeClientError } from '@/services/jme/jmeClient';
import type { JmeRuntime } from '@/services/jme/jmeProvider';

const mockInitialize = jest.fn<() => Promise<unknown>>();

jest.mock('@/services/jme/jmeProvider', () => ({
  initializeJmeRuntime: () => mockInitialize(),
}));

jest.mock('@/utils/logger', () => ({
  logger: { warn: jest.fn(), info: jest.fn(), debug: jest.fn(), error: jest.fn() },
}));

import { useJmeMemoryReadStore } from '@/stores/jmeMemoryReadStore';

type Calls = { listMemories: number; other: string[] };

function makeRuntime(options: {
  enabled?: boolean;
  token?: string | null;
  listImpl?: () => Promise<unknown>;
}): { runtime: JmeRuntime; calls: Calls } {
  const calls: Calls = { listMemories: 0, other: [] };
  const client = {
    listMemories: jest.fn(async () => {
      calls.listMemories += 1;
      if (options.listImpl) {
        return options.listImpl();
      }
      return {
        data: [
          {
            id: 'm1',
            memory_type: 'SEMANTIC',
            content: '真实记忆',
            status: 'ACTIVE',
            importance: 5,
            confidence: 0.9,
            created_at: '2026-11-16T02:00:00Z',
          },
        ],
        total: 1,
      };
    }),
  };
  const runtime = {
    client,
    tokenStore: {
      readJmeToken: jest.fn(async () =>
        options.token === undefined ? 'tok' : options.token,
      ),
    },
    getSettings: jest.fn(async () => ({
      enabled: options.enabled ?? true,
    })),
  } as unknown as JmeRuntime;
  return { runtime, calls };
}

describe('jmeMemoryReadStore', () => {
  beforeEach(() => {
    mockInitialize.mockReset();
    useJmeMemoryReadStore.getState().reset();
  });

  afterEach(() => {
    useJmeMemoryReadStore.getState().reset();
  });

  it('reports disabled without calling JME when JME is off', async () => {
    const { runtime, calls } = makeRuntime({ enabled: false });
    mockInitialize.mockResolvedValue(runtime);

    await useJmeMemoryReadStore.getState().load();

    expect(useJmeMemoryReadStore.getState().status).toBe('disabled');
    expect(calls.listMemories).toBe(0);
  });

  it('reports missing token without calling JME', async () => {
    const { runtime, calls } = makeRuntime({ token: null });
    mockInitialize.mockResolvedValue(runtime);

    await useJmeMemoryReadStore.getState().load();

    expect(useJmeMemoryReadStore.getState().status).toBe('missing_token');
    expect(calls.listMemories).toBe(0);
  });

  it('loads real ACTIVE memories and maps fields', async () => {
    const { runtime, calls } = makeRuntime({});
    mockInitialize.mockResolvedValue(runtime);

    await useJmeMemoryReadStore.getState().load();

    const state = useJmeMemoryReadStore.getState();
    expect(state.status).toBe('ready');
    expect(state.total).toBe(1);
    expect(state.items[0]).toMatchObject({
      id: 'm1',
      content: '真实记忆',
      memoryType: 'SEMANTIC',
    });
    expect(calls.listMemories).toBe(1);
  });

  it.each([
    ['unauthorized', 'unauthorized'],
    ['timeout', 'timeout'],
    ['network', 'unavailable'],
    ['server', 'failed'],
    ['forbidden', 'failed'],
  ] as const)('maps JmeClientError %s to status %s', async (code, expected) => {
    const { runtime } = makeRuntime({
      listImpl: async () => {
        throw new JmeClientError('x', code);
      },
    });
    mockInitialize.mockResolvedValue(runtime);

    await useJmeMemoryReadStore.getState().load();

    const state = useJmeMemoryReadStore.getState();
    expect(state.status).toBe(expected);
    expect(state.items).toEqual([]);
    expect(state.total).toBe(0);
  });

  it('does not expose raw error text from unknown failures', async () => {
    const { runtime } = makeRuntime({
      listImpl: async () => {
        throw new Error('secret token leaked here');
      },
    });
    mockInitialize.mockResolvedValue(runtime);

    await useJmeMemoryReadStore.getState().load();

    const state = useJmeMemoryReadStore.getState();
    expect(state.status).toBe('failed');
    expect(state.errorMessage).not.toContain('secret');
  });

  it('exposes only read-level actions (no write surface)', () => {
    const keys = Object.keys(useJmeMemoryReadStore.getState());
    expect(keys.some((key) => /create|update|delete|approve|reject|archive|restore/i.test(key))).toBe(false);
  });
});
