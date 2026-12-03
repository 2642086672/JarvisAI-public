import { describe, expect, it, jest } from '@jest/globals';
import type { BudgetGuard } from '@/services/budget/budgetGuard';
import type { ProviderRepository } from '@/services/repositories/contracts';
import type { SecureKeyStore } from '@/services/security/apiKeyStore';
import type { OpenAICompatibleAdapter } from '@/services/providers/openAICompatibleAdapter';
import {
  MAX_AI_SUMMARY_CHARS,
  MemoryOrganizer,
  buildOverviewPrompt,
  explainRejection,
  hasNovelNumbers,
  numericTokens,
  parseModelOutput,
  parseModelOutputDetailed,
  validateCategory,
} from '@/services/ai/memoryOrganizer';
import type { JmeOverview, JmeOverviewCategory } from '@/types/jmeOverview';
import type { ModelConfig, PriceEntry, ProviderConfig } from '@/types/provider';

const PROVIDER = {
  id: 'prv_1',
  name: 'DeepSeek',
  vendorPreset: 'deepseek',
  protocol: 'openai_chat',
  baseUrl: 'https://api.example.invalid',
  chatCompletionsPath: '/chat/completions',
  modelsPath: '/models',
  enabled: true,
  serviceType: 'pay_as_you_go',
  presetKey: 'deepseek',
  allowInsecureHttp: false,
  supportsStream: true,
  supportsUsage: true,
  supportsStreamUsage: true,
  supportsModelsEndpoint: true,
  health: { status: 'ok', checkedAt: 0, latencyMs: 10, errorCode: null },
  sortOrder: 0,
  createdAt: 0,
  updatedAt: 0,
} as unknown as ProviderConfig;

const MODEL = {
  id: 'mdl_1',
  providerId: 'prv_1',
  apiModelId: 'deepseek-chat',
  displayName: 'DeepSeek Chat',
  roleTag: null,
  enabled: true,
  contextWindowTokens: 64_000,
  maxOutputTokens: 8_000,
  maxTokensField: 'max_tokens',
  thinkingMode: 'omit',
  supportsTemperature: true,
  supportsImages: false,
  supportsTools: false,
  reasoningOptions: null,
  defaultThinkingLevel: null,
  metadataSource: null,
  metadataUpdatedAt: null,
  metadataVerifiedAt: null,
  contextStatus: null,
  reasoningStatus: null,
  isUserModified: false,
  metadataNote: null,
  firstReplyDelayMs: 30_000,
  idleTimeoutMs: 60_000,
  createdAt: 0,
  updatedAt: 0,
} as unknown as ModelConfig;

const PRICE = {
  id: 'price_1',
  modelId: 'mdl_1',
  timeBand: 'all_day',
  currency: 'CNY',
  inputPerMtok: 1,
  outputPerMtok: 2,
  cacheHitPerMtok: null,
  cacheWritePerMtok: null,
  effectiveFrom: 0,
  sourceType: 'manual',
  sourceNote: null,
  priceSource: null,
  priceStatus: null,
  createdAt: 0,
} as unknown as PriceEntry;

function category(
  key: string,
  title: string,
  overrides: Partial<JmeOverviewCategory> = {},
): JmeOverviewCategory {
  return {
    key,
    title,
    summary: `${title}原文摘录`,
    item_count: 1,
    items: [
      {
        memory_id: `${key}-m1`,
        memory_type: 'SEMANTIC',
        excerpt: '用户喜欢跑步',
        created_at: '2026-11-17T02:00:00Z',
        updated_at: '2026-11-17T02:00:00Z',
      },
    ],
    truncated: false,
    uncertain: false,
    conflicts: [],
    available: true,
    ...overrides,
  };
}

function overview(overrides: Partial<JmeOverview> = {}): JmeOverview {
  return {
    generated_at: '2026-11-18T08:00:00Z',
    source_version: 'v1',
    eligible_count: 1,
    excluded_count: 0,
    excluded_reasons: {},
    recent_days: 30,
    recent_min_importance: 6.5,
    categories: [
      category('profile', '个人画像'),
      category('interests', '兴趣与偏好'),
    ],
    ai_enhanced: false,
    ...overrides,
  };
}

