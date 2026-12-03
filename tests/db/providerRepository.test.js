const { afterEach, beforeEach, describe, expect, it } = require('@jest/globals');
const { mkdtempSync, rmSync } = require('node:fs');
const { tmpdir } = require('node:os');
const path = require('node:path');
const { CURRENT_SCHEMA_VERSION, migrate } = require('@/services/database/migrate');
const {
  SqliteProviderRepository,
} = require('@/services/repositories/sqliteProviderRepository');
const { NodeSqlDb } = require('./nodeSqlDb');

let directory;
let databasePath;
let db;
let repository;

function providerInput(overrides = {}) {
  return {
    name: 'DeepSeek 官方',
    vendorPreset: 'deepseek',
    baseUrl: 'https://api.deepseek.com',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    allowInsecureHttp: false,
    ...overrides,
  };
}

function modelInput(providerId, overrides = {}) {
  return {
    providerId,
    apiModelId: 'test-chat-model',
    displayName: '测试对话模型',
    roleTag: null,
    enabled: true,
    contextWindowTokens: 32768,
    maxOutputTokens: 2048,
    maxTokensField: 'max_tokens',
    thinkingMode: 'omit',
    supportsTemperature: true,
    firstReplyDelayMs: 60000,
    idleTimeoutMs: 45000,
    ...overrides,
  };
}

beforeEach(async () => {
  directory = mkdtempSync(path.join(tmpdir(), 'jarvis-providers-'));
  databasePath = path.join(directory, 'jarvisai.db');
  db = new NodeSqlDb(databasePath);
  await migrate(db);
  repository = new SqliteProviderRepository(db);
});

afterEach(async () => {
  await db.closeAsync();
  rmSync(directory, { force: true, recursive: true });
});

describe('v1→v2→v3 迁移与 Schema', () => {
  it('user_version 推进到 3 且重复迁移安全', async () => {
    const version = await migrate(db);
    expect(version).toBe(CURRENT_SCHEMA_VERSION);
    const row = await db.getFirstAsync('PRAGMA user_version');
    expect(Number(row.user_version)).toBe(CURRENT_SCHEMA_VERSION);
  });

  it('v3 允许 zhipu 预设并保留 allow_insecure_http 列', async () => {
    const created = await repository.createProvider(
      providerInput({
        name: '智谱 GLM 官方',
        vendorPreset: 'zhipu',
        baseUrl: 'https://open.bigmodel.cn/api/paas/v4',
        allowInsecureHttp: true,
      }),
    );
    expect(created.vendorPreset).toBe('zhipu');
    expect(created.allowInsecureHttp).toBe(true);
  });

  it('dev 预算周期收敛为 20 元（20000000 micro）', async () => {
    const period = await db.getFirstAsync(
      'SELECT total_micro_cny FROM budget_periods WHERE id = ?',
      ['bp_dev_once'],
    );
    expect(Number(period.total_micro_cny)).toBe(20_000_000);
  });

  it('api_usage_logs v3 增列存在且可写入', async () => {
    const row = await db.getFirstAsync('PRAGMA table_info(api_usage_logs)');
    expect(row).not.toBeNull();
    await db.runAsync(
      `INSERT INTO api_usage_logs
        (id, created_at, period_id, ledger, entry_source, request_status,
         usage_source, provider_id, provider_name, model_id, model_name,
         api_model_id, input_tokens, cached_input_tokens, output_tokens,
         reasoning_tokens, original_currency, original_amount_micro,
         cost_micro_cny, input_price_per_mtok_snapshot, provider_request_id)
       VALUES ('log_x', ?, 'bp_dev_once', 'dev', 'app', 'success', 'provider',
               NULL, 'P', NULL, 'M', 'm', 10, 0, 5, 2, 'CNY', 1000, 1000, 2.0,
               'chatcmpl-x')`,
      [Date.now()],
    );
    const log = await db.getFirstAsync(
      'SELECT reasoning_tokens, provider_request_id, input_price_per_mtok_snapshot FROM api_usage_logs WHERE id = ?',
      ['log_x'],
    );
    expect(log.reasoning_tokens).toBe(2);
    expect(log.provider_request_id).toBe('chatcmpl-x');
    expect(log.input_price_per_mtok_snapshot).toBe(2.0);
  });
});

