import { create } from 'zustand';
import type { Id } from '@/types/jarvis-contracts';
import type {
  FxRate,
  ModelConfig,
  NewModelInput,
  NewPriceInput,
  NewProviderInput,
  PriceEntry,
  ProviderConfig,
  ProviderUpdateInput,
} from '@/types/provider';
import type { BudgetStatus } from '@/services/budget/budgetGuard';
import { getBudgetGuard } from '@/services/budget/budgetProvider';
import {
  getSecureKeyStore,
} from '@/services/security/apiKeyStore';
import type { ProviderRepository } from '@/services/repositories/contracts';
import {
  getProviderRepository,
  initializeProviderRepository,
} from '@/services/repositories/providerRepositoryProvider';
import { testProviderConnection } from '@/services/providers/providerConnectionTester';
import {
  getCatalogEntry,
  presetModelToNewModel,
  presetPriceToNewPrice,
} from '@/services/providers/providerCatalog';
import { fetchProviderModels } from '@/services/providers/providerModelFetcher';
import {
  ModelMetadataService,
  type ModelMetadataSyncSummary,
} from '@/services/providers/modelMetadataService';
import { validateModelConfig } from '@/services/providers/providerValidator';
import { logger } from '@/utils/logger';

/**
 * Provider 管理 Store。
 *
 * 任何 API Key 都不出现在 state / persist / 日志里：
 * keyStatus 只保存“已保存”布尔与脱敏尾部预览。
 */

export type ProviderTestSummary =
  | { state: 'running' }
  | {
      state: 'success';
      latencyMs: number;
      costMicroCny: number;
      usageSource: 'provider' | 'estimated';
      usage: {
        inputTokens: number;
        outputTokens: number;
        cachedInputTokens: number;
        reasoningTokens: number;
      } | null;
      contentPreview: string;
      providerRequestId: string | null;
      checkedAt: number;
    }
  | {
      state: 'failed';
      phase: string;
      message: string;
      httpStatus: number | null;
      providerCode: string | null;
      checkedAt: number;
    };

export type KeyStatus = { saved: boolean; maskedTail: string | null };

type ProviderState = {
  providers: ProviderConfig[];
  modelsByProvider: Record<Id, ModelConfig[]>;
  pricesByModel: Record<Id, PriceEntry | null>;
  defaultProviderId: Id | null;
  defaultModelId: Id | null;
  /** T1.6.2：最近使用的模型（最新在前）。 */
  recentModelIds: Id[];
  fxRate: FxRate | null;
  keyStatus: Record<Id, KeyStatus>;
  budget: BudgetStatus | null;
  isLoaded: boolean;
  isLoading: boolean;
  isSaving: boolean;
  isTesting: Record<Id, boolean>;
  lastTest: Record<Id, ProviderTestSummary>;
  error: string | null;

  hydrate: (force?: boolean) => Promise<void>;
  refreshBudget: () => Promise<void>;
  createProvider: (
    input: NewProviderInput,
    pastedKey: string | null,
  ) => Promise<Id | null>;
  updateProvider: (
    input: ProviderUpdateInput,
    replacementKey: string | null,
  ) => Promise<boolean>;
  deleteProvider: (id: Id) => Promise<void>;
  setProviderEnabled: (id: Id, enabled: boolean) => Promise<void>;
  setDefaultProvider: (id: Id | null) => Promise<void>;
  setDefaultModel: (id: Id | null) => Promise<void>;
  loadRecents: () => Promise<void>;
  /** T1.6.2：请求服务商模型列表（用户主动触发；失败不清空已保存模型）。 */
  fetchModelsForProvider: (
    providerId: Id,
  ) => Promise<
    | { ok: true; modelIds: string[] }
    | {
        ok: false;
        phase: string;
        message: string;
        httpStatus: number | null;
        providerCode: string | null;
      }
  >;
  /** T1.8：从公开模型目录同步元数据（用户主动触发，不发 AI 请求）。 */
  syncProviderMetadata: (providerId: Id) => Promise<ModelMetadataSyncSummary>;

  /** T1.6.2：按模型 ID 批量创建（价格留空，需用户补填后才能真实请求）。 */
  importModelIds: (providerId: Id, modelIds: readonly string[]) => Promise<number>;

  /** T1.6.2：把目录预设模型（含价格）导入指定 Provider，返回实际新增数量。 */
  importCatalogModels: (
    providerId: Id,
    presetKey: string,
    modelIds: readonly string[],
  ) => Promise<number>;
  saveModel: (
    input: NewModelInput & { id?: Id },
    price: NewPriceInput | null,
  ) => Promise<boolean>;
  deleteModel: (providerId: Id, modelId: Id) => Promise<void>;
  testConnection: (providerId: Id, modelId: Id) => Promise<void>;
  /** 仅测试使用：清空内存状态（不清数据库），用于重开库后的重新 hydrate。 */
  resetStoreForTest: () => void;
};

