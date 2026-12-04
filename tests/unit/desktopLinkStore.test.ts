import { afterEach, describe, expect, it } from '@jest/globals';
import {
  DESKTOP_LINK_STORAGE_KEY,
  DesktopLinkStore,
  PHONE_ID_STORAGE_KEY,
  parseDesktopLink,
  setDesktopLinkStore,
  type DesktopLink,
  type SecureKeyValueStore,
} from '@/services/security/apiKeyStore';

/**
 * V2-UNIFIED 模块 C：配对凭证的存储边界。
 *
 * 这一层是整条配对链路上唯一落盘的地方，所以四条硬约束都在这里守：
 *
 * 1. **单条原子记录** —— 令牌与地址写在同一条 SecureStore 记录里。拆成两条的话，
 *    两次写之间崩溃就会留下「有令牌没地址」的半截状态，而任何一半都不足以工作；
 * 2. **坏数据当作没有连接** —— 逐字段校验，缺 token 或 baseUrl 即视为未配对，
 *    绝不半信半疑地用一条残缺记录去发请求；
 * 3. **phoneId 活得比配对长** —— 解绑不删它，电脑端才能认出「还是这台手机」并
 *    作废旧凭证，而不是无限堆设备；
 * 4. **令牌不进 URL、不进错误信息** —— 落盘格式是纯 JSON，没有第二条泄漏路径。
 */

const TOKEN = 'jvd_TOKEN_abcdef0123456789';
const BASE = 'http://192.168.1.23:7890';

class MemorySecureBackend implements SecureKeyValueStore {
  readonly storage = new Map<string, string>();

  async getItemAsync(key: string): Promise<string | null> {
    return this.storage.get(key) ?? null;
  }

  async setItemAsync(key: string, value: string): Promise<void> {
    this.storage.set(key, value);
  }

  async deleteItemAsync(key: string): Promise<void> {
    this.storage.delete(key);
  }
}

function link(overrides: Partial<DesktopLink> = {}): DesktopLink {
  return {
    baseUrl: BASE,
    phoneId: 'phone-1',
    deviceId: 'device-1',
    deviceToken: TOKEN,
    deviceName: '桌面主机',
    pairedAt: '2026-12-03T10:00:00.000Z',
    ...overrides,
  };
}

describe('parseDesktopLink', () => {
  it('rejects anything that is not a complete link', () => {
    expect(parseDesktopLink(null)).toBeNull();
    expect(parseDesktopLink('')).toBeNull();
    expect(parseDesktopLink('not json')).toBeNull();
    expect(parseDesktopLink('[]')).toBeNull();
    // A token without an address cannot be used, and guessing the address is worse
    // than admitting there is no link.
    expect(parseDesktopLink(JSON.stringify({ deviceToken: TOKEN }))).toBeNull();
    expect(parseDesktopLink(JSON.stringify({ baseUrl: BASE }))).toBeNull();
    expect(
      parseDesktopLink(JSON.stringify({ baseUrl: BASE, deviceToken: '   ' })),
    ).toBeNull();
  });

  it('keeps every field of a complete link', () => {
    expect(parseDesktopLink(JSON.stringify(link()))).toEqual(link());
  });
});

describe('DesktopLinkStore', () => {
  afterEach(() => {
    setDesktopLinkStore(null);
  });

  it('writes the token and the address as one atomic record', async () => {
    const backend = new MemorySecureBackend();
    const store = new DesktopLinkStore(backend);
    await store.saveLink(link({ baseUrl: `${BASE}/` }));

    // Exactly one key: a crash between two writes would otherwise leave a token with
    // no address (or the reverse), and neither half is usable.
    expect([...backend.storage.keys()]).toEqual([DESKTOP_LINK_STORAGE_KEY]);
    expect(await store.readDeviceToken()).toBe(TOKEN);
    expect((await store.readLink())?.baseUrl).toBe(BASE);
  });

  it('refuses to write a link that cannot work', async () => {
    const backend = new MemorySecureBackend();
    const store = new DesktopLinkStore(backend);
    await expect(store.saveLink(link({ deviceToken: '  ' }))).rejects.toThrow(/设备令牌/);
    await expect(store.saveLink(link({ baseUrl: '' }))).rejects.toThrow(/地址/);
    expect(backend.storage.size).toBe(0);
  });

  it('clears only the link, so the phone keeps its identity', async () => {
    const backend = new MemorySecureBackend();
    const store = new DesktopLinkStore(backend);
    await store.ensurePhoneId(() => 'phone-1');
    await store.saveLink(link());

    await store.clearLink();
    expect(await store.readLink()).toBeNull();
    // Keeping `phoneId` is what lets the desktop recognise this handset on the next
    // pairing and revoke the old credential instead of accumulating devices.
    expect(backend.storage.get(PHONE_ID_STORAGE_KEY)).toBe('phone-1');
  });

  it('does not invent a link when rotating a token with nothing stored', async () => {
    const backend = new MemorySecureBackend();
    const store = new DesktopLinkStore(backend);
    // Rotating against a missing record would produce a link pointing at an unknown
    // address — a credential with no destination.
    expect(await store.rotateToken('jvd_new')).toBe(false);
    expect(backend.storage.size).toBe(0);
  });

  it('rotates the token in place and keeps the address', async () => {
    const backend = new MemorySecureBackend();
    const store = new DesktopLinkStore(backend);
    await store.saveLink(link());

    expect(await store.rotateToken('jvd_ROTATED', 'device-2')).toBe(true);
    const next = await store.readLink();
    expect(next?.deviceToken).toBe('jvd_ROTATED');
    expect(next?.deviceId).toBe('device-2');
    expect(next?.baseUrl).toBe(BASE);
  });

  it('reuses the stored phone id instead of generating a new one', async () => {
    const backend = new MemorySecureBackend();
    const store = new DesktopLinkStore(backend);
    const first = await store.ensurePhoneId(() => 'phone-original');
    const second = await store.ensurePhoneId(() => 'phone-different');
    expect(first).toBe('phone-original');
    expect(second).toBe('phone-original');
  });

  it('treats a corrupted record as no link rather than crashing', async () => {
    const backend = new MemorySecureBackend();
    backend.storage.set(DESKTOP_LINK_STORAGE_KEY, '{"baseUrl":"http://x:7890"}');
    const store = new DesktopLinkStore(backend);
    expect(await store.readLink()).toBeNull();
    expect(await store.hasLink()).toBe(false);
    expect(await store.readDeviceToken()).toBeNull();
  });

  it('never puts the token in the storage key or a readable field name', async () => {
    const backend = new MemorySecureBackend();
    const store = new DesktopLinkStore(backend);
    await store.saveLink(link());
    expect(DESKTOP_LINK_STORAGE_KEY).not.toContain(TOKEN);
    // The value is the only place it lives; that is the point of SecureStore.
    expect(backend.storage.get(DESKTOP_LINK_STORAGE_KEY)).toContain(TOKEN);
  });
});
