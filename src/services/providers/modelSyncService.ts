import { getDesktopLinkStore, getSecureKeyStore } from '@/services/security/apiKeyStore';
import {
  getProviderRepository,
  initializeProviderRepository,
} from '@/services/repositories/providerRepositoryProvider';
import type { ProviderRepository } from '@/services/repositories/contracts';
import { useProviderStore } from '@/stores/providerStore';
import type { Id } from '@/types/jarvis-contracts';
import type { ModelConfig, ProviderConfig, VendorPreset } from '@/types/provider';
import { logger } from '@/utils/logger';

export interface ModelSyncTombstones {
  version: number;
  lastSyncAt: string | null;
  deletedProviders: Record<string, number>;
  deletedModels: Record<string, number>;
}

export interface ModelSyncResult {
  ok: boolean;
  skipped?: boolean;
  offline?: boolean;
  reason?: string;
  version?: number;
  syncedAt?: string;
  providerCount?: number;
  modelCount?: number;
}

export interface SyncModelsOptions {
  force?: boolean;
  minIntervalMs?: number;
  timeoutMs?: number;
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
}

interface RemoteSyncProvider {
  id: string;
  name: string;
  api_type: string;
  base_url: string;
  enabled: boolean;
  source?: string;
  deleted_at?: string | null;
  updated_at?: string | null;
  api_key?: string;
}

interface RemoteSyncModel {
  id: string;
  provider_id: string;
  model_id: string;
  display_name: string;
  context_window?: number;
  enabled: boolean;
  source?: string;
  deleted_at?: string | null;
  updated_at?: string | null;
}

const DEFAULT_MIN_INTERVAL_MS = 5_000;
const DEFAULT_TIMEOUT_MS = 8_000;

let inFlightSync: Promise<ModelSyncResult> | null = null;
let lastAttemptAt = 0;

function emptySyncState(): ModelSyncTombstones {
  return {
    version: 0,
    lastSyncAt: null,
    deletedProviders: {},
    deletedModels: {},
  };
}

function parseSyncState(raw: string | null): ModelSyncTombstones {
  if (!raw || raw.trim().length === 0) {
    return emptySyncState();
  }
  try {
    const parsed = JSON.parse(raw) as Partial<ModelSyncTombstones>;
    return {
      version: typeof parsed.version === 'number' ? parsed.version : 0,
      lastSyncAt: typeof parsed.lastSyncAt === 'string' ? parsed.lastSyncAt : null,
      deletedProviders:
        parsed.deletedProviders && typeof parsed.deletedProviders === 'object'
          ? { ...parsed.deletedProviders }
          : {},
      deletedModels:
        parsed.deletedModels && typeof parsed.deletedModels === 'object'
          ? { ...parsed.deletedModels }
          : {},
    };
  } catch {
    return emptySyncState();
  }
}

async function readSyncState(repo: ProviderRepository): Promise<ModelSyncTombstones> {
  if (typeof repo.getModelSyncState !== 'function') {
    return emptySyncState();
  }
  return parseSyncState(await repo.getModelSyncState());
}

async function writeSyncState(
  repo: ProviderRepository,
  state: ModelSyncTombstones,
): Promise<void> {
  if (typeof repo.setModelSyncState !== 'function') {
    return;
  }
  await repo.setModelSyncState(JSON.stringify(state));
}

function parseIsoMs(value: string | null | undefined, fallback: number): number {
  if (!value) return fallback;
  const ms = Date.parse(value);
  return Number.isFinite(ms) && ms > 0 ? ms : fallback;
}

function providerApiType(provider: ProviderConfig): string {
  if (provider.chatCompletionsPath.includes('messages')) {
    return 'anthropic';
  }
  if (provider.baseUrl.includes('generativelanguage.googleapis.com')) {
    return 'gemini';
  }
  if (provider.vendorPreset === 'openai' || provider.vendorPreset === 'deepseek' || provider.vendorPreset === 'zhipu') {
    return 'openai';
  }
  return 'custom';
}

function mapRemoteApiTypeToLocal(
  apiType: string,
  existing?: ProviderConfig,
): { vendorPreset: VendorPreset; chatCompletionsPath: string } {
  if (apiType === 'anthropic') {
    return {
      vendorPreset: existing?.vendorPreset ?? 'custom',
      chatCompletionsPath: existing?.chatCompletionsPath || '/v1/messages',
    };
  }
  if (apiType === 'openai') {
    return {
      vendorPreset: existing?.vendorPreset ?? 'openai',
      chatCompletionsPath: existing?.chatCompletionsPath || '/chat/completions',
    };
  }
  return {
    vendorPreset: existing?.vendorPreset ?? 'custom',
    chatCompletionsPath: existing?.chatCompletionsPath || '/chat/completions',
  };
}

