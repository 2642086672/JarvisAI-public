import { describe, expect, it } from '@jest/globals';
import { resolveModelForTier, shouldBypassPlanning } from '@/services/jai/modelTierRouter';
import type { ResolvedSelection } from '@/services/ai/modelSelection';
import type { ProviderRepository } from '@/services/repositories/contracts';
import type { SecureKeyStore } from '@/services/security/apiKeyStore';
import type { ModelConfig, PriceEntry, ProviderConfig } from '@/types/provider';

function makeProvider(id: string): ProviderConfig {
  return {
    id,
    name: `Provider-${id}`,
    vendorPreset: 'openai',
    protocol: 'openai_chat',
    baseUrl: 'https://api.example.com/v1',
    chatCompletionsPath: '/chat/completions',
    modelsPath: '/models',
    enabled: true,
    serviceType: 'pay_as_you_go',
    presetKey: null,
    allowInsecureHttp: false,
    supportsStream: true,
    supportsUsage: true,
    supportsStreamUsage: true,
    supportsModelsEndpoint: true,
    health: { status: 'unknown', checkedAt: null, latencyMs: null, errorCode: null },
    sortOrder: 0,
    createdAt: 1,
    updatedAt: 1,
  };
}

function makeModel(id: string, providerId: string, apiModelId: string): ModelConfig {
  return {
    id,
    providerId,
    displayName: apiModelId,
    apiModelId,
    roleTag: null,
    enabled: true,
    contextWindowTokens: 32000,
    maxOutputTokens: 2048,
    maxTokensField: 'max_tokens',
    thinkingMode: 'omit',
    supportsTemperature: true,
    supportsImages: false,
    supportsTools: true,
    reasoningOptions: null,
    defaultThinkingLevel: null,
    metadataSource: 'manual',
    metadataUpdatedAt: null,
    metadataVerifiedAt: null,
    contextStatus: null,
    reasoningStatus: null,
    isUserModified: false,
    metadataNote: null,
    firstReplyDelayMs: 0,
    idleTimeoutMs: 0,
    createdAt: 1,
    updatedAt: 1,
  };
}

function makePrice(modelId: string): PriceEntry {
  return {
    id: `price-${modelId}`,
    modelId,
    timeBand: 'all_day',
    currency: 'CNY',
    inputPerMtok: 1,
    cacheHitPerMtok: 0,
    outputPerMtok: 2,
    cacheWritePerMtok: null,
    effectiveFrom: 1,
    sourceType: 'manual',
    sourceNote: '',
    priceSource: null,
    priceStatus: null,
    createdAt: 1,
  };
}

describe('JAI modelTierRouter', () => {
  const p1 = makeProvider('p1');
  const primaryModel = makeModel('m-primary', 'p1', 'gpt-4o');
  const fastModel = makeModel('m-fast', 'p1', 'gpt-4o-mini');

  const primarySelection: ResolvedSelection = {
    provider: p1,
    model: primaryModel,
    price: makePrice('m-primary'),
    fxRate: null,
  };

  function makeRepo(opts: { fastPrice?: PriceEntry | null } = {}): ProviderRepository {
    return {
      listProviders: async () => [p1],
      listModels: async () => [primaryModel, fastModel],
      getModel: async (id: string) =>
        id === 'm-fast' ? fastModel : id === 'm-primary' ? primaryModel : null,
      getActivePrice: async (id: string) =>
        id === 'm-fast'
          ? (opts.fastPrice === undefined ? makePrice('m-fast') : opts.fastPrice)
          : makePrice('m-primary'),
      getUsdCnyRate: async () => null,
      getDefaultModelId: async () => 'm-primary',
      getDefaultProviderId: async () => 'p1',
    } as unknown as ProviderRepository;
  }

  function makeKeyStore(hasKey = true): SecureKeyStore {
    return {
      hasApiKey: async () => hasKey,
      readApiKey: async () => (hasKey ? 'sk-test' : null),
    } as unknown as SecureKeyStore;
  }

  it('bypasses planning only for direct_chat', () => {
    expect(shouldBypassPlanning('direct_chat')).toBe(true);
    expect(shouldBypassPlanning('memory_qa')).toBe(false);
    expect(shouldBypassPlanning('plan_and_act')).toBe(false);
  });

  it('routes fast tier to fastModelRef when configured and valid', async () => {
    const res = await resolveModelForTier({
      providerRepo: makeRepo(),
      keyStore: makeKeyStore(true),
      primarySelection,
      jaiSettings: { enabled: true, fastModelRef: 'm-fast' },
      tier: 'fast',
    });

    expect(res.usedFastModel).toBe(true);
    expect(res.selection.model.id).toBe('m-fast');
  });

  it('always uses primary model for primary tier or when fastModelRef is null/invalid', async () => {
    const primaryRes = await resolveModelForTier({
      providerRepo: makeRepo(),
      keyStore: makeKeyStore(true),
      primarySelection,
      jaiSettings: { enabled: true, fastModelRef: 'm-fast' },
      tier: 'primary',
    });
    expect(primaryRes.usedFastModel).toBe(false);
    expect(primaryRes.selection.model.id).toBe('m-primary');

    const missingPriceRes = await resolveModelForTier({
      providerRepo: makeRepo({ fastPrice: null }),
      keyStore: makeKeyStore(true),
      primarySelection,
      jaiSettings: { enabled: true, fastModelRef: 'm-fast' },
      tier: 'fast',
    });
    expect(missingPriceRes.usedFastModel).toBe(false);
    expect(missingPriceRes.selection.model.id).toBe('m-primary');
  });
});
