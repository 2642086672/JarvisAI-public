import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { ProviderRequestError } from '@/services/providers/openAICompatibleAdapter';
import {
  testProviderConnection,
  type ConnectionTestDeps,
} from '@/services/providers/providerConnectionTester';
import { BudgetGuard } from '@/services/budget/budgetGuard';
import { SqliteBudgetLedger } from '@/services/budget/sqliteBudgetLedger';
import { migrate } from '@/services/database/migrate';
import { SecureKeyStore } from '@/services/security/apiKeyStore';
import type { ProviderRepository } from '@/services/repositories/contracts';
import { SqliteProviderRepository } from '@/services/repositories/sqliteProviderRepository';
import { NodeSqlDb } from '../db/nodeSqlDb';
import type {
  PriceEntry,
  ProviderConfig,
} from '@/types/provider';

/**
 * 连接测试编排测试：mock fetch / mock adapter + 内存 SecureStore +
 * Node SQLite 账本。真实 API 永不被触达（fetch 全程 mock，并断言未调用）。
 */

class MemoryBackend {
  storage = new Map<string, string>();
  deletedKeys: string[] = [];
  async getItemAsync(key: string): Promise<string | null> {
    return this.storage.get(key) ?? null;
  }
  async setItemAsync(key: string, value: string): Promise<void> {
    this.storage.set(key, value);
  }
  async deleteItemAsync(key: string): Promise<void> {
    this.deletedKeys.push(key);
    this.storage.delete(key);
  }
}

const PRICE: PriceEntry = {
  id: 'price_seed',
  modelId: 'mdl_seed',
  timeBand: 'all_day',
  currency: 'CNY',
  inputPerMtok: 2,
  outputPerMtok: 8,
  cacheHitPerMtok: null,
  cacheWritePerMtok: null,
  effectiveFrom: 0,
  sourceType: 'manual',
  sourceNote: null,
  priceSource: null,
  priceStatus: null,
  createdAt: 0,
};

const successAdapter = {
  chatCompletion: async (
    _endpoints: unknown,
    _credentials: unknown,
    request: { maxOutputTokens: number | null },
  ) => {
    expect(request.maxOutputTokens).toBe(512);
    return {
      content: 'OK',
      finishReason: 'stop',
      usage: {
        inputTokens: 9,
        outputTokens: 1,
        cachedInputTokens: 0,
        reasoningTokens: 0,
      },
      providerRequestId: 'chatcmpl-9',
      latencyMs: 123,
      toolCalls: [],
    };
  },
};

interface Harness {
  db: NodeSqlDb;
  keyBackend: MemoryBackend;
  budget: BudgetGuard;
  healthRecords: Array<{ health: { status: string }; providerId: string }>;
}