async function readKeyStatus(
  providerId: Id,
): Promise<KeyStatus> {
  try {
    const keyStore = await getSecureKeyStore();
    const key = await keyStore.readApiKey(providerId);
    if (key === null) {
      return { saved: false, maskedTail: null };
    }
    return {
      saved: true,
      maskedTail: key.length >= 4 ? `•••• ${key.slice(-4)}` : '••••',
    };
  } catch {
    return { saved: false, maskedTail: null };
  }
}

async function readKeyStatuses(
  providerIds: readonly Id[],
): Promise<Record<Id, KeyStatus>> {
  const statuses: Record<Id, KeyStatus> = {};
  for (const id of providerIds) {
    statuses[id] = await readKeyStatus(id);
  }
  return statuses;
}

function mergeProviders(
  state: ProviderState,
  provider: ProviderConfig,
): ProviderConfig[] {
  const others = state.providers.filter((item) => item.id !== provider.id);
  return [...others, provider].sort(
    (left, right) =>
      left.sortOrder - right.sortOrder ||
      left.createdAt - right.createdAt ||
      left.id.localeCompare(right.id),
  );
}

let metadataService: ModelMetadataService | null = null;
let metadataServiceRepository: ProviderRepository | null = null;

export const useProviderStore = create<ProviderState>((set, get) => {
  const loadModelsAndPrices = async (
    repository: ProviderRepository,
    providers: readonly ProviderConfig[],
  ) => {
    const modelsByProvider: Record<Id, ModelConfig[]> = {};
    const pricesByModel: Record<Id, PriceEntry | null> = {};
    for (const provider of providers) {
      const models = [...(await repository.listModels(provider.id))];
      modelsByProvider[provider.id] = models;
      for (const model of models) {
        pricesByModel[model.id] = await repository.getActivePrice(model.id);
      }
    }
    return { modelsByProvider, pricesByModel };
  };

  const refreshKeyStatusesFor = async (
    providerIds: readonly Id[],
  ): Promise<void> => {
    const statuses = await readKeyStatuses(providerIds);
    set((state) => ({
      keyStatus: { ...state.keyStatus, ...statuses },
    }));
  };

  return {
    providers: [],
    modelsByProvider: {},
    pricesByModel: {},
    defaultProviderId: null,
    defaultModelId: null,
    recentModelIds: [],
    fxRate: null,
    keyStatus: {},
    budget: null,
    isLoaded: false,
    isLoading: false,
    isSaving: false,
    isTesting: {},
    lastTest: {},
    error: null,

    hydrate: async (force = false) => {
      if (get().isLoading || (!force && get().isLoaded)) {
        return;
      }
      set({ isLoading: true, error: null });
      try {
        const repository =
          getProviderRepository() ?? (await initializeProviderRepository());
        const providers = [...(await repository.listProviders())];
        const { modelsByProvider, pricesByModel } = await loadModelsAndPrices(
          repository,
          providers,
        );
        const keyStatus = await readKeyStatuses(
          providers.map((provider) => provider.id),
        );
        let budget: BudgetStatus | null = null;
        try {
          const guard = getBudgetGuard();
          budget = guard === null ? null : await guard.status();
        } catch (error) {
          logger.error('预算状态读取失败', error);
        }
        set({
          providers,
          modelsByProvider,
          pricesByModel,
          keyStatus,
          budget,
          defaultProviderId: await repository.getDefaultProviderId(),
          defaultModelId: await repository.getDefaultModelId(),
          recentModelIds: [...(await repository.getRecentModelIds())],
          fxRate: await repository.getUsdCnyRate(),
          isLoaded: true,
          isLoading: false,
        });
      } catch (error) {
        logger.error('Provider 列表加载失败', error);
        set({
          isLoading: false,
          isLoaded: true,
          error: '本地数据库读取失败，Provider 配置当前不可用。',
        });
      }
    },

    refreshBudget: async () => {
      const guard = getBudgetGuard();
      if (guard === null) {
        return;
      }
      set({ budget: await guard.status() });
    },

    createProvider: async (input, pastedKey) => {
      const repository =
        getProviderRepository() ??
        (await initializeProviderRepository().catch((error) => {
          logger.error('Provider 仓库初始化失败', error);
          return null;
        }));
      if (repository === null) {
        set({ error: '本地数据库不可用，无法保存 Provider。' });
        return null;
      }

      set({ isSaving: true, error: null });
      try {
        const created = await repository.createProvider(input);
        if (pastedKey !== null && pastedKey.trim().length > 0) {
          const keyStore = await getSecureKeyStore();
          await keyStore.saveApiKey(created.id, pastedKey);
        }
        set((state) => ({
          providers: mergeProviders(state, created),
          isSaving: false,
        }));
        await refreshKeyStatusesFor([created.id]);
        if (state_defaultMissing(get().defaultProviderId, get().providers)) {
          await get().setDefaultProvider(created.id);
        }
        await get().refreshBudget();
        return created.id;
      } catch (error) {
        logger.error('创建 Provider 失败', error);
        set({
          isSaving: false,
          error: '保存 Provider 失败：配置数据未落库。',
        });
        return null;
      }
    },

    updateProvider: async (input, replacementKey) => {
      const repository = getProviderRepository();
      if (repository === null) {
        set({ error: '本地数据库不可用，无法更新 Provider。' });
        return false;
      }
      set({ isSaving: true, error: null });
      try {
        await repository.updateProvider(input);
        if (replacementKey !== null && replacementKey.trim().length > 0) {
          const keyStore = await getSecureKeyStore();
          await keyStore.replaceApiKey(input.id, replacementKey);
        }
        const updated = await repository.getProvider(input.id);
        if (updated === null) {
          throw new Error('Provider 更新后读取失败。');
        }
        set((state) => ({
          providers: mergeProviders(state, updated),
          isSaving: false,
        }));
        await refreshKeyStatusesFor([input.id]);
        return true;
      } catch (error) {
        logger.error('更新 Provider 失败', error);
        set({ isSaving: false, error: '更新 Provider 失败。' });
        return false;
      }
    },

    deleteProvider: async (id) => {
      const repository = getProviderRepository();
      if (repository === null) {
        return;
      }
      try {
        const defaultId = get().defaultProviderId;
        await repository.deleteProvider(id);
        const keyStore = await getSecureKeyStore();
        await keyStore.deleteApiKey(id);
        const { recordDeletedProviderTombstone } =
          // eslint-disable-next-line @typescript-eslint/no-require-imports
          require('@/services/providers/modelSyncService') as typeof import('@/services/providers/modelSyncService');
        void recordDeletedProviderTombstone(id);
        set((state) => {
          const keyStatus = { ...state.keyStatus };
          delete keyStatus[id];
          const nextDefault = defaultId === id ? null : state.defaultProviderId;
          return {
            providers: state.providers.filter(
              (provider) => provider.id !== id,
            ),
            keyStatus,
            defaultProviderId: nextDefault,
            // 测试结果随 Provider 一起清理。
            lastTest: entriesWithout(state.lastTest, id),
            isTesting: entriesWithout(state.isTesting, id),
          };
        });
      } catch (error) {
        logger.error('删除 Provider 失败', error);
        set({ error: '删除 Provider 失败。' });
      }
    },

    setProviderEnabled: async (id, enabled) => {
      set((state) => ({
        providers: state.providers.map((provider) =>
          provider.id === id ? { ...provider, enabled } : provider,
        ),
      }));
      const repository = getProviderRepository();
      if (repository === null) {
        return;
      }
      try {
        await repository.setProviderEnabled(id, enabled);
      } catch (error) {
        logger.error('启用状态写入失败', error);
        set({ error: '启用状态保存失败。' });
      }
    },

    loadRecents: async () => {
      const repository = getProviderRepository();
      if (repository === null) {
        return;
      }
      try {
        set({ recentModelIds: [...(await repository.getRecentModelIds())] });
      } catch (error) {
        logger.error('最近模型读取失败', error);
      }
    },

    setDefaultModel: async (id) => {
      const repository = getProviderRepository();
      if (repository === null) {
        return;
      }
      set({ defaultModelId: id });
      try {
        await repository.setDefaultModelId(id);
      } catch (error) {
        logger.error('默认模型写入失败', error);
        set({ error: '默认模型保存失败。' });
      }
    },

    setDefaultProvider: async (id) => {
      const repository = getProviderRepository();
      if (repository === null) {
        return;
      }
      set({ defaultProviderId: id });
      try {
        await repository.setDefaultProviderId(id);
      } catch (error) {
        logger.error('默认 Provider 写入失败', error);
        set({ error: '默认 Provider 保存失败。' });
      }
    },

    syncProviderMetadata: async (providerId) => {
      const repository = getProviderRepository();
      if (repository === null) {
        return {
          ok: false,
          providerId,
          providerName: '',
          updatedModels: 0,
          skippedUnmatched: 0,
          skippedUserProtected: 0,
          priceUpdated: 0,
          message: '本地数据库不可用。',
        };
      }
      if (metadataService === null || metadataServiceRepository !== repository) {
        metadataService = new ModelMetadataService({ repository });
        metadataServiceRepository = repository;
      }
      const service = metadataService;
      const summary = await service.syncProvider(providerId);
      const models = [...(await repository.listModels(providerId))];
      const pricesByModel = { ...get().pricesByModel };
      for (const model of models) {
        pricesByModel[model.id] = await repository.getActivePrice(model.id);
      }
      set((state) => ({
        modelsByProvider: { ...state.modelsByProvider, [providerId]: models },
        pricesByModel,
      }));
      return summary;
    },

    fetchModelsForProvider: async (providerId) => {
      const provider = get().providers.find((item) => item.id === providerId);
      if (provider === undefined) {
        return {
          ok: false,
          phase: 'unsupported',
          message: 'Provider 不存在。',
          httpStatus: null,
          providerCode: null,
        };
      }
      try {
        const keyStore = await getSecureKeyStore();
        const bearerKey = await keyStore.readApiKey(providerId);
        const result = await fetchProviderModels(provider, bearerKey);
        if (!result.ok) {
          return {
            ok: false,
            phase: result.phase,
            message: result.message,
            httpStatus: result.httpStatus,
            providerCode: result.providerCode,
          };
        }
        return { ok: true, modelIds: result.modelIds };
      } catch (error) {
        logger.error('模型列表获取失败', error);
        return {
          ok: false,
          phase: 'network',
          message: '读取凭据或发起请求失败。',
          httpStatus: null,
          providerCode: null,
        };
      }
    },

    importModelIds: async (providerId, modelIds) => {
      const repository = getProviderRepository();
      if (repository === null) {
        set({ error: '本地数据库不可用，无法导入模型。' });
        return 0;
      }
      const existing = await repository.listModels(providerId);
      const existingIds = new Set(existing.map((model) => model.apiModelId));
      let created = 0;
      for (const rawId of modelIds) {
        const modelId = rawId.trim();
        if (modelId.length === 0 || existingIds.has(modelId)) {
          continue;
        }
        try {
          await repository.createModel({
            providerId,
            apiModelId: modelId,
            displayName: modelId,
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
          });
          existingIds.add(modelId);
          created += 1;
        } catch (error) {
          logger.error('获取到的模型导入失败', error);
        }
      }
      const models = [...(await repository.listModels(providerId))];
      const pricesByModel = { ...get().pricesByModel };
      for (const model of models) {
        pricesByModel[model.id] = await repository.getActivePrice(model.id);
      }
      set((state) => ({
        modelsByProvider: {
          ...state.modelsByProvider,
          [providerId]: models,
        },
        pricesByModel,
      }));
      return created;
    },

    importCatalogModels: async (providerId, presetKey, modelIds) => {
      const repository = getProviderRepository();
      if (repository === null) {
        set({ error: '本地数据库不可用，无法导入预设模型。' });
        return 0;
      }
      const entry = getCatalogEntry(presetKey);
      if (entry === null) {
        return 0;
      }
      const existing = await repository.listModels(providerId);
      const existingIds = new Set(existing.map((model) => model.apiModelId));
      const wanted = new Set(modelIds);
      let created = 0;
      for (const preset of entry.models) {
        if (!wanted.has(preset.modelId) || existingIds.has(preset.modelId)) {
          continue;
        }
        try {
          const model = await repository.createModel(
            presetModelToNewModel(providerId, preset),
          );
          const priceInput = presetPriceToNewPrice(model.id, preset);
          if (priceInput !== null) {
            await repository.appendPrice(priceInput);
          }
          created += 1;
        } catch (error) {
          logger.error('预设模型导入失败', error);
        }
      }
      const models = [...(await repository.listModels(providerId))];
      const pricesByModel = { ...get().pricesByModel };
      for (const model of models) {
        pricesByModel[model.id] = await repository.getActivePrice(model.id);
      }
      set((state) => ({
        modelsByProvider: {
          ...state.modelsByProvider,
          [providerId]: models,
        },
        pricesByModel,
      }));
      return created;
    },

    saveModel: async (input, price) => {
      const repository = getProviderRepository();
      if (repository === null) {
        set({ error: '本地数据库不可用，无法保存模型。' });
        return false;
      }
      const issues = validateModelConfig(input);
      if (issues.length > 0) {
        set({ error: issues[0]?.message ?? '模型配置无效。' });
        return false;
      }
      set({ isSaving: true, error: null });
      try {
        let saved: ModelConfig;
        if (input.id !== undefined) {
          const existing = await repository.getModel(input.id);
          if (existing === null) {
            throw new Error('模型不存在。');
          }
          saved = {
            ...existing,
            ...input,
            id: existing.id,
            providerId: existing.providerId,
            isUserModified: true,
            metadataSource: existing.metadataSource ?? 'user',
          };
          await repository.updateModel(saved);
        } else {
          saved = await repository.createModel({
            ...input,
            isUserModified: input.isUserModified ?? true,
            metadataSource: input.metadataSource ?? 'user',
          });
        }
        if (price !== null) {
          // 新建模型的 modelId 在创建后才存在；统一以 saved.id 为准。
          // 表单保存的价格视为用户自定义价格：自动同步不得覆盖。
          await repository.appendPrice({
            ...price,
            modelId: saved.id,
            priceSource: 'user',
            priceStatus: 'user_defined',
          });
        }
        const activePrice = await repository.getActivePrice(saved.id);
        const providerId = saved.providerId;
        set((state) => ({
          modelsByProvider: {
            ...state.modelsByProvider,
            [providerId]: upsertModelInList(
              state.modelsByProvider[providerId] ?? [],
              saved,
            ),
          },
          pricesByModel: {
            ...state.pricesByModel,
            [saved.id]: activePrice,
          },
          isSaving: false,
        }));
        return true;
      } catch (error) {
        logger.error('模型保存失败', error);
        const detail = error instanceof Error ? error.message : '';
        set({
          isSaving: false,
          error: /UNIQUE|unique/i.test(detail)
            ? '该 API Model ID 已存在，请直接编辑现有模型。'
            : '模型保存失败。',
        });
        return false;
      }
    },

    deleteModel: async (providerId, modelId) => {
      const repository = getProviderRepository();
      if (repository === null) {
        return;
      }
      try {
        await repository.deleteModel(modelId);
        void import('@/services/providers/modelSyncService').then((m) =>
          m.recordDeletedModelTombstone(modelId),
        );
        set((state) => {
          const prices = { ...state.pricesByModel };
          delete prices[modelId];
          return {
            modelsByProvider: {
              ...state.modelsByProvider,
              [providerId]: (state.modelsByProvider[providerId] ?? []).filter(
                (model) => model.id !== modelId,
              ),
            },
            pricesByModel: prices,
          };
        });
      } catch (error) {
        logger.error('模型删除失败', error);
        set({ error: '模型删除失败。' });
      }
    },

    resetStoreForTest: () => {
      set({
        providers: [],
        modelsByProvider: {},
        pricesByModel: {},
        defaultProviderId: null,
        defaultModelId: null,
        recentModelIds: [],
        fxRate: null,
        keyStatus: {},
        budget: null,
        isLoaded: false,
        isLoading: false,
        isSaving: false,
        isTesting: {},
        lastTest: {},
        error: null,
      });
    },

    testConnection: async (providerId, modelId) => {
      const repository = getProviderRepository();
      if (repository === null) {
        set({ error: '本地数据库不可用，无法执行连接测试。' });
        return;
      }
      const provider = get().providers.find(
        (item) => item.id === providerId,
      );
      const model = get().modelsByProvider[providerId]?.find(
        (item) => item.id === modelId,
      );
      if (provider === undefined || model === undefined) {
        set({ error: 'Provider 或模型不存在。' });
        return;
      }
      const budgetGuard = getBudgetGuard();
      if (budgetGuard === null) {
        set({ error: '预算守护未初始化，禁止发起真实请求。' });
        return;
      }

      set((state) => ({
        isTesting: { ...state.isTesting, [providerId]: true },
        lastTest: {
          ...state.lastTest,
          [providerId]: { state: 'running' },
        },
        error: null,
      }));

      try {
        const price = await repository.getActivePrice(modelId);
        const fxRate = await repository.getUsdCnyRate();
        const keyStore = await getSecureKeyStore();
        const result = await testProviderConnection({
          provider,
          model,
          price,
          fxRate,
          keyStore,
          budget: budgetGuard,
          providerRepo: repository,
        });
        set((state) => ({
          isTesting: { ...state.isTesting, [providerId]: false },
          lastTest: {
            ...state.lastTest,
            [providerId]: result.ok
              ? {
                  state: 'success',
                  latencyMs: result.latencyMs,
                  costMicroCny: result.costMicroCny,
                  usageSource: result.usageSource,
                  usage: result.usage,
                  contentPreview: result.content.slice(0, 120),
                  providerRequestId: result.providerRequestId,
                  checkedAt: Date.now(),
                }
              : {
                  state: 'failed',
                  phase: result.phase,
                  message: result.message,
                  httpStatus: result.httpStatus,
                  providerCode: result.providerCode,
                  checkedAt: Date.now(),
                },
          },
        }));
        // 测试结束刷新预算，让列表页即时反映 20 元窗口水位。
        await get().refreshBudget();
      } catch (error) {
        logger.error('连接测试异常', error);
        set((state) => ({
          isTesting: { ...state.isTesting, [providerId]: false },
          lastTest: {
            ...state.lastTest,
            [providerId]: {
              state: 'failed',
              phase: 'network',
              message: '连接测试执行异常，未产生有效结果。',
              httpStatus: null,
              providerCode: null,
              checkedAt: Date.now(),
            },
          },
        }));
      }
    },
  };
});

function state_defaultMissing(
  defaultId: Id | null,
  providers: readonly ProviderConfig[],
): boolean {
  if (defaultId === null) {
    return true;
  }
  return !providers.some((provider) => provider.id === defaultId);
}

function entriesWithout<T>(
  record: Record<Id, T>,
  excludedId: Id,
): Record<Id, T> {
  const next: Record<Id, T> = {};
  for (const [key, value] of Object.entries(record)) {
    if (key !== excludedId) {
      next[key] = value;
    }
  }
  return next;
}

function upsertModelInList(
  models: readonly ModelConfig[],
  model: ModelConfig,
): ModelConfig[] {
  const others = models.filter((item) => item.id !== model.id);
  return [...others, model].sort(
    (left, right) => left.createdAt - right.createdAt || left.id.localeCompare(right.id),
  );
}
