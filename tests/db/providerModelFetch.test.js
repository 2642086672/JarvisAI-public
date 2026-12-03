const { afterEach, beforeEach, describe, expect, it, jest } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { migrate } = require('@/services/database/migrate');
const {
  SqliteProviderRepository,
} = require('@/services/repositories/sqliteProviderRepository');
const {
  setProviderRepository,
} = require('@/services/repositories/providerRepositoryProvider');
const {
  setSecureKeyStore,
  SecureKeyStore,
} = require('@/services/security/apiKeyStore');
const { useProviderStore } = require('@/stores/providerStore');
const { NodeSqlDb } = require('./nodeSqlDb');

let directory;
let db;
let repository;
let providerId;
let keyBackend;
let fetchSpy;

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'jarvis-model-fetch-'));
  db = new NodeSqlDb(path.join(directory, 'jarvisai.db'));
  await migrate(db);
  repository = new SqliteProviderRepository(db);
  setProviderRepository(repository);

  keyBackend = {
    storage: new Map(),
    async getItemAsync(key) {
      return keyBackend.storage.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      keyBackend.storage.set(key, value);
    },
    async deleteItemAsync(key) {
      keyBackend.storage.delete(key);
    },
  };
  setSecureKeyStore(new SecureKeyStore(keyBackend));
  useProviderStore.getState().resetStoreForTest();
  await useProviderStore.getState().hydrate();

  const provider = await repository.createProvider({
    name: 'DeepSeek 官方',
    vendorPreset: 'deepseek',
    baseUrl: 'https://api.deepseek.example',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
    presetKey: 'deepseek',
  });
  providerId = provider.id;
  await keyBackend.setItemAsync(
    `jarvisai.apikey.${providerId}`,
    'sk-test-fetch012345678',
  );
  // Provider 直接用 repository 建立，需重新 hydrate 才能进入 Store 状态。
  useProviderStore.getState().resetStoreForTest();
  await useProviderStore.getState().hydrate();

  fetchSpy = jest.spyOn(globalThis, 'fetch');
});

afterEach(async () => {
  jest.restoreAllMocks();
  useProviderStore.getState().resetStoreForTest();
  setProviderRepository(null);
  setSecureKeyStore(null);
  await db.closeAsync();
  rmSync(directory, { force: true, recursive: true });
});

describe('服务商模型列表获取（Store 层）', () => {
  it('点击获取后解析模型 ID，并可批量导入（价格留空）', async () => {
    fetchSpy.mockResolvedValueOnce(
      { ok: true, status: 200, text: async () => '', json: async () => ({ data: [{ id: 'alpha' }, { id: 'beta' }] }) },
    );
    const result = await useProviderStore
      .getState()
      .fetchModelsForProvider(providerId);
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    expect(result.modelIds).toEqual(['alpha', 'beta']);
    expect(fetchSpy).toHaveBeenCalledTimes(1);

    const created = await useProviderStore
      .getState()
      .importModelIds(providerId, result.modelIds);
    expect(created).toBe(2);

    const models = await repository.listModels(providerId);
    expect(models.map((model) => model.apiModelId).sort()).toEqual([
      'alpha',
      'beta',
    ]);
    // 拉取到的模型不带价格，避免伪造 0 成本。
    expect(await repository.getActivePrice(models[0].id)).toBeNull();
  });

  it('重复导入按 API Model ID 去重', async () => {
    await useProviderStore.getState().importModelIds(providerId, ['alpha']);
    const again = await useProviderStore
      .getState()
      .importModelIds(providerId, ['alpha', 'gamma']);
    expect(again).toBe(1);
    expect(await repository.listModels(providerId)).toHaveLength(2);
  });

  it('401 失败：返回错误且不清空已保存模型', async () => {
    await useProviderStore.getState().importModelIds(providerId, ['keep-me']);
    fetchSpy.mockResolvedValueOnce({
      ok: false,
      status: 401,
      text: async () =>
        JSON.stringify({
          error: { message: 'invalid key', code: 'invalid_api_key' },
        }),
      json: async () => ({}),
    });
    const result = await useProviderStore
      .getState()
      .fetchModelsForProvider(providerId);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('http');
      expect(result.httpStatus).toBe(401);
    }
    const models = await repository.listModels(providerId);
    expect(models.map((model) => model.apiModelId)).toEqual(['keep-me']);
  });

  it('未保存 Key 时返回 no_key 且不发请求', async () => {
    await keyBackend.deleteItemAsync(`jarvisai.apikey.${providerId}`);
    const result = await useProviderStore
      .getState()
      .fetchModelsForProvider(providerId);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('no_key');
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });
});
