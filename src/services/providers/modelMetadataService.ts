import type { Id } from '@/types/jarvis-contracts';
import type { ModelConfig, ProviderConfig } from '@/types/provider';
import type { ProviderRepository } from '@/services/repositories/contracts';
import {
  matchModelsDevEntry,
  normalizeModelsDevMetadata,
  parseModelsDevCatalog,
  type ModelsDevCatalog,
} from './modelsDevSource';

/**
 * 统一模型元数据同步服务（T1.8）。
 *
 * 规则：
 * - 只在用户主动触发时联网（fetch 公开目录，不发任何 AI 请求）；
 * - 匹配只用 Provider 映射 + API Model ID（含 canonical 尾段），绝不按显示名；
 * - 用户手工修改过（isUserModified）的模型：名称/上下文/最大输出/价格不覆盖；
 * - 订阅型 Provider：只同步能力与限额，**不写入按量 Token 价格**；
 * - 数据源价格一律 USD / third_party；未知价格保持 null；
 * - 任何失败都不修改已存数据（先取全量，再逐条写入）。
 */

export const MODELS_DEV_URL = 'https://models.dev/api.json?type=all';
const CACHE_TTL_MS = 30 * 60 * 1000;

export interface ModelMetadataSyncSummary {
  ok: boolean;
  providerId: Id;
  providerName: string;
  updatedModels: number;
  skippedUnmatched: number;
  skippedUserProtected: number;
  priceUpdated: number;
  message: string;
}

export interface ModelMetadataServiceDeps {
  repository: ProviderRepository;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
  now?: () => number;
  catalogUrl?: string;
}

interface CachedCatalog {
  fetchedAt: number;
  catalog: ModelsDevCatalog;
}

export class ModelMetadataService {
  private cache: CachedCatalog | null = null;

  constructor(private readonly deps: ModelMetadataServiceDeps) {}

  invalidateCache(): void {
    this.cache = null;
  }

  private async loadCatalog(): Promise<ModelsDevCatalog> {
    const now = this.deps.now?.() ?? Date.now();
    if (this.cache !== null && now - this.cache.fetchedAt < CACHE_TTL_MS) {
      return this.cache.catalog;
    }
    const fetchImpl =
      this.deps.fetchImpl ?? ((url, init) => globalThis.fetch(url, init));
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new DOMException('Timeout', 'TimeoutError')),
      30_000,
    );
    try {
      const response = await fetchImpl(this.deps.catalogUrl ?? MODELS_DEV_URL, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      if (!response.ok) {
        throw new Error(`模型目录请求失败：HTTP ${response.status}`);
      }
      const payload = (await response.json()) as unknown;
      const catalog = parseModelsDevCatalog(payload);
      if (catalog.size === 0) {
        throw new Error('模型目录解析失败：没有识别到任何服务商条目。');
      }
      this.cache = { fetchedAt: now, catalog };
      return catalog;
    } finally {
      clearTimeout(timer);
    }
  }

  async syncProvider(providerId: Id): Promise<ModelMetadataSyncSummary> {
    const provider = await this.deps.repository.getProvider(providerId);
    if (provider === null) {
      return this.failure(providerId, '未知 Provider', 'Provider 不存在。');
    }
    const models = [...(await this.deps.repository.listModels(providerId))];
    const summary: ModelMetadataSyncSummary = {
      ok: false,
      providerId,
      providerName: provider.name,
      updatedModels: 0,
      skippedUnmatched: 0,
      skippedUserProtected: 0,
      priceUpdated: 0,
      message: '',
    };

    let catalog: ModelsDevCatalog;
    try {
      catalog = await this.loadCatalog();
    } catch (error) {
      return {
        ...summary,
        message:
          error instanceof Error
            ? `同步失败，已保留原有数据：${error.message}`
            : '同步失败，已保留原有数据。',
      };
    }

    const isSubscription = provider.serviceType === 'subscription';
    const now = this.deps.now?.() ?? Date.now();

    for (const model of models) {
      const match = matchModelsDevEntry(catalog, provider, model);
      if (match === null) {
        summary.skippedUnmatched += 1;
        continue;
      }
      const patch = normalizeModelsDevMetadata(match);
      const updated = mergeMetadata(model, patch, now, isSubscription);
      await this.deps.repository.updateModel(updated);

      if (updated !== model) {
        summary.updatedModels += 1;
      }

      if (patch.price !== null && !isSubscription) {
        const active = await this.deps.repository.getActivePrice(model.id);
        const canWritePrice =
          active === null ||
          active.priceStatus === 'third_party' ||
          active.priceStatus === 'estimated' ||
          active.priceStatus === 'unknown';
        if (canWritePrice) {
          await this.deps.repository.appendPrice({
            modelId: model.id,
            currency: patch.price.currency,
            inputPerMtok: patch.price.inputPerMtok,
            outputPerMtok: patch.price.outputPerMtok,
            cacheHitPerMtok: patch.price.cacheHitPerMtok,
            cacheWritePerMtok: patch.price.cacheWritePerMtok,
            effectiveFrom: now,
            sourceType: 'imported',
            sourceNote: `models.dev（${patch.sourceSlug}），未在本机实测`,
            priceSource: `models.dev:${patch.sourceSlug}`,
            priceStatus: 'third_party',
          });
          summary.priceUpdated += 1;
        }
      }
    }

    return {
      ...summary,
      ok: true,
      message:
        summary.updatedModels === 0 && summary.skippedUnmatched > 0
          ? '没有匹配到目录条目；模型未修改。'
          : `同步完成：更新 ${summary.updatedModels} 个模型${
              summary.priceUpdated > 0
                ? `，写入 ${summary.priceUpdated} 条第三方价格`
                : ''
            }${
              summary.skippedUserProtected > 0
                ? `，保护 ${summary.skippedUserProtected} 个用户自定义字段组`
                : ''
            }${isSubscription ? '（订阅型 Provider 未写入按量价格）' : ''}。`,
    };
  }

  async syncAll(): Promise<ModelMetadataSyncSummary[]> {
    const providers = await this.deps.repository.listProviders();
    const summaries: ModelMetadataSyncSummary[] = [];
    for (const provider of providers) {
      summaries.push(await this.syncProvider(provider.id));
    }
    return summaries;
  }

  private failure(
    providerId: Id,
    providerName: string,
    message: string,
  ): ModelMetadataSyncSummary {
    return {
      ok: false,
      providerId,
      providerName,
      updatedModels: 0,
      skippedUnmatched: 0,
      skippedUserProtected: 0,
      priceUpdated: 0,
      message,
    };
  }
}

