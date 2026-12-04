import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { migrate } from '@/services/database/migrate';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import { setProviderRepository } from '@/services/repositories/providerRepositoryProvider';
import {
  DesktopLinkStore,
  SecureKeyStore,
  setDesktopLinkStore,
  setSecureKeyStore,
} from '@/services/security/apiKeyStore';
import {
  resetModelSyncThrottleForTest,
  syncModelsWithDesktop,
} from '@/services/providers/modelSyncService';
import { useProviderStore } from '@/stores/providerStore';
import { NodeSqlDb } from '../db/nodeSqlDb';

let db: NodeSqlDb;
let repository: SqliteProviderRepository;
let secureMap: Map<string, string>;

function makeMemoryBackend() {
  return {
    async getItemAsync(key: string) {
      return secureMap.get(key) ?? null;
    },
    async setItemAsync(key: string, value: string) {
      secureMap.set(key, value);
    },
    async deleteItemAsync(key: string) {
      secureMap.delete(key);
    },
  };
}

beforeEach(async () => {
  db = new NodeSqlDb(':memory:');
  await migrate(db);
  repository = new SqliteProviderRepository(db);
  setProviderRepository(repository);
  secureMap = new Map();
  const backend = makeMemoryBackend();
  setSecureKeyStore(new SecureKeyStore(backend));
  setDesktopLinkStore(new DesktopLinkStore(backend));
  useProviderStore.getState().resetStoreForTest();
  resetModelSyncThrottleForTest();
});

afterEach(async () => {
  setDesktopLinkStore(null);
  setSecureKeyStore(null);
  setProviderRepository(null);
  useProviderStore.getState().resetStoreForTest();
  resetModelSyncThrottleForTest();
  await db.closeAsync();
});

