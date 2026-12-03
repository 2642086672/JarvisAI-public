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
  SecureKeyStore,
  setSecureKeyStore,
} = require('@/services/security/apiKeyStore');
const { useProviderStore } = require('@/stores/providerStore');
const { NodeSqlDb } = require('./nodeSqlDb');

let directory;
let databasePath;
let db;
let repository;
let keyStoreBackend;
let keyStore;

async function openRepository() {
  db = new NodeSqlDb(databasePath);
  await migrate(db);
  repository = new SqliteProviderRepository(db);
  setProviderRepository(repository);
}

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'jarvis-provider-persist-'));
  databasePath = path.join(directory, 'jarvisai.db');
  await openRepository();
  keyStoreBackend = {
    storage: new Map(),
    deletedKeys: [],
    async getItemAsync(key) {
      return keyStoreBackend.storage.get(key) ?? null;
    },
    async setItemAsync(key, value) {
      keyStoreBackend.storage.set(key, value);
    },
    async deleteItemAsync(key) {
      keyStoreBackend.deletedKeys.push(key);
      keyStoreBackend.storage.delete(key);
    },
  };
  keyStore = new SecureKeyStore(keyStoreBackend);
  setSecureKeyStore(keyStore);
});

afterEach(async () => {
  useProviderStore.getState().resetStoreForTest();
  setProviderRepository(null);
  setSecureKeyStore(null);
  await db.closeAsync();
  rmSync(directory, { force: true, recursive: true });
});

describe('Provider Store → SQLite → 重开数据库', () => {
  it('创建 Provider、保存密钥、重开后恢复元数据且密钥仍可读', async () => {
    const store = useProviderStore.getState();
    const providerId = await store.createProvider(
      {
        name: 'DeepSeek 官方',
        vendorPreset: 'deepseek',
        baseUrl: 'https://api.deepseek.com',
        chatCompletionsPath: '/chat/completions',
        modelsPath: '/models',
        enabled: true,
        allowInsecureHttp: false,
      },
      'sk-test-survive01234',
    );
    expect(providerId).not.toBeNull();

    // state 已含配置；密钥只体现为 has/masked，不落 state
    const keyStatusMap = useProviderStore.getState().keyStatus;
    expect(keyStatusMap[providerId].saved).toBe(true);
    expect(JSON.stringify(useProviderStore.getState().providers)).not.toContain(
      'sk-test-survive01234',
    );

    // 重开数据库 + 重新 hydrate
    setProviderRepository(null);
    await db.closeAsync();
    useProviderStore.getState().resetStoreForTest();
    await openRepository();
    await useProviderStore.getState().hydrate();

    const state = useProviderStore.getState();
    expect(state.isLoaded).toBe(true);
    const restored = state.providers.find((p) => p.id === providerId);
    expect(restored).toBeDefined();
    expect(restored.name).toBe('DeepSeek 官方');
    expect(restored.baseUrl).toBe('https://api.deepseek.com');

    // SecureStore 中的密钥仍能安全读取
    const key = await keyStore.readApiKey(providerId);
    expect(key).toBe('sk-test-survive01234');
  });

  it('删除 Provider 后 SQLite 与 SecureStore 密钥都被清除', async () => {
    const providerId = await useProviderStore.getState().createProvider(
      {
        name: 'OpenAI 官方',
        vendorPreset: 'openai',
        baseUrl: 'https://api.openai.com/v1',
        chatCompletionsPath: '/chat/completions',
        modelsPath: '/models',
        enabled: true,
        allowInsecureHttp: false,
      },
      'sk-test-delete012345',
    );
    expect(await repository.getProvider(providerId)).not.toBeNull();

    await useProviderStore.getState().deleteProvider(providerId);
    expect(await repository.getProvider(providerId)).toBeNull();
    expect(await keyStore.readApiKey(providerId)).toBeNull();
    expect(keyStoreBackend.deletedKeys).toContain(
      `jarvisai.apikey.${providerId}`,
    );
  });

  it('两个 Provider 的模型与价格互不污染', async () => {
    const store = useProviderStore.getState();
    const providerA = await store.createProvider(
      {
        name: 'A 官方',
        vendorPreset: 'deepseek',
        baseUrl: 'https://api.a.com',
        chatCompletionsPath: '/chat/completions',
        modelsPath: '/models',
        enabled: true,
        allowInsecureHttp: false,
      },
      null,
    );
    const providerB = await store.createProvider(
      {
        name: 'B 官方',
        vendorPreset: 'zhipu',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        chatCompletionsPath: '/chat/completions',
        modelsPath: '/models',
        enabled: true,
        allowInsecureHttp: false,
      },
      null,
    );

    await store.saveModel(
      {
        providerId: providerA,
        apiModelId: 'model-a',
        displayName: 'A 的模型',
        roleTag: null,
        enabled: true,
        contextWindowTokens: 8192,
        maxOutputTokens: 1024,
        maxTokensField: 'max_tokens',
        thinkingMode: 'omit',
        supportsTemperature: true,
        firstReplyDelayMs: 60000,
        idleTimeoutMs: 45000,
      },
      {
        modelId: providerA,
        currency: 'CNY',
        inputPerMtok: 1,
        outputPerMtok: 2,
        cacheHitPerMtok: null,
        effectiveFrom: Date.now(),
        sourceType: 'manual',
        sourceNote: null,
      },
    );

    const state = useProviderStore.getState();
    expect(state.modelsByProvider[providerA]).toHaveLength(1);
    expect(state.modelsByProvider[providerB] ?? []).toHaveLength(0);
    const models = state.modelsByProvider[providerA];
    const modelA = models[0];
    // 价格绑定到 model 而不是 provider
    expect(state.pricesByModel[modelA.id].inputPerMtok).toBe(1);
  });

  it('默认 Provider 在重开后仍生效', async () => {
    const providerId = await useProviderStore.getState().createProvider(
      {
        name: '默认家',
        vendorPreset: 'custom',
        baseUrl: 'https://gateway.local:8443/v1',
        chatCompletionsPath: '/chat/completions',
        modelsPath: '/models',
        enabled: true,
        allowInsecureHttp: false,
      },
      null,
    );
    await useProviderStore.getState().setDefaultProvider(providerId);

    setProviderRepository(null);
    await db.closeAsync();
    useProviderStore.getState().resetStoreForTest();
    await openRepository();
    await useProviderStore.getState().hydrate();

    expect(useProviderStore.getState().defaultProviderId).toBe(providerId);
  });
});
