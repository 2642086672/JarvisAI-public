import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { DiscoveryRuntime, setDiscoveryRuntimeForTests } from '@/services/pairing/discoveryRuntime';
import type { Beacon, DeviceCredential, PollResult } from '@/services/pairing/lanDiscovery';
import {
  getDesktopLinkStore,
  setDesktopLinkStore,
  type DesktopLink,
} from '@/services/security/apiKeyStore';

/**
 * V2-UNIFIED 模块 C（手机端）：一个开关背后的状态机。
 *
 * 这一层没有 UI，所以它必须自己守住四件事 —— 它们在真机上出错时，用户只会看到
 * 「打开开关没反应」，而没有任何线索：
 *
 * 1. **关掉开关后，在途的轮询不得再改状态**，否则界面会在用户关掉之后又跳回
 *    「等待配对」；
 * 2. **通道失效要重新报到**，而不是在一个死掉的 watch 通道上空转；
 * 3. **`watch_token` 不落盘**，配对记录里也只有设备令牌；
 * 4. **拒绝是真实答案**：用户点拒绝也要回传电脑端，不能让那边干等 120 秒。
 */

const BEACON: Beacon = {
  baseUrl: 'http://192.168.1.23:7890',
  deviceName: '桌面主机',
  platform: 'windows',
  platformLabel: 'Windows',
  nodeId: 'node-1',
  port: 7890,
  version: '0.2.0',
  lanEnabled: true,
  challengeTtl: 120,
  features: ['discovery', 'projects'],
};

/** 内存版 SecureStore：断言「存了什么」比断言「调用了什么」更有价值。 */
function memoryStore(): {
  store: ReturnType<typeof getDesktopLinkStore> extends Promise<infer T> ? T : never;
  items: Map<string, string>;
} {
  const items = new Map<string, string>();
  const store = {
    readLink: async (): Promise<DesktopLink | null> => {
      const raw = items.get('jarvisai.desktop.link');
      return raw === undefined ? null : (JSON.parse(raw) as DesktopLink);
    },
    saveLink: async (link: DesktopLink): Promise<void> => {
      items.set('jarvisai.desktop.link', JSON.stringify(link));
    },
    clearLink: async (): Promise<void> => {
      items.delete('jarvisai.desktop.link');
    },
    ensurePhoneId: async (generate: () => string): Promise<string> => {
      const existing = items.get('jarvisai.phone.id');
      if (existing !== undefined) return existing;
      const created = generate();
      items.set('jarvisai.phone.id', created);
      return created;
    },
  };
  return { store: store as never, items };
}

const ANNOUNCED = {
  phoneId: 'phone-1',
  watchToken: 'watch-secret-token',
  deviceName: '桌面主机',
  platform: 'windows',
  platformLabel: 'Windows',
  presenceTtl: 45,
  pollTimeout: 20,
  manualIpHint: false,
  serverTime: '2026-12-03T10:00:00Z',
};

function challengePoll(): PollResult {
  return {
    events: [
      {
        seq: 1,
        type: 'pairing_request',
        at: '2026-12-03T10:00:01Z',
        data: { pair_id: 'pair-1', code: '482-910', expires_in: 120 },
      },
    ],
    cursor: 1,
    gap: false,
    challenge: { pairId: 'pair-1', code: '482-910', expiresIn: 120 },
    cancelled: null,
  };
}

const EMPTY_POLL: PollResult = {
  events: [],
  cursor: 0,
  gap: false,
  challenge: null,
  cancelled: null,
};

const APPROVED: DeviceCredential = {
  deviceId: 'device-1',
  phoneId: 'phone-1',
  name: '桌面主机',
  os: 'Windows',
  token: 'jvd_device_token',
  approved: true,
};

type Harness = {
  runtime: DiscoveryRuntime;
  items: Map<string, string>;
  polls: () => number;
  responses: () => { decision: string; code: string }[];
  leaves: () => number;
};

