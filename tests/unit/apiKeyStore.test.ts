import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import {
  assertNoSecret,
  KEY_STORAGE_PREFIX,
  maskKey,
  SecureKeyStore,
  setSecureKeyStore,
  type SecureKeyValueStore,
} from '@/services/security/apiKeyStore';

class MemorySecureBackend implements SecureKeyValueStore {
  readonly storage = new Map<string, string>();
  readonly deletedKeys: string[] = [];
  readonly writtenKeys: string[] = [];

  async getItemAsync(key: string): Promise<string | null> {
    return this.storage.get(key) ?? null;
  }

  async setItemAsync(key: string, value: string): Promise<void> {
    this.writtenKeys.push(key);
    this.storage.set(key, value);
  }

  async deleteItemAsync(key: string): Promise<void> {
    this.deletedKeys.push(key);
    this.storage.delete(key);
  }
}

describe('API Key SecureStore 边界', () => {
  let backend: MemorySecureBackend;
  let store: SecureKeyStore;

  beforeEach(() => {
    backend = new MemorySecureBackend();
    store = new SecureKeyStore(backend);
    setSecureKeyStore(store);
  });

  afterEach(() => {
    setSecureKeyStore(null);
  });

  it('按 jarvisai.apikey.<providerId> 键名保存并读取', async () => {
    await store.saveApiKey('prv_1', 'sk-test-aaaaaaaaaaaa');
    expect(backend.storage.get(`${KEY_STORAGE_PREFIX}prv_1`)).toBe(
      'sk-test-aaaaaaaaaaaa',
    );
    expect(await store.readApiKey('prv_1')).toBe('sk-test-aaaaaaaaaaaa');
    expect(await store.hasApiKey('prv_1')).toBe(true);
    expect(await store.hasApiKey('prv_missing')).toBe(false);
  });

  it('更新密钥时用新值覆盖旧值', async () => {
    await store.saveApiKey('prv_2', 'sk-test-oldoldoldold');
    await store.replaceApiKey('prv_2', 'sk-test-newnewnewnew');
    expect(await store.readApiKey('prv_2')).toBe('sk-test-newnewnewnew');
  });

  it('空密钥保存被拒绝且不触达 SecureStore', async () => {
    await expect(store.saveApiKey('prv_3', '   ')).rejects.toThrow(
      'API Key 不能为空。',
    );
    expect(backend.writtenKeys).toHaveLength(0);
  });

  it('删除密钥只删除对应 Provider 的键', async () => {
    await store.saveApiKey('prv_4', 'sk-test-delmelmelmelm');
    await store.deleteApiKey('prv_4');
    expect(backend.deletedKeys).toEqual([`${KEY_STORAGE_PREFIX}prv_4`]);
    expect(await store.readApiKey('prv_4')).toBeNull();
  });

  it('maskApiKey 脱敏保留首尾各 4 位', () => {
    expect(maskKey('sk-test-1234567890abcdefgg')).toBe('sk-t••••••••••••efgg');
    expect(maskKey('short')).toBe('•••••');
    expect(maskKey('')).toBe('');
  });

  it('assertNoSecret 对携带密钥的输出发出拦截', () => {
    const key = 'sk-test-zeropointzeropoint';
    expect(() => assertNoSecret('field ok', key)).not.toThrow();
    expect(() => assertNoSecret(`Bearer ${key}`, key)).toThrow(/敏感信息/);
  });

  it('assertNoSecret 在无密钥时直接放行', () => {
    expect(() => assertNoSecret('error text', null)).not.toThrow();
  });
});