describe('syncModelsWithDesktop', () => {
  it('未配对电脑时静默跳过，不发网络请求', async () => {
    let called = 0;
    const result = await syncModelsWithDesktop({
      force: true,
      fetchImpl: async () => {
        called += 1;
        return new Response('{}', { status: 200 });
      },
    });
    expect(result).toEqual({ ok: true, skipped: true, reason: 'not_paired' });
    expect(called).toBe(0);
  });

  it('电脑离线（网络异常）时静默跳过，不破坏已有本地配置', async () => {
    const linkStore = new DesktopLinkStore(makeMemoryBackend());
    await linkStore.saveLink({
      baseUrl: 'http://192.168.1.50:8788',
      phoneId: 'phone-1',
      deviceId: 'dev-1',
      deviceToken: 'tok-device-1',
      deviceName: 'MacBook',
      pairedAt: '2026-12-04T00:00:00Z',
    });
    setDesktopLinkStore(linkStore);

    const p = await repository.createProvider({
      name: 'Local OpenAI',
      vendorPreset: 'openai',
      baseUrl: 'https://api.openai.com/v1',
      chatCompletionsPath: '/chat/completions',
      modelsPath: '/models',
      enabled: true,
      allowInsecureHttp: false,
    });

    const result = await syncModelsWithDesktop({
      force: true,
      fetchImpl: async () => {
        throw new Error('Network request failed');
      },
    });
    expect(result.ok).toBe(false);
    expect(result.offline).toBe(true);
    expect(await repository.getProvider(p.id)).not.toBeNull();
  });

  it('双向同步：上报手机 Provider，合入桌面端增删改并写入 SecureKeyStore', async () => {
    const linkStore = new DesktopLinkStore(makeMemoryBackend());
    await linkStore.saveLink({
      baseUrl: 'http://192.168.1.50:8788',
      phoneId: 'phone-1',
      deviceId: 'dev-1',
      deviceToken: 'tok-device-sync',
      deviceName: 'MacBook',
      pairedAt: '2026-12-04T00:00:00Z',
    });
    setDesktopLinkStore(linkStore);

    // 手机已有 Provider 与一个待被桌面软删除的旧 Provider
    const localProv = await repository.createProvider({
      id: 'phone-custom',
      name: 'Phone Custom',
      vendorPreset: 'openai',
      baseUrl: 'https://phone.test/v1',
      chatCompletionsPath: '/chat/completions',
      modelsPath: '/models',
      enabled: true,
      allowInsecureHttp: false,
    });
    const staleProv = await repository.createProvider({
      id: 'stale-prov',
      name: 'To Be Deleted',
      vendorPreset: 'openai',
      baseUrl: 'https://stale.test/v1',
      chatCompletionsPath: '/chat/completions',
      modelsPath: '/models',
      enabled: true,
      allowInsecureHttp: false,
    });
    await new SecureKeyStore(makeMemoryBackend()).saveApiKey(
      localProv.id,
      'sk-demo-phone-key-1111',
    );

    let capturedAuth = '';
    let capturedBody: Record<string, unknown> = {};
    const desktopSecret = 'sk-demo-desktop-key-9999';

    const result = await syncModelsWithDesktop({
      force: true,
      fetchImpl: async (_url, init) => {
        const headers = init?.headers as Record<string, string>;
        capturedAuth = headers.Authorization ?? '';
        capturedBody = JSON.parse(String(init?.body ?? '{}'));
        return new Response(
          JSON.stringify({
            version: 3,
            synced_at: '2026-12-04T15:00:00Z',
            providers: [
              {
                id: localProv.id,
                name: 'Phone Custom',
                api_type: 'openai',
                base_url: 'https://phone.test/v1',
                enabled: true,
                deleted_at: null,
                updated_at: '2026-12-04T14:00:00Z',
              },
              {
                id: staleProv.id,
                name: 'To Be Deleted',
                api_type: 'openai',
                base_url: 'https://stale.test/v1',
                enabled: false,
                deleted_at: '2099-01-01T00:00:00Z',
                updated_at: '2099-01-01T00:00:00Z',
              },
              {
                id: 'desktop-anthropic',
                name: 'Desktop Claude',
                api_type: 'anthropic',
                base_url: 'https://api.anthropic.com',
                enabled: true,
                deleted_at: null,
                updated_at: '2099-01-01T00:00:00Z',
                api_key: desktopSecret,
              },
            ],
            models: [
              {
                id: 'desktop-claude-sonnet',
                provider_id: 'desktop-anthropic',
                model_id: 'claude-3-7-sonnet',
                display_name: 'Claude 3.7 Sonnet',
                context_window: 200000,
                enabled: true,
                deleted_at: null,
                updated_at: '2099-01-01T00:00:00Z',
              },
            ],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        );
      },
    });

    expect(result.ok).toBe(true);
    expect(result.version).toBe(3);
    expect(capturedAuth).toBe('Bearer tok-device-sync');
    expect(Array.isArray(capturedBody.providers)).toBe(true);

    // 软删除的 Provider 已被本地清理
    expect(await repository.getProvider(staleProv.id)).toBeNull();

    // 桌面新增的 Provider 与 Model 已写入本地 SQLite 且加载进 useProviderStore
    const desktopProv = await repository.getProvider('desktop-anthropic');
    expect(desktopProv?.name).toBe('Desktop Claude');
    expect(desktopProv?.chatCompletionsPath).toBe('/v1/messages');

    const storeState = useProviderStore.getState();
    const models = storeState.modelsByProvider['desktop-anthropic'];
    expect(models).toHaveLength(1);
    expect(models?.[0]?.apiModelId).toBe('claude-3-7-sonnet');

    // API Key 已写入 SecureStore 且绝不进入 store 状态
    const storedSecret = await new SecureKeyStore(makeMemoryBackend()).readApiKey(
      'desktop-anthropic',
    );
    expect(storedSecret).toBe(desktopSecret);
    expect(JSON.stringify(storeState.providers)).not.toContain(desktopSecret);
    expect(storeState.keyStatus['desktop-anthropic']).toEqual({
      saved: true,
      maskedTail: '•••• 9999',
    });
  });

  it('已加载状态下（isLoaded=true）服务端改名后同步，store 立即刷新为新名称', async () => {
    const linkStore = new DesktopLinkStore(makeMemoryBackend());
    await linkStore.saveLink({
      baseUrl: 'http://192.168.1.50:8788',
      phoneId: 'phone-1',
      deviceId: 'dev-1',
      deviceToken: 'tok-device-refresh',
      deviceName: 'MacBook',
      pairedAt: '2026-12-04T00:00:00Z',
    });
    setDesktopLinkStore(linkStore);

    const created = await repository.createProvider({
      id: 'prv_rename_test',
      name: 'Old Name',
      vendorPreset: 'openai',
      baseUrl: 'https://rename.test/v1',
      chatCompletionsPath: '/chat/completions',
      modelsPath: '/models',
      enabled: true,
      allowInsecureHttp: false,
    });
    await useProviderStore.getState().hydrate();
    expect(useProviderStore.getState().isLoaded).toBe(true);
    expect(useProviderStore.getState().providers.find((p) => p.id === created.id)?.name).toBe(
      'Old Name',
    );

    const futureIso = new Date(Date.now() + 5000).toISOString();
    const res = await syncModelsWithDesktop({
      force: true,
      fetchImpl: async () =>
        new Response(
          JSON.stringify({
            version: 6,
            synced_at: futureIso,
            providers: [
              {
                id: created.id,
                name: 'CodingPass Renamed',
                api_type: 'openai',
                base_url: 'https://rename.test/v1',
                enabled: true,
                deleted_at: null,
                updated_at: futureIso,
              },
            ],
            models: [],
          }),
          { status: 200, headers: { 'Content-Type': 'application/json' } },
        ),
    });

    expect(res.ok).toBe(true);
    expect(useProviderStore.getState().providers.find((p) => p.id === created.id)?.name).toBe(
      'CodingPass Renamed',
    );
  });
});
