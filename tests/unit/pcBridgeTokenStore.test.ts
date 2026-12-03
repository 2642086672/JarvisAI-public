import { afterEach, describe, expect, it } from '@jest/globals';
import {
  PC_BRIDGE_TOKEN_STORAGE_KEY,
  PcBridgeTokenStore,
  setPcBridgeTokenStore,
  type SecureKeyValueStore,
} from '@/services/security/apiKeyStore';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import type { SqlDb } from '@/services/database/sqlDb';

const TOKEN = 'pcb-token-SECRET-abcdef123456';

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

/** 记录所有 SQL 参数的假数据库：用于断言令牌从不进入 SQLite。 */
class RecordingDb {
  readonly rows = new Map<string, string>();
  readonly writes: unknown[][] = [];

  async getFirstAsync<T>(_sql: string, params: unknown[]): Promise<T | null> {
    const value = this.rows.get(String(params[0]));
    return value === undefined ? null : ({ setting_value: value } as T);
  }

  async runAsync(_sql: string, params: unknown[]): Promise<{ changes: number }> {
    this.writes.push(params);
    this.rows.set(String(params[0]), String(params[1]));
    return { changes: 1 };
  }
}

describe('PC Bridge token storage boundary', () => {
  afterEach(() => {
    setPcBridgeTokenStore(null);
  });

  it('stores the token only under the dedicated SecureStore key', async () => {
    const backend = new MemorySecureBackend();
    const store = new PcBridgeTokenStore(backend);

    await store.savePcBridgeToken(`  ${TOKEN}  `);
    expect(backend.storage.get(PC_BRIDGE_TOKEN_STORAGE_KEY)).toBe(TOKEN);
    expect(PC_BRIDGE_TOKEN_STORAGE_KEY).toBe('jarvisai.pc-bridge.token');
    expect(await store.hasPcBridgeToken()).toBe(true);

    await store.deletePcBridgeToken();
    expect(await store.readPcBridgeToken()).toBeNull();
  });

  it('rejects an empty token without echoing input or touching SecureStore', async () => {
    const backend = new MemorySecureBackend();
    const store = new PcBridgeTokenStore(backend);

    const error = await store.savePcBridgeToken('   ').then(
      () => null,
      (caught: unknown) => caught as Error,
    );
    expect(error?.message).toBe('PC Bridge 令牌不能为空。');
    expect(backend.storage.size).toBe(0);
  });

  it('never writes the token into app_settings (SQLite)', async () => {
    const backend = new MemorySecureBackend();
    const store = new PcBridgeTokenStore(backend);
    const db = new RecordingDb();
    const repository = new SqliteProviderRepository(db as unknown as SqlDb);

    await store.savePcBridgeToken(TOKEN);
    await repository.setPcBridgeConfig({ baseUrl: 'http://192.168.1.10:8788' });

    const everyWrite = JSON.stringify(db.writes);
    expect(everyWrite).not.toContain(TOKEN);
    expect([...db.rows.values()].join('|')).not.toContain(TOKEN);
  });

  it('drops any token-like field when saving the bridge address config', async () => {
    const db = new RecordingDb();
    const repository = new SqliteProviderRepository(db as unknown as SqlDb);

    await repository.setPcBridgeConfig({
      baseUrl: ' http://192.168.1.10:8788 ',
      token: TOKEN,
    } as unknown as { baseUrl: string });

    const stored = db.rows.get('pc_bridge.config');
    expect(stored).toBe('{"baseUrl":"http://192.168.1.10:8788"}');
    expect(stored).not.toContain(TOKEN);
    expect(await repository.getPcBridgeConfig()).toEqual({
      baseUrl: 'http://192.168.1.10:8788',
    });
  });

  it('returns null for a corrupted pc_bridge.config value', async () => {
    const db = new RecordingDb();
    db.rows.set('pc_bridge.config', '{not json');
    const repository = new SqliteProviderRepository(db as unknown as SqlDb);
    expect(await repository.getPcBridgeConfig()).toBeNull();
  });
});
