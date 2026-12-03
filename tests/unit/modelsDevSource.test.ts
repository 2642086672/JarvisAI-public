import { describe, expect, it } from '@jest/globals';
import {
  matchModelsDevEntry,
  normalizeModelsDevMetadata,
  parseModelsDevCatalog,
} from '@/services/providers/modelsDevSource';
import type { ProviderConfig } from '@/types/provider';

const provider = (overrides: Partial<ProviderConfig>): ProviderConfig => ({
  id: 'prv_1',
  name: 'P',
  vendorPreset: 'custom',
  protocol: 'openai_chat',
  baseUrl: 'https://example.com',
  chatCompletionsPath: '/chat/completions',
  modelsPath: '/models',
  enabled: true,
  serviceType: 'pay_as_you_go',
  presetKey: 'deepseek',
  allowInsecureHttp: false,
  supportsStream: true,
  supportsUsage: true,
  supportsStreamUsage: false,
  supportsModelsEndpoint: true,
  health: { status: 'unknown', checkedAt: null, latencyMs: null, errorCode: null },
  sortOrder: 0,
  createdAt: 0,
  updatedAt: 0,
  ...overrides,
});

/** models.dev 已验证结构的最小 fixture。 */
const FIXTURE = {
  deepseek: {
    id: 'deepseek',
    name: 'DeepSeek',
    api: 'https://api.deepseek.com',
    doc: 'https://api-docs.deepseek.com',
    models: {
      'deepseek-chat': {
        id: 'deepseek-chat',
        name: 'DeepSeek Chat',
        family: 'deepseek',
        attachment: false,
        reasoning: false,
        tool_call: true,
        limit: { context: 131072, output: 8192 },
        cost: { input: 0.28, output: 0.42, cache_read: 0.028 },
      },
      'deepseek-reasoner': {
        id: 'deepseek-reasoner',
        name: 'DeepSeek Reasoner',
        family: 'deepseek-thinking',
        reasoning: true,
        reasoning_options: [{ type: 'effort', values: ['low', 'high', 'max'] }],
        tool_call: true,
        limit: { context: 131072, output: 65536 },
        cost: { input: 0.28, output: 0.42 },
      },
    },
  },
  'opencode-go': {
    id: 'opencode-go',
    name: 'OpenCode Go',
    models: {
      'opencode-go/deepseek-chat': {
        id: 'deepseek-chat',
        name: 'DeepSeek Chat (Go)',
        canonical_model_id: 'deepseek/deepseek-chat',
        reasoning: false,
        tool_call: true,
        limit: { context: 131072, output: 8192 },
      },
    },
  },
  zhipuai: {
    id: 'zhipuai',
    name: 'Zhipu',
    models: {
      'glm-5.3-flash': {
        id: 'glm-5.3-flash',
        name: 'GLM-5.3 Flash',
        attachment: true,
        reasoning: true,
        reasoning_options: [{ type: 'toggle' }],
        tool_call: true,
        limit: { context: 1000000, output: 131072 },
        cost: { input: 0.165, output: 0.55, cache_read: 0.0319 },
      },
    },
  },
  openai: {
    id: 'openai',
    name: 'OpenAI',
    models: {
      'gpt-4o': {
        id: 'gpt-4o',
        name: 'GPT-4o',
        attachment: true,
        tool_call: true,
        limit: { context: 128000, output: 16384 },
        cost: { input: 2.5, output: 10, cache_read: 1.25 },
      },
    },
  },
};

describe('models.dev 目录解析', () => {
  const catalog = parseModelsDevCatalog(FIXTURE);

  it('按 provider slug 建立索引并解析模型字段', () => {
    expect(catalog.size).toBe(4);
    const deepseek = catalog.get('deepseek');
    expect(deepseek).toBeDefined();
    const chat = deepseek?.models.get('deepseek-chat');
    expect(chat?.name).toBe('DeepSeek Chat');
    expect(chat?.context).toBe(131072);
    expect(chat?.maxOutput).toBe(8192);
    expect(chat?.toolCall).toBe(true);
    expect(chat?.cost).toEqual({
      input: 0.28,
      output: 0.42,
      cacheRead: 0.028,
      cacheWrite: null,
    });
  });

  it('reasoning_options 保留原始标度，不强加统一等级', () => {
    const reasoner = catalog.get('deepseek')?.models.get('deepseek-reasoner');
    expect(reasoner?.reasoning).toBe(true);
    expect(reasoner?.reasoningOptions).toEqual([
      { type: 'effort', values: ['low', 'high', 'max'] },
    ]);
    const glm = catalog.get('zhipuai')?.models.get('glm-5.3-flash');
    expect(glm?.reasoningOptions).toEqual([{ type: 'toggle' }]);
  });

  it('忽略嵌入模型与结构异常的条目', () => {
    const parsed = parseModelsDevCatalog({
      x: { models: { embed: { id: 'embed', type: 'embedding' } } },
      y: 'not-an-object',
      z: { models: {} },
    });
    expect(parsed.size).toBe(0);
  });
});

describe('Provider + API Model ID 精确匹配', () => {
  const catalog = parseModelsDevCatalog(FIXTURE);

  it('同一 API Model ID 在不同 Provider 下互不串价', () => {
    const deepseekMatch = matchModelsDevEntry(
      catalog,
      provider({ presetKey: 'deepseek' }),
      { apiModelId: 'deepseek-chat' },
    );
    expect(deepseekMatch?.providerSlug).toBe('deepseek');
    expect(deepseekMatch?.model.cost?.input).toBe(0.28);

    const opencodeMatch = matchModelsDevEntry(
      catalog,
      provider({ presetKey: 'opencode_go', serviceType: 'subscription' }),
      { apiModelId: 'deepseek-chat' },
    );
    // opencode-go 的 key 前缀形式不在精确 key 匹配里命中；回退 canonical 尾段。
    expect(opencodeMatch?.providerSlug).toBe('opencode-go');
    expect(opencodeMatch?.model.cost).toBeNull();
  });

  it('按显示名称不会误匹配', () => {
    const byName = matchModelsDevEntry(
      catalog,
      provider({ presetKey: 'deepseek' }),
      { apiModelId: 'DeepSeek Chat' },
    );
    expect(byName).toBeNull();
  });

  it('未知 preset 或空模型 ID 不匹配', () => {
    expect(
      matchModelsDevEntry(catalog, provider({ presetKey: 'custom_openai' }), {
        apiModelId: 'deepseek-chat',
      }),
    ).toBeNull();
    expect(
      matchModelsDevEntry(catalog, provider({ presetKey: 'deepseek' }), {
        apiModelId: '  ',
      }),
    ).toBeNull();
  });

  it('规范化：USD、third_party、能力与限额', () => {
    const match = matchModelsDevEntry(catalog, provider({}), {
      apiModelId: 'deepseek-reasoner',
    });
    expect(match).not.toBeNull();
    if (match === null) return;
    const normalized = normalizeModelsDevMetadata(match);
    expect(normalized.contextWindowTokens).toBe(131072);
    expect(normalized.maxOutputTokens).toBe(65536);
    expect(normalized.supportsTools).toBe(true);
    expect(normalized.price?.currency).toBe('USD');
    expect(normalized.price?.status).toBe('third_party');
    expect(normalized.price?.inputPerMtok).toBe(0.28);
  });
});
