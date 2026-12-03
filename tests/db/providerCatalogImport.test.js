const { afterEach, beforeEach, describe, expect, it } = require('@jest/globals');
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

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'jarvis-catalog-import-'));
  db = new NodeSqlDb(path.join(directory, 'jarvisai.db'));
  await migrate(db);
  repository = new SqliteProviderRepository(db);
  setProviderRepository(repository);
  setSecureKeyStore(
    new SecureKeyStore({
      async getItemAsync() {
        return null;
      },
      async setItemAsync() {
        return undefined;
      },
      async deleteItemAsync() {
        return undefined;
      },
    }),
  );
  useProviderStore.getState().resetStoreForTest();
  const provider = await repository.createProvider({
    name: 'DeepSeek 官方',
    vendorPreset: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
    serviceType: 'pay_as_you_go',
    presetKey: 'deepseek',
  });
  providerId = provider.id;
});

afterEach(async () => {
  useProviderStore.getState().resetStoreForTest();
  setProviderRepository(null);
  setSecureKeyStore(null);
  await db.closeAsync();
  rmSync(directory, { force: true, recursive: true });
});

describe('预设模型目录导入', () => {
  it('导入带价格的目录模型，价格来源按核实状态标记', async () => {
    const created = await useProviderStore
      .getState()
      .importCatalogModels(providerId, 'deepseek', [
        'deepseek-chat',
        'deepseek-reasoner',
      ]);
    expect(created).toBe(2);

    const models = await repository.listModels(providerId);
    expect(models.map((model) => model.apiModelId).sort()).toEqual([
      'deepseek-chat',
      'deepseek-reasoner',
    ]);
    const chat = models.find((model) => model.apiModelId === 'deepseek-chat');
    const price = await repository.getActivePrice(chat.id);
    expect(price.currency).toBe('CNY');
    expect(price.sourceType).toBe('official_page');

    // Store 同步了模型与价格缓存
    const state = useProviderStore.getState();
    expect(state.modelsByProvider[providerId]).toHaveLength(2);
    expect(state.pricesByModel[chat.id]?.inputPerMtok).toBe(2);
  });

  it('重复导入不产生重复模型（API Model ID 去重）', async () => {
    await useProviderStore
      .getState()
      .importCatalogModels(providerId, 'deepseek', ['deepseek-chat']);
    const again = await useProviderStore
      .getState()
      .importCatalogModels(providerId, 'deepseek', [
        'deepseek-chat',
        'deepseek-reasoner',
      ]);
    expect(again).toBe(1);
    expect(await repository.listModels(providerId)).toHaveLength(2);
  });

  it('未知预设 / 未选中模型时不创建任何模型', async () => {
    expect(
      await useProviderStore
        .getState()
        .importCatalogModels(providerId, 'nope', ['deepseek-chat']),
    ).toBe(0);
    expect(
      await useProviderStore
        .getState()
        .importCatalogModels(providerId, 'deepseek', []),
    ).toBe(0);
    expect(await repository.listModels(providerId)).toHaveLength(0);
  });

  it('价格未知的目录模型被导入但不伪造 0 成本', async () => {
    // glm-4-flash 的目录价格为 null。
    const created = await useProviderStore
      .getState()
      .importCatalogModels(providerId, 'glm', ['glm-4-flash']);
    expect(created).toBe(1);
    const models = await repository.listModels(providerId);
    expect(models).toHaveLength(1);
    expect(await repository.getActivePrice(models[0].id)).toBeNull();
  });
});