function providerRepo(
  overrides: Partial<ProviderRepository> = {},
): ProviderRepository {
  return {
    listProviders: jest.fn(async () => [PROVIDER]),
    getProvider: jest.fn(async () => PROVIDER),
    getModel: jest.fn(async () => MODEL),
    listModels: jest.fn(async () => [MODEL]),
    getActivePrice: jest.fn(async () => PRICE),
    getUsdCnyRate: jest.fn(async () => null),
    getDefaultModelId: jest.fn(async () => 'mdl_1'),
    ...overrides,
  } as unknown as ProviderRepository;
}

function budget(overrides: Partial<BudgetGuard> = {}): BudgetGuard {
  return {
    reserve: jest.fn(async () => ({
      id: 'rsv_1',
      reservedMicroCny: 1000,
      periodId: 'p1',
    })),
    settle: jest.fn(async () => ({
      costMicroCny: 250,
      originalCurrency: 'CNY' as const,
      originalAmountMicro: 250,
      usageSource: 'provider' as const,
      requestStatus: 'success' as const,
    })),
    ...overrides,
  } as unknown as BudgetGuard;
}

function keyStore(key: string | null = 'sk-test'): SecureKeyStore {
  return { readApiKey: jest.fn(async () => key) } as unknown as SecureKeyStore;
}

function adapter(
  content: string,
  extra: Record<string, unknown> = {},
): Pick<OpenAICompatibleAdapter, 'chatCompletion'> {
  return {
    chatCompletion: jest.fn(async () => ({
      content,
      finishReason: 'stop',
      usage: {
        inputTokens: 100,
        outputTokens: 50,
        cachedInputTokens: 0,
        reasoningTokens: 0,
      },
      providerRequestId: 'req_1',
      latencyMs: 900,
      ...extra,
    })),
  } as unknown as Pick<OpenAICompatibleAdapter, 'chatCompletion'>;
}

async function organizeWith(
  content: string,
  options: {
    repo?: ProviderRepository;
    store?: SecureKeyStore;
    guard?: BudgetGuard;
    input?: JmeOverview;
    extra?: Record<string, unknown>;
  } = {},
) {
  const organizer = new MemoryOrganizer({
    providerRepo: options.repo ?? providerRepo(),
    keyStore: options.store ?? keyStore(),
    budget: options.guard ?? budget(),
    adapter: adapter(content, options.extra ?? {}),
    timeoutMs: 5_000,
  });
  return organizer.organize(options.input ?? overview());
}