function harness(options: {
  challengeAfterPolls?: number;
  respond?: () => Promise<DeviceCredential>;
  beaconMissing?: boolean;
} = {}): Harness {
  const { store, items } = memoryStore();
  setDesktopLinkStore(store as never);
  let pollCount = 0;
  const responses: { decision: string; code: string }[] = [];
  let leaveCount = 0;
  const runtime = new DiscoveryRuntime({
    scan: async () => ({
      desktops: options.beaconMissing === true ? [] : [BEACON],
      desktop: options.beaconMissing === true ? null : BEACON,
      tunedTo: null,
      prefix: '192.168.1',
    }),
    announceImpl: async () => ANNOUNCED,
    poll: async () => {
      pollCount += 1;
      const threshold = options.challengeAfterPolls ?? 1;
      return pollCount >= threshold ? challengePoll() : EMPTY_POLL;
    },
    respondImpl: async (_baseUrl, input) => {
      responses.push({ decision: input.decision, code: input.code });
      return options.respond === undefined ? APPROVED : options.respond();
    },
    leaveImpl: async () => {
      leaveCount += 1;
    },
    newPhoneId: () => 'phone-1',
    appVersion: '2.0.1',
    pollSeconds: 1,
    pollGapMs: 0,
  });
  setDiscoveryRuntimeForTests(runtime);
  return {
    runtime,
    items,
    polls: () => pollCount,
    responses: () => responses,
    leaves: () => leaveCount,
  };
}

async function waitFor(predicate: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  throw new Error('condition not met in time');
}

