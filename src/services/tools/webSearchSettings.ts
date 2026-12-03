/**
 * AGENT-TOOLS-01：联网搜索配置。
 *
 * - 搜索源选择与条数写既有 `app_settings`（键 tools.web_search），不新增表；
 * - Tavily / Brave 的 API Key 只写 SecureStore（iOS Keychain），
 *   通过既有 SecureKeyStore 读取，绝不进入 SQLite、日志或错误信息。
 */

import type { SecureKeyStore } from '@/services/security/apiKeyStore';
import type { ProviderRepository } from '@/services/repositories/contracts';
import {
  WEB_SEARCH_DEFAULT_RESULTS,
  WEB_SEARCH_MAX_RESULTS,
} from '@/types/tools';

/**
 * dashscope_native：阿里云百炼原生联网（Beta）。不走客户端搜索工具，
 * 由 ChatEngine 在请求体顶层下发 enable_search: true，复用当前模型通道 Key。
 */
/**
 * auto（默认）：DashScope 通道自动使用原生联网，其余通道使用免 Key 客户端搜索。
 * duckduckgo ：必应优先、DuckDuckGo Lite 回退的免 Key 搜索链路（存储值保留旧 id）。
 */
export type SearchProviderId =
  | 'auto'
  | 'duckduckgo'
  | 'tavily'
  | 'brave'
  | 'dashscope_native';

export interface WebSearchSettings {
  provider: SearchProviderId;
  /** 1..8，默认 5。 */
  maxResults: number;
}

export const WEB_SEARCH_SETTINGS_KEY = 'tools.web_search';

/** SecureStore 中搜索 Key 的存储 id（复用 SecureKeyStore 的命名空间）。 */
export const WEB_SEARCH_KEY_IDS = {
  tavily: 'tools.web-search.tavily',
  brave: 'tools.web-search.brave',
} as const;

export type WebSearchKeyProvider = keyof typeof WEB_SEARCH_KEY_IDS;

export const DEFAULT_WEB_SEARCH_SETTINGS: WebSearchSettings = {
  provider: 'auto',
  maxResults: WEB_SEARCH_DEFAULT_RESULTS,
};

export function isSearchProviderId(value: unknown): value is SearchProviderId {
  return (
    value === 'auto' ||
    value === 'duckduckgo' ||
    value === 'tavily' ||
    value === 'brave' ||
    value === 'dashscope_native'
  );
}

export function isNativeSearchProvider(
  provider: SearchProviderId,
): provider is 'dashscope_native' {
  return provider === 'dashscope_native';
}

export function isWebSearchKeyProvider(
  provider: SearchProviderId,
): provider is WebSearchKeyProvider {
  return provider === 'tavily' || provider === 'brave';
}

/** 阿里云原生 enable_search 的例外模型（前缀匹配），这些模型不应自动下发 enable_search。 */
const DASHSCOPE_NATIVE_EXCLUDED_MODEL_PREFIXES = ['kimi-k3', 'glm-5.2', 'qwen-long'] as const;

/** 仅识别阿里云百炼 / DashScope 官方域名，避免把其他兼容网关误判为原生通道。 */
export function isDashScopeBaseUrl(baseUrl: string): boolean {
  try {
    const host = new URL(baseUrl.trim()).hostname.toLowerCase();
    return (
      host === 'dashscope.aliyuncs.com' ||
      host.endsWith('.dashscope.aliyuncs.com') ||
      /^dashscope[a-z0-9-]*\.aliyuncs\.com$/.test(host)
    );
  } catch {
    return false;
  }
}

export function supportsDashScopeNativeSearch(
  baseUrl: string,
  apiModelId: string,
): boolean {
  if (!isDashScopeBaseUrl(baseUrl)) {
    return false;
  }
  const model = apiModelId.trim().toLowerCase();
  return !DASHSCOPE_NATIVE_EXCLUDED_MODEL_PREFIXES.some((prefix) =>
    model.startsWith(prefix),
  );
}

export function normalizeWebSearchSettings(value: unknown): WebSearchSettings {
  if (typeof value !== 'object' || value === null) {
    return { ...DEFAULT_WEB_SEARCH_SETTINGS };
  }
  const row = value as Record<string, unknown>;
  const provider = isSearchProviderId(row.provider)
    ? row.provider
    : DEFAULT_WEB_SEARCH_SETTINGS.provider;
  const rawMax = Number(row.maxResults);
  const maxResults =
    Number.isFinite(rawMax) && rawMax >= 1
      ? Math.min(Math.trunc(rawMax), WEB_SEARCH_MAX_RESULTS)
      : DEFAULT_WEB_SEARCH_SETTINGS.maxResults;
  return { provider, maxResults };
}

export function searchProviderLabel(provider: SearchProviderId): string {
  switch (provider) {
    case 'tavily':
      return 'Tavily';
    case 'brave':
      return 'Brave Search';
    case 'dashscope_native':
      return '阿里云原生联网（Beta）';
    case 'auto':
      return '自动（免 Key 兜底）';
    default:
      return '必应 + DuckDuckGo（免 Key）';
  }
}

export async function readWebSearchSettings(
  repository: ProviderRepository,
): Promise<WebSearchSettings> {
  try {
    return normalizeWebSearchSettings(await repository.getWebSearchSettings());
  } catch {
    return { ...DEFAULT_WEB_SEARCH_SETTINGS };
  }
}

export async function writeWebSearchSettings(
  repository: ProviderRepository,
  settings: WebSearchSettings,
): Promise<WebSearchSettings> {
  const normalized = normalizeWebSearchSettings(settings);
  await repository.setWebSearchSettings(normalized);
  return normalized;
}

export async function readSearchApiKey(
  keyStore: SecureKeyStore,
  provider: SearchProviderId,
): Promise<string | null> {
  if (!isWebSearchKeyProvider(provider)) {
    return null;
  }
  try {
    return await keyStore.readApiKey(WEB_SEARCH_KEY_IDS[provider]);
  } catch {
    return null;
  }
}

export async function saveSearchApiKey(
  keyStore: SecureKeyStore,
  provider: WebSearchKeyProvider,
  key: string,
): Promise<void> {
  await keyStore.saveApiKey(WEB_SEARCH_KEY_IDS[provider], key);
}

export async function clearSearchApiKey(
  keyStore: SecureKeyStore,
  provider: WebSearchKeyProvider,
): Promise<void> {
  await keyStore.deleteApiKey(WEB_SEARCH_KEY_IDS[provider]);
}

export async function hasSearchApiKey(
  keyStore: SecureKeyStore,
  provider: SearchProviderId,
): Promise<boolean> {
  return (await readSearchApiKey(keyStore, provider)) !== null;
}