describe('memory organizer · helpers', () => {
  it('extracts multi-digit numbers only', () => {
    expect(numericTokens('有 3 条记忆，2026 年，1 个')).toEqual(['2026']);
  });

  it('flags numbers the sources never contained', () => {
    expect(hasNovelNumbers('用户在 2026 年入职', ['用户已入职'])).toBe(true);
    expect(hasNovelNumbers('用户在 2026 年入职', ['用户 2026 年入职'])).toBe(false);
  });

  it('parses plain JSON', () => {
    expect(
      parseModelOutput(
        '{"categories":[{"key":"profile","summary":"说明","memory_ids":["a"]}]}',
      )?.[0]?.key,
    ).toBe('profile');
  });

  it('parses fenced JSON', () => {
    expect(
      parseModelOutput(
        '```json\n{"categories":[{"key":"profile","summary":"说明","memory_ids":["a"]}]}\n```',
      )?.[0]?.summary,
    ).toBe('说明');
  });

  it('rejects non-JSON output', () => {
    expect(parseModelOutput('这不是 JSON')).toBeNull();
  });

  it('explains an empty response', () => {
    const outcome = parseModelOutputDetailed('   ');
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toContain('空内容');
    }
  });

  it('names truncation as the likely cause', () => {
    const outcome = parseModelOutputDetailed('{"categories":[{"key":"profile"');
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toContain('截断');
    }
  });

  it('reports the top-level keys it actually got', () => {
    const outcome = parseModelOutputDetailed('{"summary":"x","items":[]}');
    expect(outcome.ok).toBe(false);
    if (!outcome.ok) {
      expect(outcome.reason).toContain('categories');
      expect(outcome.reason).toContain('summary');
    }
  });

  it('accepts alternative field names', () => {
    const rows = parseModelOutput(
      JSON.stringify({
        categories: [{ category: 'profile', text: '说明', memoryIds: ['a'] }],
      }),
    );
    expect(rows?.[0]?.key).toBe('profile');
    expect(rows?.[0]?.memoryIds).toEqual(['a']);
  });

  it('repairs trailing commas', () => {
    expect(
      parseModelOutput(
        '{"categories":[{"key":"profile","summary":"说明","memory_ids":["a"],},]}',
      )?.[0]?.key,
    ).toBe('profile');
  });

  it('rejects a summary citing an unknown id', () => {
    expect(
      validateCategory(
        { key: 'profile', summary: '说明', memoryIds: ['not-real'] },
        category('profile', '个人画像'),
      ),
    ).toBeNull();
  });

  it('rejects an overlong summary', () => {
    expect(
      validateCategory(
        {
          key: 'profile',
          summary: 'x'.repeat(MAX_AI_SUMMARY_CHARS + 1),
          memoryIds: ['profile-m1'],
        },
        category('profile', '个人画像'),
      ),
    ).toBeNull();
  });

  it('accepts a traceable summary', () => {
    expect(
      validateCategory(
        { key: 'profile', summary: '用户有跑步的习惯', memoryIds: ['profile-m1'] },
        category('profile', '个人画像'),
      ),
    ).toBe('用户有跑步的习惯');
  });

  it('explains why a row was rejected', () => {
    const target = category('profile', '个人画像');
    expect(
      explainRejection({ key: 'profile', summary: '', memoryIds: ['profile-m1'] }, target),
    ).toBe('摘要为空');
    expect(
      explainRejection({ key: 'profile', summary: '不错', memoryIds: [] }, target),
    ).toBe('未引用任何 memory_id');
    expect(
      explainRejection(
        { key: 'profile', summary: '不错', memoryIds: ['fake'] },
        target,
      ),
    ).toBe('引用了不存在的 memory_id');
  });

  it('puts memory ids and excerpts into the prompt', () => {
    const prompt = buildOverviewPrompt(overview());
    expect(prompt).toContain('profile-m1');
    expect(prompt).toContain('用户喜欢跑步');
  });
});