describe('Provider CRUD 与默认配置', () => {
  it('创建 → 读取 → 更新 → 列表 → 删除', async () => {
    const created = await repository.createProvider(providerInput());
    expect(created.protocol).toBe('openai_chat');
    expect(created.health.status).toBe('unknown');
    expect(created.enabled).toBe(true);

    await repository.updateProvider({ ...providerInput(), id: created.id, name: '改名' });
    await repository.setProviderEnabled(created.id, false);
    const updated = await repository.getProvider(created.id);
    expect(updated.name).toBe('改名');
    expect(updated.enabled).toBe(false);

    expect((await repository.listProviders()).map((p) => p.id)).toEqual([
      created.id,
    ]);

    await repository.deleteProvider(created.id);
    expect(await repository.getProvider(created.id)).toBeNull();
    expect(await repository.listProviders()).toHaveLength(0);
  });

  it('重名 Provider 被唯一索引拒绝', async () => {
    await repository.createProvider(providerInput({ name: '同名' }));
    await expect(
      repository.createProvider(providerInput({ name: '同名' })),
    ).rejects.toThrow();
  });

  it('serviceType 与 presetKey 往返；更新不带 serviceType 时保持原值', async () => {
    const base = providerInput({ name: '订阅家' });
    const created = await repository.createProvider({
      ...base,
      serviceType: 'subscription',
      presetKey: 'opencode_go',
    });
    expect(created.serviceType).toBe('subscription');
    expect(created.presetKey).toBe('opencode_go');

    // 更新未显式传 serviceType：保留数据库现值。
    await repository.updateProvider({
      ...base,
      id: created.id,
      name: '订阅家改名',
    });
    const updated = await repository.getProvider(created.id);
    expect(updated.name).toBe('订阅家改名');
    expect(updated.serviceType).toBe('subscription');

    // 显式切换计费类型生效。
    await repository.updateProvider({
      ...base,
      id: created.id,
      serviceType: 'custom',
    });
    expect((await repository.getProvider(created.id)).serviceType).toBe('custom');

    // 省略时默认按量付费。
    const payg = await repository.createProvider(providerInput({ name: '默认家' }));
    expect(payg.serviceType).toBe('pay_as_you_go');
    expect(payg.presetKey).toBeNull();
  });

  it('默认 Provider 设置与清空', async () => {
    const first = await repository.createProvider(providerInput({ name: 'A' }));
    expect(await repository.getDefaultProviderId()).toBeNull();

    await repository.setDefaultProviderId(first.id);
    expect(await repository.getDefaultProviderId()).toBe(first.id);

    const second = await repository.createProvider(providerInput({ name: 'B' }));
    await repository.setDefaultProviderId(second.id);
    expect(await repository.getDefaultProviderId()).toBe(second.id);

    await repository.setDefaultProviderId(null);
    expect(await repository.getDefaultProviderId()).toBeNull();
  });

  it('健康状态记录', async () => {
    const provider = await repository.createProvider(providerInput());
    await repository.recordProviderHealth(provider.id, {
      status: 'ok',
      checkedAt: 123,
      latencyMs: 456,
      errorCode: null,
    });
    const updated = await repository.getProvider(provider.id);
    expect(updated.health).toEqual({
      status: 'ok',
      checkedAt: 123,
      latencyMs: 456,
      errorCode: null,
    });
  });
});