/** 记录手机端本地删除的 Provider tombstone，确保下次同步能把删除推给桌面端。 */
export async function recordDeletedProviderTombstone(providerId: Id): Promise<void> {
  const repo = getProviderRepository();
  if (repo === null) return;
  try {
    const state = await readSyncState(repo);
    state.deletedProviders[providerId] = Date.now();
    await writeSyncState(repo, state);
  } catch {
    // 静默容错，不影响本地删除体验
  }
}

/** 记录手机端本地删除的 Model tombstone，确保下次同步能把删除推给桌面端。 */
export async function recordDeletedModelTombstone(modelId: Id): Promise<void> {
  const repo = getProviderRepository();
  if (repo === null) return;
  try {
    const state = await readSyncState(repo);
    state.deletedModels[modelId] = Date.now();
    await writeSyncState(repo, state);
  } catch {
    // 静默容错，不影响本地删除体验
  }
}

export async function syncModelsWithDesktop(
  options: SyncModelsOptions = {},
): Promise<ModelSyncResult> {
  if (inFlightSync !== null) {
    return inFlightSync;
  }
  const minInterval = options.minIntervalMs ?? DEFAULT_MIN_INTERVAL_MS;
  const now = Date.now();
  if (!options.force && now - lastAttemptAt < minInterval) {
    return { ok: true, skipped: true, reason: 'throttled' };
  }
  lastAttemptAt = now;

  inFlightSync = runSync(options).finally(() => {
    inFlightSync = null;
  });
  return inFlightSync;
}