describe('连接测试编排', () => {
  let fetchSpy: jest.SpiedFunction<
    (url: string, init?: unknown) => Promise<Response>
  >;
  let harnessList: Harness[];

  beforeEach(() => {
    fetchSpy = jest.spyOn(
      globalThis as {
        fetch: (url: string, init?: unknown) => Promise<Response>;
      },
      'fetch',
    );
    harnessList = [];
  });

  afterEach(async () => {
    jest.restoreAllMocks();
    for (const harness of harnessList) {
      await harness.db.closeAsync();
    }
    harnessList = [];
  });

  async function makeHarness(options?: {
    price?: PriceEntry | null;
    withKey?: boolean;
    providerOverrides?: Partial<ProviderConfig>;
  }): Promise<{ deps: ConnectionTestDeps; harness: Harness }> {
    const db = new NodeSqlDb(':memory:');
    await migrate(db);
    const keyBackend = new MemoryBackend();
    const healthRecords: Harness['healthRecords'] = [];
    const harness: Harness = {
      db,
      keyBackend,
      budget: new BudgetGuard(new SqliteBudgetLedger(db)),
      healthRecords,
    };
    harnessList.push(harness);

    // 生产一致性：Provider 与模型先真实写入同一库，预算表外键才成立。
    const sqliteRepo = new SqliteProviderRepository(db);
    const createdProvider = await sqliteRepo.createProvider({
      name: 'DeepSeek 官方',
      vendorPreset: 'deepseek',
      baseUrl:
        options?.providerOverrides?.baseUrl ?? 'https://api.deepseek.example',
      chatCompletionsPath: '/chat/completions',
      modelsPath: '/models',
      enabled: true,
      allowInsecureHttp: options?.providerOverrides?.allowInsecureHttp ?? false,
    });
    const createdModel = await sqliteRepo.createModel({
      providerId: createdProvider.id,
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
    });

    if (options?.withKey ?? true) {
      await keyBackend.storage.set(
        `jarvisai.apikey.${createdProvider.id}`,
        'sk-test-connection01234',
      );
    }

    const harnessKeyStore = new SecureKeyStore(keyBackend);
    const repoProxy = {
      recordProviderHealth: async (
        providerId: string,
        health: { status: string },
      ): Promise<void> => {
        healthRecords.push({ providerId, health });
      },
    } as unknown as ProviderRepository;

    const deps: ConnectionTestDeps = {
      provider: { ...createdProvider, ...options?.providerOverrides },
      model: createdModel,
      price: options?.price === undefined ? PRICE : options.price,
      fxRate: null,
      keyStore: harnessKeyStore,
      budget: harness.budget,
      providerRepo: repoProxy,
      adapter: {
        chatCompletion: async () => {
          throw new Error('测试用例应注入 adapter 行为');
        },
      },
    };
    return { deps, harness };
  }

  it('前置检查：缺 API Key 不发请求', async () => {
    const { deps } = await makeHarness({ withKey: false });
    const result = await testProviderConnection(deps);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('preflight');
      expect(result.field).toBe('apiKey');
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('前置检查：价格未配置不发真实请求', async () => {
    const { deps } = await makeHarness({ price: null });
    const result = await testProviderConnection(deps);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe('price');
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('前置检查：HTTP Base URL 默认拒绝', async () => {
    const { deps } = await makeHarness({
      providerOverrides: {
        baseUrl: 'http://127.0.0.1:8080/v1',
        allowInsecureHttp: false,
      },
    });
    const result = await testProviderConnection(deps);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.field).toBe('baseUrl');
      expect(result.message).toContain('HTTPS');
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('HTTP 特例显式放行后才发起请求（经 adapter）', async () => {
    const { deps } = await makeHarness({
      providerOverrides: {
        baseUrl: 'http://127.0.0.1:8080/v1',
        allowInsecureHttp: true,
      },
    });
    const result = await testProviderConnection({
      ...deps,
      adapter: successAdapter,
    });
    expect(result.ok).toBe(true);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('价格未知（全 0）被预算守护拒绝而不是记 0 成本', async () => {
    const { deps } = await makeHarness({
      price: { ...PRICE, inputPerMtok: 0, outputPerMtok: 0 },
    });
    const result = await testProviderConnection(deps);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('budget');
      expect(result.message).toContain('价格未配置');
    }
  });

  it('成功路径：官方 usage 结算、512 上限、健康 ok、流水 provider 来源', async () => {
    const { deps, harness } = await makeHarness();
    const result = await testProviderConnection({
      ...deps,
      adapter: successAdapter,
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.usageSource).toBe('provider');
      expect(result.providerRequestId).toBe('chatcmpl-9');
      expect(result.usage?.inputTokens).toBe(9);
    }
    expect(harness.healthRecords[0]?.health.status).toBe('ok');
    const logs = await harness.db.getAllAsync('SELECT * FROM api_usage_logs');
    expect(logs).toHaveLength(1);
    expect(logs[0]?.usage_source).toBe('provider');
    expect(logs[0]?.provider_request_id).toBe('chatcmpl-9');
  });

  it('usage 缺失时按估算结算并标记 estimated', async () => {
    const { deps, harness } = await makeHarness();
    const result = await testProviderConnection({
      ...deps,
      adapter: {
        chatCompletion: async () => ({
          content: '只回了内容没回 usage',
          finishReason: 'stop',
          usage: null,
          providerRequestId: null,
          latencyMs: 50,
          toolCalls: [],
        }),
      },
    });
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.usageSource).toBe('estimated');
    }
    const logs = await harness.db.getAllAsync('SELECT * FROM api_usage_logs');
    expect(String(logs[0]?.usage_source)).toBe('estimated');
  });

  it('401 鉴权失败：failed 流水（估算入账）+ 健康 failed + 保留厂商 code', async () => {
    const { deps, harness } = await makeHarness();
    const result = await testProviderConnection({
      ...deps,
      adapter: {
        chatCompletion: async () => {
          throw new ProviderRequestError(
            '鉴权失败。',
            'http',
            401,
            'invalid_api_key',
          );
        },
      },
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('http');
      expect(result.httpStatus).toBe(401);
      expect(result.providerCode).toBe('invalid_api_key');
    }
    const logs = await harness.db.getAllAsync('SELECT * FROM api_usage_logs');
    expect(logs).toHaveLength(1);
    expect(logs[0]?.request_status).toBe('failed');
    expect(String(logs[0]?.usage_source)).toBe('estimated');
    expect(Number(logs[0]?.cost_micro_cny)).toBeGreaterThan(0);
    expect(harness.healthRecords[0]?.health.status).toBe('failed');
  });

  it('402 余额不足与 429 限流分别保留厂商语义', async () => {
    const cases: Array<[number, string]> = [
      [402, 'insufficient_balance'],
      [429, 'rate_limit_exceeded'],
    ];
    for (const [status, code] of cases) {
      const { deps } = await makeHarness();
      const result = await testProviderConnection({
        ...deps,
        adapter: {
          chatCompletion: async () => {
            throw new ProviderRequestError('请求被拒。', 'http', status, code);
          },
        },
      });
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.httpStatus).toBe(status);
        expect(result.providerCode).toBe(code);
      }
    }
  });

  it('超时映射 timeout；取消映射 aborted 且仍结算', async () => {
    const { deps, harness } = await makeHarness();
    const timedOut = await testProviderConnection({
      ...deps,
      adapter: {
        chatCompletion: async () => {
          throw new ProviderRequestError('请求超时（30000ms）。', 'timeout');
        },
      },
    });
    if (!timedOut.ok) {
      expect(timedOut.phase).toBe('timeout');
    }

    const aborted = await testProviderConnection({
      ...deps,
      adapter: {
        chatCompletion: async () => {
          throw new ProviderRequestError('请求已取消。', 'aborted');
        },
      },
    });
    if (!aborted.ok) {
      expect(aborted.phase).toBe('aborted');
    }
    const logs = await harness.db.getAllAsync(
      'SELECT * FROM api_usage_logs WHERE request_status = ?',
      ['aborted'],
    );
    expect(logs).toHaveLength(1);
  });

  it('预算耗尽：budget 阶段拒绝，真实请求零发起', async () => {
    const { deps, harness } = await makeHarness();
    await harness.db.runAsync(
      `INSERT INTO api_usage_logs
        (id, created_at, period_id, ledger, entry_source, request_status,
         usage_source, provider_name, model_name, api_model_id,
         original_currency, original_amount_micro, cost_micro_cny)
       VALUES ('u1', ?, 'bp_dev_once', 'dev', 'app', 'success', 'provider',
               'P', 'M', 'm', 'CNY', 30000000, 30000000)`,
      [Date.now()],
    );
    const result = await testProviderConnection({
      ...deps,
      adapter: successAdapter,
    });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.phase).toBe('budget');
      expect(result.message).toContain('已用尽');
    }
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('连接测试后全局预算共享：同一账本上叠加消耗', async () => {
    const first = await makeHarness();
    await testProviderConnection({ ...first.deps, adapter: successAdapter });
    const statusAfter = await first.harness.budget.status();
    expect(statusAfter.usedMicroCny).toBeGreaterThan(0);

    // 第二次测试复用同一账本；即使换成另一家也没法绕过 20 元窗口。
    await testProviderConnection({
      ...first.deps,
      provider: { ...first.deps.provider, name: '另一家' },
      adapter: successAdapter,
    });
    const statusFinal = await first.harness.budget.status();
    expect(statusFinal.usedMicroCny).toBeGreaterThan(statusAfter.usedMicroCny);
  });
});