describe('memory organizer · end to end', () => {
  it('adopts a valid model summary', async () => {
    const outcome = await organizeWith(
      JSON.stringify({
        categories: [
          { key: 'profile', summary: '用户有跑步的习惯', memory_ids: ['profile-m1'] },
        ],
      }),
    );
    expect(outcome.enhanced).toBe(true);
    expect(outcome.acceptedCategories).toBe(1);
    const profile = outcome.overview.categories[0]!;
    expect(profile.ai_summary).toBe('用户有跑步的习惯');
    expect(profile.summary).toBe('个人画像原文摘录');
    expect(outcome.overview.ai_enhanced).toBe(true);
    expect(outcome.model).toBe('DeepSeek Chat');
  });

  it('keeps the deterministic summary when the model invents a fact', async () => {
    const outcome = await organizeWith(
      JSON.stringify({
        categories: [
          {
            key: 'profile',
            summary: '用户在 2019 年搬到上海',
            memory_ids: ['profile-m1'],
          },
        ],
      }),
    );
    expect(outcome.enhanced).toBe(false);
    expect(outcome.failure).toBe('invalid_output');
    expect(outcome.overview.categories[0]?.ai_summary).toBeUndefined();
  });

  it('keeps the deterministic summary when the model cites a fake id', async () => {
    const outcome = await organizeWith(
      JSON.stringify({
        categories: [
          { key: 'profile', summary: '用户喜欢跑步', memory_ids: ['invented-id'] },
        ],
      }),
    );
    expect(outcome.enhanced).toBe(false);
    expect(outcome.failure).toBe('invalid_output');
  });

  it('falls back when no API key is stored', async () => {
    const outcome = await organizeWith('{}', { store: keyStore(null) });
    expect(outcome.enhanced).toBe(false);
    expect(outcome.failure).toBe('no_api_key');
    expect(outcome.overview.ai_enhanced).toBe(false);
  });

  it('falls back when no model is configured', async () => {
    const outcome = await organizeWith('{}', {
      repo: providerRepo({
        listProviders: jest.fn(async () => []),
        getDefaultModelId: jest.fn(async () => null),
      }),
    });
    expect(outcome.enhanced).toBe(false);
    expect(outcome.failure).toBe('no_model');
  });

  it('falls back when the model has no price', async () => {
    const outcome = await organizeWith('{}', {
      repo: providerRepo({ getActivePrice: jest.fn(async () => null) }),
    });
    expect(outcome.enhanced).toBe(false);
    expect(outcome.failure).toBe('price_missing');
  });

  it('falls back when the budget refuses the reservation', async () => {
    const outcome = await organizeWith('{}', {
      guard: budget({
        reserve: jest.fn(async () => {
          throw new Error('budget exhausted');
        }),
      }),
    });
    expect(outcome.enhanced).toBe(false);
    expect(outcome.failure).toBe('budget');
  });

  it('falls back when the provider call fails', async () => {
    const organizer = new MemoryOrganizer({
      providerRepo: providerRepo(),
      keyStore: keyStore(),
      budget: budget(),
      adapter: {
        chatCompletion: jest.fn(async () => {
          throw new Error('network down');
        }),
      } as unknown as Pick<OpenAICompatibleAdapter, 'chatCompletion'>,
      timeoutMs: 5_000,
    });
    const outcome = await organizer.organize(overview());
    expect(outcome.enhanced).toBe(false);
    expect(outcome.failure).toBe('request_failed');
    expect(outcome.overview.categories[0]?.summary).toBe('个人画像原文摘录');
  });

  it('reports the adapter reason for an empty reply', async () => {
    const outcome = await organizeWith('', {
      extra: { emptyReason: '模型把 800 个 token 用于推理，正文被截断' },
    });
    expect(outcome.enhanced).toBe(false);
    expect(outcome.diagnostic).toContain('推理');
  });

  it('does not call the model when there is nothing to organize', async () => {
    const chatCompletion = jest.fn();
    const organizer = new MemoryOrganizer({
      providerRepo: providerRepo(),
      keyStore: keyStore(),
      budget: budget(),
      adapter: { chatCompletion } as unknown as Pick<
        OpenAICompatibleAdapter,
        'chatCompletion'
      >,
    });
    const outcome = await organizer.organize(
      overview({ eligible_count: 0, categories: [] }),
    );
    expect(chatCompletion).not.toHaveBeenCalled();
    expect(outcome.costMicroCny).toBe(0);
  });

  it('does not retry a reasoning model at all', async () => {
    const calls: (number | null)[] = [];
    const organizer = new MemoryOrganizer({
      providerRepo: providerRepo({
        getModel: jest.fn(async () => ({
          ...MODEL,
          roleTag: 'reasoning' as const,
        })),
        listModels: jest.fn(async () => [
          { ...MODEL, roleTag: 'reasoning' as const },
        ]),
      }),
      keyStore: keyStore(),
      budget: budget(),
      adapter: {
        chatCompletion: jest.fn(
          async (
            _e: unknown,
            _k: unknown,
            spec: { maxOutputTokens: number | null },
          ) => {
            calls.push(spec.maxOutputTokens);
            return {
              content: '',
              finishReason: 'length',
              usage: null,
              providerRequestId: null,
              latencyMs: 10,
              emptyReason: '模型把全部 token 用于推理，正文被截断',
            };
          },
        ),
      } as unknown as Pick<OpenAICompatibleAdapter, 'chatCompletion'>,
      timeoutMs: 5_000,
    });

    const outcome = await organizer.organize(overview());
    expect(outcome.enhanced).toBe(false);
    // 推理模型不下发上限，也不重试：重试只会再花一次推理费用。
    expect(calls).toEqual([null]);
    expect(outcome.overview.categories[0]?.summary).toBe('个人画像原文摘录');
  });

  it('never sends a token cap to a reasoning model', async () => {
    const seen: (number | null)[] = [];
    const organizer = new MemoryOrganizer({
      providerRepo: providerRepo({
        getModel: jest.fn(async () => ({
          ...MODEL,
          roleTag: 'reasoning' as const,
        })),
        listModels: jest.fn(async () => [
          { ...MODEL, roleTag: 'reasoning' as const },
        ]),
      }),
      keyStore: keyStore(),
      budget: budget(),
      adapter: {
        chatCompletion: jest.fn(
          async (
            _e: unknown,
            _k: unknown,
            spec: { maxOutputTokens: number | null },
          ) => {
            seen.push(spec.maxOutputTokens);
            return {
              content: '{"categories":[]}',
              finishReason: 'stop',
              usage: null,
              providerRequestId: null,
              latencyMs: 10,
            };
          },
        ),
      } as unknown as Pick<OpenAICompatibleAdapter, 'chatCompletion'>,
    });

    await organizer.organize(overview());
    // null = 不下发 max_tokens，由供应商决定。
    expect(seen[0]).toBeNull();
  });

  it('retries a truncated ordinary model without a cap', async () => {
    const caps: (number | null)[] = [];
    const organizer = new MemoryOrganizer({
      providerRepo: providerRepo(),
      keyStore: keyStore(),
      budget: budget(),
      adapter: {
        chatCompletion: jest.fn(
          async (
            _e: unknown,
            _k: unknown,
            spec: { maxOutputTokens: number | null },
          ) => {
            caps.push(spec.maxOutputTokens);
            if (caps.length === 1) {
              return {
                content: '',
                finishReason: 'length',
                usage: null,
                providerRequestId: null,
                latencyMs: 10,
                emptyReason: '输出达到 token 上限',
              };
            }
            return {
              content: JSON.stringify({
                categories: [
                  {
                    key: 'profile',
                    summary: '用户有跑步的习惯',
                    memory_ids: ['profile-m1'],
                  },
                ],
              }),
              finishReason: 'stop',
              usage: null,
              providerRequestId: null,
              latencyMs: 10,
            };
          },
        ),
      } as unknown as Pick<OpenAICompatibleAdapter, 'chatCompletion'>,
    });

    const outcome = await organizer.organize(overview());
    expect(outcome.enhanced).toBe(true);
    expect(caps).toHaveLength(2);
    expect(typeof caps[0]).toBe('number');
    expect(caps[1]).toBeNull();
  });

  it('keeps the deterministic summary when the retry is still empty', async () => {
    const organizer = new MemoryOrganizer({
      providerRepo: providerRepo({
        getModel: jest.fn(async () => ({
          ...MODEL,
          roleTag: 'reasoning' as const,
        })),
        listModels: jest.fn(async () => [
          { ...MODEL, roleTag: 'reasoning' as const },
        ]),
      }),
      keyStore: keyStore(),
      budget: budget(),
      adapter: {
        chatCompletion: jest.fn(
          async (_e: unknown, _k: unknown, spec: { maxOutputTokens: number }) => ({
            content: '',
            finishReason: 'length',
            usage: {
              inputTokens: 100,
              outputTokens: spec.maxOutputTokens,
              cachedInputTokens: 0,
              reasoningTokens: spec.maxOutputTokens,
            },
            providerRequestId: null,
            latencyMs: 10,
            emptyReason: '模型把全部 token 用于推理，正文被截断',
          }),
        ),
      } as unknown as Pick<OpenAICompatibleAdapter, 'chatCompletion'>,
    });

    const outcome = await organizer.organize(overview());
    expect(outcome.enhanced).toBe(false);
    expect(outcome.diagnostic).toContain('推理');
    expect(outcome.overview.categories[0]?.summary).toBe('个人画像原文摘录');
  });

  it('does not retry when the reply was simply empty without truncation', async () => {
    const chatCompletion = jest.fn(async () => ({
      content: '',
      finishReason: 'stop',
      usage: null,
      providerRequestId: null,
      latencyMs: 10,
      emptyReason: 'message.content 为空白',
    }));

    const organizer = new MemoryOrganizer({
      providerRepo: providerRepo(),
      keyStore: keyStore(),
      budget: budget(),
      adapter: {
        chatCompletion,
      } as unknown as Pick<OpenAICompatibleAdapter, 'chatCompletion'>,
    });

    const outcome = await organizer.organize(overview());
    expect(outcome.enhanced).toBe(false);
    expect(chatCompletion).toHaveBeenCalledTimes(1);
  });

  it('never mutates the memory ids or excerpts', async () => {
    const input = overview();
    const outcome = await organizeWith(
      JSON.stringify({
        categories: [
          { key: 'interests', summary: '用户喜欢跑步', memory_ids: ['interests-m1'] },
        ],
      }),
      { input },
    );
    expect(outcome.overview.categories[1]?.items).toEqual(
      input.categories[1]?.items,
    );
    expect(outcome.overview.categories[1]?.item_count).toBe(1);
  });
});