function mergeMetadata(
  model: ModelConfig,
  patch: ReturnType<typeof normalizeModelsDevMetadata>,
  now: number,
  isSubscription: boolean,
): ModelConfig {
  let changed = false;
  const next: ModelConfig = { ...model };

  // 用户手工改过的名称/上下文/输出不覆盖。
  if (!model.isUserModified) {
    if (patch.displayName !== null && patch.displayName !== model.displayName) {
      next.displayName = patch.displayName;
      changed = true;
    }
    if (
      patch.contextWindowTokens !== null &&
      patch.contextWindowTokens !== model.contextWindowTokens
    ) {
      next.contextWindowTokens = patch.contextWindowTokens;
      changed = true;
    }
    if (
      patch.maxOutputTokens !== null &&
      patch.maxOutputTokens !== model.maxOutputTokens
    ) {
      next.maxOutputTokens = patch.maxOutputTokens;
      changed = true;
    }
  }

  if (patch.supportsImages !== model.supportsImages) {
    next.supportsImages = patch.supportsImages;
    changed = true;
  }
  if (patch.supportsTools !== model.supportsTools) {
    next.supportsTools = patch.supportsTools;
    changed = true;
  }
  if (patch.reasoningOptions.length > 0) {
    const serializedNew = JSON.stringify(patch.reasoningOptions);
    const serializedOld =
      model.reasoningOptions === null
        ? null
        : JSON.stringify(model.reasoningOptions);
    if (serializedNew !== serializedOld) {
      next.reasoningOptions = patch.reasoningOptions;
      changed = true;
    }
  }

  const nextSource = `models.dev:${patch.sourceSlug}`;
  if (next.metadataSource !== nextSource) {
    next.metadataSource = nextSource;
    changed = true;
  }
  if (next.metadataUpdatedAt !== now) {
    next.metadataUpdatedAt = now;
    changed = true;
  }
  if (
    (patch.contextWindowTokens !== null || patch.maxOutputTokens !== null) &&
    next.contextStatus !== 'third_party'
  ) {
    next.contextStatus = 'third_party';
    changed = true;
  }
  if (
    patch.reasoningOptions.length > 0 &&
    next.reasoningStatus !== 'third_party'
  ) {
    next.reasoningStatus = 'third_party';
    changed = true;
  }
  if (isSubscription && next.metadataNote !== SUBSCRIPTION_NOTE) {
    next.metadataNote = SUBSCRIPTION_NOTE;
    changed = true;
  }

  return changed ? next : model;
}

const SUBSCRIPTION_NOTE =
  '订阅额度口径：元数据同步不写入按量 Token 价格，订阅月费不计入费用流水。';

export function providerSupportsMetadataSync(provider: ProviderConfig): boolean {
  return (provider.presetKey ?? '') !== '' && provider.presetKey !== null;
}