describe('多 Provider 隔离与模型字段', () => {
  it('两个 Provider 的模型互不污染；展示名与 API Model ID 分离', async () => {
    const providerA = await repository.createProvider(providerInput({ name: 'A' }));
    const providerB = await repository.createProvider(providerInput({ name: 'B', vendorPreset: 'openai', baseUrl: 'https://api.openai.com/v1' }));

    const modelA = await repository.createModel(
      modelInput(providerA.id, { apiModelId: 'deepseek-chat', displayName: '对话（DeepSeek）' }),
    );
    const modelB = await repository.createModel(
      modelInput(providerB.id, { apiModelId: 'gpt-test', displayName: '对话（OpenAI）' }),
    );

    expect((await repository.listModels(providerA.id)).map((m) => m.id)).toEqual([
      modelA.id,
    ]);
    expect((await repository.listModels(providerB.id)).map((m) => m.id)).toEqual([
      modelB.id,
    ]);

    // 展示名与 API ID 独立
    expect(modelA.displayName).toBe('对话（DeepSeek）');
    expect(modelA.apiModelId).toBe('deepseek-chat');
    modelB.displayName = '界面里的新名字';
    await repository.updateModel(modelB);
    const reloadedB = await repository.getModel(modelB.id);
    expect(reloadedB.displayName).toBe('界面里的新名字');
    expect(reloadedB.apiModelId).toBe('gpt-test');
  });

  it('同一 Provider 下 API Model ID 唯一', async () => {
    const provider = await repository.createProvider(providerInput());
    await repository.createModel(modelInput(provider.id));
    await expect(repository.createModel(modelInput(provider.id))).rejects.toThrow();
  });

  it('删除 Provider 级联删除模型', async () => {
    const provider = await repository.createProvider(providerInput());
    const model = await repository.createModel(modelInput(provider.id));
    await repository.appendPrice({
      modelId: model.id,
      currency: 'CNY',
      inputPerMtok: 1,
      outputPerMtok: 2,
      cacheHitPerMtok: null,
      effectiveFrom: Date.now(),
      sourceType: 'manual',
      sourceNote: null,
    });
    await repository.deleteProvider(provider.id);
    expect(await repository.listModels(provider.id)).toHaveLength(0);
    const prices = await db.getAllAsync('SELECT * FROM model_prices');
    expect(prices).toHaveLength(0);
  });
});

describe('价格版本化', () => {
  it('getActivePrice 取最新 effective_from 版本', async () => {
    const provider = await repository.createProvider(providerInput());
    const model = await repository.createModel(modelInput(provider.id));
    await repository.appendPrice({
      modelId: model.id,
      currency: 'USD',
      inputPerMtok: 0.5,
      outputPerMtok: 1.5,
      cacheHitPerMtok: null,
      effectiveFrom: 100,
      sourceType: 'official_page',
      sourceNote: null,
    });
    await repository.appendPrice({
      modelId: model.id,
      currency: 'CNY',
      inputPerMtok: 3,
      outputPerMtok: 9,
      cacheHitPerMtok: 2,
      effectiveFrom: 500,
      sourceType: 'manual',
      sourceNote: null,
    });

    const nowPrice = await repository.getActivePrice(model.id, 600);
    expect(nowPrice.currency).toBe('CNY');
    expect(nowPrice.inputPerMtok).toBe(3);

    const oldPrice = await repository.getActivePrice(model.id, 200);
    expect(oldPrice.currency).toBe('USD');
    expect(oldPrice.inputPerMtok).toBe(0.5);

    expect(await repository.getActivePrice(model.id, 50)).toBeNull();
  });
});

describe('最近使用模型（app_settings JSON）', () => {
  it('最新在前、去重、最多保留 8 个', async () => {
    expect(await repository.getRecentModelIds()).toEqual([]);

    await repository.addRecentModelId('m1');
    await repository.addRecentModelId('m2');
    expect(await repository.getRecentModelIds()).toEqual(['m2', 'm1']);

    await repository.addRecentModelId('m1');
    expect(await repository.getRecentModelIds()).toEqual(['m1', 'm2']);

    for (let index = 0; index < 9; index += 1) {
      await repository.addRecentModelId(`bulk_${index}`);
    }
    const recents = await repository.getRecentModelIds();
    expect(recents).toHaveLength(8);
    expect(recents[0]).toBe('bulk_8');
  });
});

describe('汇率配置', () => {
  it('读取默认 7.2 并带来源与行更新时间', async () => {
    const rate = await repository.getUsdCnyRate();
    expect(rate).not.toBeNull();
    expect(rate.rate).toBeCloseTo(7.2);
    expect(rate.source).toBe('manual');
    expect(typeof rate.updatedAt).toBe('number');
  });
});