async function runSync(options: SyncModelsOptions): Promise<ModelSyncResult> {
  const link = await getDesktopLinkStore()
    .then((store) => store.readLink())
    .catch(() => null);
  if (link === null) {
    return { ok: true, skipped: true, reason: 'not_paired' };
  }

  let repo = getProviderRepository();
  if (repo === null) {
    repo = await initializeProviderRepository();
  }
  const keyStore = await getSecureKeyStore();
  const syncState = await readSyncState(repo);

  const localProviders = await repo.listProviders();
  const localModelsById = new Map<string, ModelConfig>();
  const localProvidersById = new Map<string, ProviderConfig>();
  const outgoingProviders: Record<string, unknown>[] = [];
  const outgoingModels: Record<string, unknown>[] = [];

  for (const p of localProviders) {
    localProvidersById.set(p.id, p);
    const localKey = await keyStore.readApiKey(p.id).catch(() => null);
    const payload: Record<string, unknown> = {
      id: p.id,
      name: p.name,
      api_type: providerApiType(p),
      base_url: p.baseUrl,
      enabled: p.enabled,
      updated_at: p.updatedAt,
    };
    if (localKey && localKey.trim().length > 0) {
      payload.api_key = localKey.trim();
    }
    outgoingProviders.push(payload);

    const models = await repo.listModels(p.id);
    for (const m of models) {
      localModelsById.set(m.id, m);
      outgoingModels.push({
        id: m.id,
        provider_id: m.providerId,
        model_id: m.apiModelId,
        display_name: m.displayName,
        context_window: m.contextWindowTokens,
        enabled: m.enabled,
        updated_at: m.updatedAt,
      });
    }
  }

  for (const [pid, deletedAt] of Object.entries(syncState.deletedProviders)) {
    if (!localProvidersById.has(pid)) {
      outgoingProviders.push({
        id: pid,
        deleted_at: deletedAt,
        updated_at: deletedAt,
      });
    }
  }
  for (const [mid, deletedAt] of Object.entries(syncState.deletedModels)) {
    if (!localModelsById.has(mid)) {
      const fallbackProviderId = localProviders[0]?.id ?? 'deleted';
      outgoingModels.push({
        id: mid,
        provider_id: fallbackProviderId,
        deleted_at: deletedAt,
        updated_at: deletedAt,
      });
    }
  }

  const fetchImpl = options.fetchImpl ?? ((url, init) => globalThis.fetch(url, init));
  const baseUrl = link.baseUrl.trim().replace(/\/+$/, '');
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), options.timeoutMs ?? DEFAULT_TIMEOUT_MS);

  let response: Response;
  try {
    response = await fetchImpl(`${baseUrl}/api/v1/models/device-sync`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${link.deviceToken}`,
      },
      body: JSON.stringify({
        providers: outgoingProviders,
        models: outgoingModels,
      }),
      signal: controller.signal,
    });
  } catch {
    return { ok: false, offline: true, reason: 'network_error' };
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    logger.warn('桌面端模型同步响应非 2xx', { status: response.status });
    return {
      ok: false,
      offline: response.status >= 500,
      reason: `http_${response.status}`,
    };
  }

  const data = (await response.json()) as {
    version?: number;
    synced_at?: string;
    providers?: RemoteSyncProvider[];
    models?: RemoteSyncModel[];
  };

  const remoteProviders = Array.isArray(data.providers) ? data.providers : [];
  const remoteModels = Array.isArray(data.models) ? data.models : [];
  const activeProviderIds = new Set<string>();
  const now = Date.now();

  for (const rp of remoteProviders) {
    if (!rp || typeof rp.id !== 'string' || rp.id.trim().length === 0) continue;
    const pid = rp.id.trim();
    const remoteUpdatedAt = parseIsoMs(rp.updated_at, now);
    const existing = localProvidersById.get(pid);

    if (rp.deleted_at) {
      if (existing) {
        await repo.deleteProvider(pid);
        await keyStore.deleteApiKey(pid).catch(() => {});
        localProvidersById.delete(pid);
      }
      syncState.deletedProviders[pid] = parseIsoMs(rp.deleted_at, remoteUpdatedAt);
      continue;
    }

    activeProviderIds.add(pid);
    delete syncState.deletedProviders[pid];
    const mapped = mapRemoteApiTypeToLocal(rp.api_type, existing);
    const allowInsecureHttp = /^http:\/\//i.test(rp.base_url);

    if (!existing) {
      const created = await repo.createProvider({
        id: pid,
        name: rp.name || pid,
        vendorPreset: mapped.vendorPreset,
        baseUrl: rp.base_url,
        chatCompletionsPath: mapped.chatCompletionsPath,
        modelsPath: '/models',
        enabled: rp.enabled !== false,
        allowInsecureHttp,
        updatedAt: remoteUpdatedAt,
      });
      localProvidersById.set(pid, created);
    } else if (remoteUpdatedAt + 1000 >= existing.updatedAt) {
      await repo.updateProvider({
        id: pid,
        name: rp.name || existing.name,
        vendorPreset: mapped.vendorPreset,
        baseUrl: rp.base_url || existing.baseUrl,
        chatCompletionsPath: mapped.chatCompletionsPath,
        modelsPath: existing.modelsPath || '/models',
        enabled: rp.enabled !== false,
        allowInsecureHttp: allowInsecureHttp || existing.allowInsecureHttp,
        serviceType: existing.serviceType,
        updatedAt: remoteUpdatedAt,
      });
    }

    if (typeof rp.api_key === 'string' && rp.api_key.trim().length > 0) {
      await keyStore.saveApiKey(pid, rp.api_key.trim());
    }
  }

  for (const rm of remoteModels) {
    if (!rm || typeof rm.id !== 'string' || rm.id.trim().length === 0) continue;
    const mid = rm.id.trim();
    const remoteUpdatedAt = parseIsoMs(rm.updated_at, now);
    const existing = localModelsById.get(mid);

    if (rm.deleted_at) {
      if (existing) {
        await repo.deleteModel(mid);
        localModelsById.delete(mid);
      }
      syncState.deletedModels[mid] = parseIsoMs(rm.deleted_at, remoteUpdatedAt);
      continue;
    }

    if (!activeProviderIds.has(rm.provider_id) && !localProvidersById.has(rm.provider_id)) {
      continue;
    }
    delete syncState.deletedModels[mid];

    if (!existing) {
      const created = await repo.createModel({
        id: mid,
        providerId: rm.provider_id,
        apiModelId: rm.model_id,
        displayName: rm.display_name || rm.model_id,
        roleTag: null,
        enabled: rm.enabled !== false,
        contextWindowTokens: rm.context_window && rm.context_window > 0 ? rm.context_window : 32768,
        maxOutputTokens: 2048,
        maxTokensField: 'max_tokens',
        thinkingMode: 'omit',
        supportsTemperature: true,
        firstReplyDelayMs: 60000,
        idleTimeoutMs: 45000,
        updatedAt: remoteUpdatedAt,
      });
      localModelsById.set(mid, created);
    } else if (remoteUpdatedAt + 1000 >= existing.updatedAt) {
      await repo.updateModel(
        {
          ...existing,
          apiModelId: rm.model_id || existing.apiModelId,
          displayName: rm.display_name || rm.model_id || existing.displayName,
          enabled: rm.enabled !== false,
          contextWindowTokens:
            rm.context_window && rm.context_window > 0
              ? rm.context_window
              : existing.contextWindowTokens,
        },
        remoteUpdatedAt,
      );
    }
  }

  const nextVersion = typeof data.version === 'number' ? data.version : syncState.version;
  const syncedAt = typeof data.synced_at === 'string' ? data.synced_at : new Date(now).toISOString();
  syncState.version = nextVersion;
  syncState.lastSyncAt = syncedAt;
  await writeSyncState(repo, syncState);

  await useProviderStore.getState().hydrate(true);

  return {
    ok: true,
    version: nextVersion,
    syncedAt,
    providerCount: activeProviderIds.size,
    modelCount: remoteModels.filter((m) => !m.deleted_at).length,
  };
}

export function resetModelSyncThrottleForTest(): void {
  inFlightSync = null;
  lastAttemptAt = 0;
}
