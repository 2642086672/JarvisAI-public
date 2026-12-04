const { afterEach, beforeEach, describe, expect, it } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { CURRENT_SCHEMA_VERSION, migrate } = require('@/services/database/migrate');
const {
  SqliteProviderRepository,
} = require('@/services/repositories/sqliteProviderRepository');
const {
  ModelMetadataService,
} = require('@/services/providers/modelMetadataService');
const { V001_INIT_SQL } = require('@/services/database/migrations/v001Init');
const { V002_ADD_MOCK_FLAG_SQL } = require('@/services/database/migrations/v002AddMockFlag');
const { V003_PROVIDER_RUNTIME_SQL } = require('@/services/database/migrations/v003ProviderRuntime');
const { V004_PROVIDER_SERVICE_TYPE_SQL } = require('@/services/database/migrations/v004ProviderServiceType');
const { NodeSqlDb } = require('./nodeSqlDb');

let directory;
let db;
let repository;

const CATALOG = {
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    models: {
      'deepseek-chat': {
        id: 'deepseek-chat',
        name: 'DeepSeek Chat (synced)',
        attachment: false,
        reasoning: false,
        tool_call: true,
        limit: { context: 131072, output: 8192 },
        cost: { input: 0.28, output: 0.42, cache_read: 0.028 },
      },
    },
  },
  'opencode-go': {
    id: 'opencode-go',
    name: 'OpenCode Go',
    models: {
      'opencode-go/deepseek-chat': {
        id: 'opencode-go/deepseek-chat',
        name: 'DeepSeek Chat via Go',
        canonical_model_id: 'deepseek/deepseek-chat',
        reasoning: true,
        reasoning_options: [{ type: 'effort', values: ['low', 'high'] }],
        tool_call: true,
        limit: { context: 131072, output: 8192 },
      },
    },
  },
};

function fetchOk(payload = CATALOG) {
  return async () => ({
    ok: true,
    status: 200,
    json: async () => payload,
  });
}

async function createProvider(overrides = {}) {
  return repository.createProvider({
    name: 'DeepSeek 官方',
    vendorPreset: 'deepseek',
    baseUrl: 'https://api.deepseek.example',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
    serviceType: 'pay_as_you_go',
    presetKey: 'deepseek',
    ...overrides,
  });
}

async function createModel(providerId, overrides = {}) {
  return repository.createModel({
    providerId,
    apiModelId: 'deepseek-chat',
    displayName: 'deepseek-chat',
    roleTag: null,
    enabled: true,
    contextWindowTokens: 32768,
    maxOutputTokens: 2048,
    maxTokensField: 'max_tokens',
    thinkingMode: 'omit',
    supportsTemperature: true,
    metadataSource: 'provider_models_endpoint',
    isUserModified: false,
    firstReplyDelayMs: 60000,
    idleTimeoutMs: 45000,
    ...overrides,
  });
}

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'jarvis-metadata-'));
  db = new NodeSqlDb(path.join(directory, 'jarvisai.db'));
  await migrate(db);
  repository = new SqliteProviderRepository(db);
});

afterEach(async () => {
  await db.closeAsync();
  rmSync(directory, { force: true, recursive: true });
});