describe('discovery runtime', () => {
  let teardown: (() => Promise<void>) | null = null;

  beforeEach(() => {
    setDiscoveryRuntimeForTests(null);
  });

  afterEach(async () => {
    if (teardown !== null) {
      await teardown();
      teardown = null;
    }
    setDiscoveryRuntimeForTests(null);
    setDesktopLinkStore(null);
  });

  it('scans, announces, then surfaces the pushed code without auto-approving', async () => {
    const h = harness();
    teardown = async () => {
      await h.runtime.stop();
    };
    await h.runtime.start();
    await waitFor(() => h.runtime.getStatus().challenge !== null);
    const status = h.runtime.getStatus();
    expect(status.phase).toBe('pairing');
    expect(status.challenge?.code).toBe('482-910');
    expect(status.challenge?.pairId).toBe('pair-1');
    // Nothing was sent on the user's behalf: the whole point of the prompt is that a
    // human compares two screens.
    expect(h.responses()).toHaveLength(0);
  });

  it('persists only the device link, never the watch token', async () => {
    const h = harness();
    teardown = async () => {
      await h.runtime.stop();
    };
    await h.runtime.start();
    await waitFor(() => h.runtime.getStatus().challenge !== null);
    const result = await h.runtime.answer('approve', '482-910');
    expect(result.approved).toBe(true);

    const dump = JSON.stringify([...h.items.entries()]);
    expect(dump).toContain('jvd_device_token');
    expect(dump).not.toContain(ANNOUNCED.watchToken);
    const link = JSON.parse(h.items.get('jarvisai.desktop.link') ?? '{}') as DesktopLink;
    expect(link).toMatchObject({
      baseUrl: BEACON.baseUrl,
      deviceId: 'device-1',
      deviceToken: 'jvd_device_token',
      deviceName: '桌面主机',
    });
    expect(h.runtime.getStatus().phase).toBe('connected');
    // The phone id must survive unpairing, so the desktop recognises this handset.
    expect(h.items.get('jarvisai.phone.id')).toBe('phone-1');
  });

  it('sends the rejection to the daemon instead of letting it time out', async () => {
    const h = harness({
      respond: async () => ({ ...APPROVED, approved: false, token: '', deviceId: '' }),
    });
    teardown = async () => {
      await h.runtime.stop();
    };
    await h.runtime.start();
    await waitFor(() => h.runtime.getStatus().challenge !== null);
    const result = await h.runtime.answer('reject', '482-910');
    expect(result.approved).toBe(false);
    expect(h.responses()).toEqual([{ decision: 'reject', code: '482-910' }]);
    expect(h.runtime.getStatus().challenge).toBeNull();
    expect(h.runtime.getStatus().message).toContain('拒绝');
    // No link was written: a rejection must not leave a half-paired state.
    expect(h.items.has('jarvisai.desktop.link')).toBe(false);
  });

  it('reports a clear message when no desktop answers the sweep', async () => {
    const h = harness({ beaconMissing: true });
    teardown = async () => {
      await h.runtime.stop();
    };
    await h.runtime.start();
    await waitFor(() => h.runtime.getStatus().phase === 'error');
    expect(h.runtime.getStatus().message).toContain('没有找到电脑端');
  });

  it('does not let a late poll resurrect the status after the switch is turned off', async () => {
    // A holder object, not a bare `let`: TypeScript narrows a closure-assigned local
    // to `null` at the read site, and the test then cannot call it.
    const gate: { release: (() => void) | null } = { release: null };
    const { store } = memoryStore();
    setDesktopLinkStore(store as never);
    let polls = 0;
    const runtime = new DiscoveryRuntime({
      scan: async () => ({ desktops: [BEACON], desktop: BEACON, tunedTo: null, prefix: '192.168.1' }),
      announceImpl: async () => ANNOUNCED,
      poll: async () => {
        polls += 1;
        if (polls === 1) {
          await new Promise<void>((resolve) => {
            gate.release = () => resolve();
          });
          return challengePoll();
        }
        return EMPTY_POLL;
      },
      respondImpl: async () => APPROVED,
      leaveImpl: async () => undefined,
      newPhoneId: () => 'phone-1',
      pollSeconds: 1,
      pollGapMs: 0,
    });
    setDiscoveryRuntimeForTests(runtime);
    await runtime.start();
    await waitFor(() => polls === 1);
    const stopping = runtime.stop();
    gate.release?.();
    await stopping;
    expect(runtime.getStatus().phase).toBe('off');
    expect(runtime.getStatus().challenge).toBeNull();
  });

  it('re-announces when the daemon forgets the watch channel', async () => {
    const { store } = memoryStore();
    setDesktopLinkStore(store as never);
    let announces = 0;
    let polls = 0;
    const runtime = new DiscoveryRuntime({
      scan: async () => ({ desktops: [BEACON], desktop: BEACON, tunedTo: null, prefix: '192.168.1' }),
      announceImpl: async () => {
        announces += 1;
        return ANNOUNCED;
      },
      poll: async () => {
        polls += 1;
        if (polls === 1) {
          const error = new Error('通道已失效') as Error & { code: string };
          error.code = 'watch_invalid';
          throw error;
        }
        return EMPTY_POLL;
      },
      respondImpl: async () => APPROVED,
      leaveImpl: async () => undefined,
      newPhoneId: () => 'phone-1',
      pollSeconds: 1,
      pollGapMs: 0,
    });
    teardown = async () => {
      await runtime.stop();
    };
    setDiscoveryRuntimeForTests(runtime);
    await runtime.start();
    await waitFor(() => announces === 2);
    expect(polls).toBeGreaterThanOrEqual(2);
  });

  it('hydrates an existing link without touching the network', async () => {
    const { store, items } = memoryStore();
    items.set(
      'jarvisai.desktop.link',
      JSON.stringify({
        baseUrl: BEACON.baseUrl,
        phoneId: 'phone-1',
        deviceId: 'device-1',
        deviceToken: 'jvd_device_token',
        deviceName: '桌面主机',
        pairedAt: '2026-12-03T10:00:00.000Z',
      } satisfies DesktopLink),
    );
    setDesktopLinkStore(store as never);
    const runtime = new DiscoveryRuntime({
      scan: async () => {
        throw new Error('hydrate must not scan');
      },
    });
    setDiscoveryRuntimeForTests(runtime);
    await runtime.hydrate();
    expect(runtime.getStatus().phase).toBe('connected');
    expect(runtime.getStatus().link?.deviceToken).toBe('jvd_device_token');
  });
});