describe('v5 迁移与元数据同步', () => {
  it('schema 版本推进到最新，v4 时代的旧模型/价格在升级时被标记为用户数据', async () => {
    // MCE-01B 后 CURRENT_SCHEMA_VERSION 为 7（v006 → v007）。
    // V2-UNIFIED 模块 A 追加 v008（项目记忆同步），因此现在是 8。
    expect(CURRENT_SCHEMA_VERSION).toBe(8);

    // 构造一个停在 v4 的库：手工应用 v1..v4，写入旧模型与旧价格，再升级。
    const legacyPath = path.join(directory, 'legacy.db');
    const legacyDb = new NodeSqlDb(legacyPath);
    await legacyDb.execAsync(
      'PRAGMA foreign_keys = OFF; PRAGMA busy_timeout = 5000;',
    );
    await legacyDb.execAsync(V001_INIT_SQL);
    await legacyDb.execAsync(V002_ADD_MOCK_FLAG_SQL);
    await legacyDb.execAsync(V003_PROVIDER_RUNTIME_SQL);
    await legacyDb.execAsync(V004_PROVIDER_SERVICE_TYPE_SQL);
    await legacyDb.execAsync('PRAGMA foreign_keys = ON;');
    await legacyDb.runAsync(
      `INSERT INTO providers (id, name, vendor_preset, base_url,
         chat_completions_path, models_path, enabled, created_at, updated_at)
       VALUES ('prv_legacy', 'Legacy Provider', 'deepseek',
         'https://api.deepseek.example', '/chat/completions', '/models', 1, 1, 1)`,
    );
    await legacyDb.runAsync(
      `INSERT INTO models (id, provider_id, api_model_id, display_name,
         context_window_tokens, max_output_tokens, created_at, updated_at)
       VALUES ('mdl_legacy', 'prv_legacy', 'legacy-model', 'Legacy', 8192, 1024, 1, 1)`,
    );
    await legacyDb.runAsync(
      `INSERT INTO model_prices (id, model_id, currency, input_price_per_mtok,
         output_price_per_mtok, effective_from, source_type, created_at)
       VALUES ('price_legacy', 'mdl_legacy', 'CNY', 1, 2, 1, 'manual', 1)`,
    );

    await migrate(legacyDb);
    const legacyRepo = new SqliteProviderRepository(legacyDb);
    const legacy = await legacyRepo.getModel('mdl_legacy');
    expect(legacy.isUserModified).toBe(true);
    expect(legacy.metadataSource).toBe('user');
    expect(legacy.contextStatus).toBe('user_defined');
    const legacyPrice = await legacyRepo.getActivePrice('mdl_legacy');
    expect(legacyPrice.priceStatus).toBe('user_defined');
    expect(legacyPrice.priceSource).toBe('manual');
    await legacyDb.closeAsync();
  });

  it('同步填充名称/上下文/输出/能力/推理并写入第三方 USD 价格', async () => {
    const provider = await createProvider();
    const model = await createModel(provider.id);
    const service = new ModelMetadataService({
      repository,
      fetchImpl: fetchOk(),
      now: () => 1_700_000_000_000,
    });
    const summary = await service.syncProvider(provider.id);

    expect(summary.ok).toBe(true);
    expect(summary.updatedModels).toBe(1);
    expect(summary.priceUpdated).toBe(1);

    const synced = await repository.getModel(model.id);
    expect(synced.displayName).toBe('DeepSeek Chat (synced)');
    expect(synced.contextWindowTokens).toBe(131072);
    expect(synced.maxOutputTokens).toBe(8192);
    expect(synced.supportsTools).toBe(true);
    expect(synced.metadataSource).toBe('models.dev:deepseek');
    expect(synced.metadataUpdatedAt).toBe(1_700_000_000_000);
    expect(synced.metadataVerifiedAt).toBeNull();
    expect(synced.contextStatus).toBe('third_party');
    expect(synced.isUserModified).toBe(false);

    const price = await repository.getActivePrice(model.id);
    expect(price.currency).toBe('USD');
    expect(price.inputPerMtok).toBeCloseTo(0.28);
    expect(price.cacheHitPerMtok).toBeCloseTo(0.028);
    expect(price.cacheWritePerMtok).toBeNull();
    expect(price.priceSource).toBe('models.dev:deepseek');
    expect(price.priceStatus).toBe('third_party');
  });

  it('用户自定义名称/上下文/价格不被同步覆盖', async () => {
    const provider = await createProvider();
    const model = await createModel(provider.id, {
      displayName: '我的模型名',
      contextWindowTokens: 64000,
      maxOutputTokens: 4000,
      isUserModified: true,
    });
    await repository.appendPrice({
      modelId: model.id,
      currency: 'CNY',
      inputPerMtok: 1,
      outputPerMtok: 2,
      cacheHitPerMtok: null,
      effectiveFrom: 1,
      sourceType: 'manual',
      sourceNote: null,
      priceSource: 'user',
      priceStatus: 'user_defined',
    });

    const service = new ModelMetadataService({
      repository,
      fetchImpl: fetchOk(),
    });
    const summary = await service.syncProvider(provider.id);
    expect(summary.ok).toBe(true);
    expect(summary.priceUpdated).toBe(0);

    const after = await repository.getModel(model.id);
    expect(after.displayName).toBe('我的模型名');
    expect(after.contextWindowTokens).toBe(64000);
    expect(after.maxOutputTokens).toBe(4000);
    expect(after.supportsTools).toBe(true);

    const prices = await db.getAllAsync(
      'SELECT * FROM model_prices WHERE model_id = ? ORDER BY effective_from ASC',
      [model.id],
    );
    expect(prices).toHaveLength(1);
    expect(prices[0].price_status).toBe('user_defined');
    expect(Number(prices[0].input_price_per_mtok)).toBe(1);
  });

  it('订阅 Provider 只同步元数据，不写按量价格', async () => {
    const provider = await createProvider({
      name: 'OpenCode Go',
      serviceType: 'subscription',
      presetKey: 'opencode_go',
    });
    const model = await createModel(provider.id, {
      apiModelId: 'deepseek-chat',
      displayName: 'Go Chat',
    });
    const service = new ModelMetadataService({
      repository,
      fetchImpl: fetchOk(),
    });
    const summary = await service.syncProvider(provider.id);

    expect(summary.ok).toBe(true);
    expect(summary.priceUpdated).toBe(0);
    const synced = await repository.getModel(model.id);
    expect(synced.metadataSource).toBe('models.dev:opencode-go');
    expect(synced.metadataNote).toContain('订阅');
    expect(await repository.getActivePrice(model.id)).toBeNull();
  });

  it('同步失败保留原有数据', async () => {
    const provider = await createProvider();
    const model = await createModel(provider.id, { displayName: '保持原名' });
    const service = new ModelMetadataService({
      repository,
      fetchImpl: async () => ({
        ok: false,
        status: 503,
        json: async () => ({}),
      }),
    });
    const summary = await service.syncProvider(provider.id);
    expect(summary.ok).toBe(false);
    expect(summary.message).toContain('保留原有数据');

    const after = await repository.getModel(model.id);
    expect(after.displayName).toBe('保持原名');
    expect(await repository.getActivePrice(model.id)).toBeNull();
  });

  it('数据源缺少价格时不写入价格（未知 ≠ 免费）', async () => {
    const provider = await createProvider();
    const model = await createModel(provider.id);
    const catalogWithoutCost = {
      deepseek: {
        id: 'deepseek',
        name: 'DeepSeek',
        models: {
          'deepseek-chat': {
            id: 'deepseek-chat',
            name: 'DeepSeek Chat (no price)',
            tool_call: true,
            limit: { context: 65536, output: 4096 },
          },
        },
      },
    };
    const summary = await new ModelMetadataService({
      repository,
      fetchImpl: fetchOk(catalogWithoutCost),
    }).syncProvider(provider.id);

    expect(summary.ok).toBe(true);
    expect(summary.priceUpdated).toBe(0);
    const synced = await repository.getModel(model.id);
    expect(synced.contextWindowTokens).toBe(65536);
    expect(await repository.getActivePrice(model.id)).toBeNull();
  });

  it('未匹配模型跳过且不写入价格', async () => {
    const provider = await createProvider();
    const model = await createModel(provider.id, {
      apiModelId: 'not-in-catalog',
    });
    const summary = await new ModelMetadataService({
      repository,
      fetchImpl: fetchOk(),
    }).syncProvider(provider.id);
    expect(summary.ok).toBe(true);
    expect(summary.updatedModels).toBe(0);
    expect(summary.skippedUnmatched).toBe(1);
    expect(await repository.getActivePrice(model.id)).toBeNull();
  });

  it('同一模型 ID 跨 Provider 不会串用价格', async () => {
    const deepseek = await createProvider();
    const opencode = await createProvider({
      name: 'OpenCode Go',
      serviceType: 'subscription',
      presetKey: 'opencode_go',
    });
    const dsModel = await createModel(deepseek.id);
    const goModel = await createModel(opencode.id, {
      displayName: 'Go Chat',
    });

    const service = new ModelMetadataService({
      repository,
      fetchImpl: fetchOk(),
    });
    await service.syncProvider(deepseek.id);
    await service.syncProvider(opencode.id);

    const dsPrice = await repository.getActivePrice(dsModel.id);
    expect(dsPrice.priceSource).toBe('models.dev:deepseek');
    expect(await repository.getActivePrice(goModel.id)).toBeNull();
    expect((await repository.getModel(goModel.id)).metadataSource).toBe(
      'models.dev:opencode-go',
    );
  });
});
