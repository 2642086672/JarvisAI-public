import type { Id } from '@/types/jarvis-contracts';
import type { SqlDb } from '@/services/database/sqlDb';
import type {
  FxRate,
  MetadataStatus,
  ModelConfig,
  NewModelInput,
  NewPriceInput,
  NewProviderInput,
  PriceCurrency,
  PriceEntry,
  ProviderConfig,
  ProviderHealth,
  ProviderUpdateInput,
  ReasoningOption,
  ServiceType,
  VendorPreset,
} from '@/types/provider';
import type { ProviderRepository } from './contracts';
import type { PcBridgeConfig } from '@/types/bridge';
import {
  normalizeWebSearchSettings,
  type WebSearchSettings,
} from '@/services/tools/webSearchSettings';
import {
  DEFAULT_JME_SETTINGS,
  type JmeExtractionMode,
  type JmeSettings,
} from '@/types/jme';
import type { JailbreakProfile } from '@/types/jailbreak';
import {
  DEFAULT_JAILBREAK_PROFILE,
  JAILBREAK_SETTINGS_KEY,
  normalizeJailbreakProfile,
} from '@/services/ai/jailbreakSettings';
import {
  DEFAULT_JAI_SETTINGS,
  JAI_SETTINGS_KEY,
  normalizeJaiSettings,
  type JaiSettings,
} from '@/services/jai/types';

type ProviderRow = {
  id: string;
  name: string;
  vendor_preset: string;
  protocol: string;
  base_url: string;
  chat_completions_path: string;
  models_path: string;
  enabled: number;
  allow_insecure_http: number;
  supports_stream: number;
  supports_usage: number;
  supports_stream_usage: number;
  supports_models_endpoint: number;
  health_status: string;
  health_checked_at: number | null;
  health_latency_ms: number | null;
  health_error_code: string | null;
  service_type: string;
  preset_key: string | null;
  sort_order: number;
  created_at: number;
  updated_at: number;
};

type ModelRow = {
  id: string;
  provider_id: string;
  api_model_id: string;
  display_name: string;
  role_tag: string | null;
  enabled: number;
  context_window_tokens: number;
  max_output_tokens: number;
  max_tokens_field: string;
  thinking_mode: string;
  supports_temperature: number;
  supports_images: number;
  supports_tools: number;
  reasoning_options_json: string | null;
  default_thinking_level: string | null;
  metadata_source: string | null;
  metadata_updated_at: number | null;
  metadata_verified_at: number | null;
  context_status: string | null;
  reasoning_status: string | null;
  is_user_modified: number;
  metadata_note: string | null;
  first_token_timeout_ms: number;
  idle_timeout_ms: number;
  created_at: number;
  updated_at: number;
};

type PriceRow = {
  id: string;
  model_id: string;
  time_band: string;
  currency: string;
  input_price_per_mtok: number;
  cache_hit_price_per_mtok: number | null;
  output_price_per_mtok: number;
  effective_from: number;
  source_type: string;
  source_note: string | null;
  cache_write_price_per_mtok: number | null;
  price_source: string | null;
  price_status: string | null;
  created_at: number;
};

const PROVIDER_SELECT = `
  SELECT id, name, vendor_preset, protocol, base_url, chat_completions_path,
         models_path, enabled, allow_insecure_http, supports_stream,
         supports_usage, supports_stream_usage, supports_models_endpoint,
         health_status, health_checked_at, health_latency_ms,
         health_error_code, service_type, preset_key, sort_order,
         created_at, updated_at
  FROM providers
`;

const MODEL_SELECT = `
  SELECT id, provider_id, api_model_id, display_name, role_tag, enabled,
         context_window_tokens, max_output_tokens, max_tokens_field,
         thinking_mode, supports_temperature, supports_images, supports_tools,
         reasoning_options_json, default_thinking_level, metadata_source,
         metadata_updated_at, metadata_verified_at, context_status,
         reasoning_status, is_user_modified, metadata_note,
         first_token_timeout_ms, idle_timeout_ms, created_at, updated_at
  FROM models
`;

const PRICE_SELECT = `
  SELECT id, model_id, time_band, currency, input_price_per_mtok,
         cache_hit_price_per_mtok, output_price_per_mtok, effective_from,
         source_type, source_note, cache_write_price_per_mtok, price_source,
         price_status, created_at
  FROM model_prices
`;

const DEFAULT_PROVIDER_KEY = 'provider.default_id';
const DEFAULT_MODEL_KEY = 'route.default_model_id';
const SYSTEM_PROMPT_KEY = 'chat.system_prompt';
const TEMPERATURE_KEY = 'chat.temperature';
const RECENT_MODELS_KEY = 'chat.recent_model_ids';
const RECENT_MODELS_LIMIT = 8;
const FX_RATE_KEY = 'fx.usd_cny';
const FX_SOURCE_KEY = 'fx.usd_cny_source';
const JME_SETTINGS_KEY = 'jme.settings';
/** AGENT-TOOLS-01：联网搜索配置（provider + maxResults，不含 Key）。 */
const WEB_SEARCH_SETTINGS_KEY = 'tools.web_search';
const PC_BRIDGE_CONFIG_KEY = 'pc_bridge.config';
/** iOS-REMEDIATION-01 / T03：主题偏好键。值仅允许 system | light | dark。 */
const THEME_PREFERENCE_KEY = 'ui.theme_preference';
const THEME_PREFERENCE_VALUES = ['system', 'light', 'dark'] as const;
/** JME-MEMORY-OVERVIEW-01：本地整理摘要缓存（派生数据，不含记忆原文）。 */
const LOCAL_OVERVIEW_KEY = 'jme.overview.local_ai.v1';
const MODEL_SYNC_STATE_KEY = 'models.sync.state.v1';

const JME_EXTRACTION_MODES: readonly JmeExtractionMode[] = ['local', 'llm', 'auto'];

/** 只接受白名单字段，未知字段直接丢弃，避免旧版本写入脏配置。 */
function normalizeJmeSettings(raw: unknown): JmeSettings {
  const source = (typeof raw === 'object' && raw !== null
    ? raw
    : {}) as Record<string, unknown>;
  const numberOr = (value: unknown, fallback: number): number => {
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : fallback;
  };
  const booleanOr = (value: unknown, fallback: boolean): boolean =>
    typeof value === 'boolean' ? value : fallback;
  const stringOr = (value: unknown, fallback: string): string =>
    typeof value === 'string' && value.trim().length > 0 ? value.trim() : fallback;

  const mode = source.extractionMode;
  return {
    enabled: booleanOr(source.enabled, DEFAULT_JME_SETTINGS.enabled),
    memorySearchEnabled: booleanOr(
      source.memorySearchEnabled,
      DEFAULT_JME_SETTINGS.memorySearchEnabled,
    ),
    showMemorySources: booleanOr(
      source.showMemorySources,
      DEFAULT_JME_SETTINGS.showMemorySources,
    ),
    autoExtractionEnabled: booleanOr(
      source.autoExtractionEnabled,
      DEFAULT_JME_SETTINGS.autoExtractionEnabled,
    ),
    baseUrl: stringOr(source.baseUrl, DEFAULT_JME_SETTINGS.baseUrl),
    timeoutMs: Math.max(
      500,
      Math.min(60_000, numberOr(source.timeoutMs, DEFAULT_JME_SETTINGS.timeoutMs)),
    ),
    maxResults: Math.max(
      1,
      Math.min(20, numberOr(source.maxResults, DEFAULT_JME_SETTINGS.maxResults)),
    ),
    maxContextChars: Math.max(
      200,
      Math.min(8000, numberOr(source.maxContextChars, DEFAULT_JME_SETTINGS.maxContextChars)),
    ),
    extractionMode: JME_EXTRACTION_MODES.includes(mode as JmeExtractionMode)
      ? (mode as JmeExtractionMode)
      : DEFAULT_JME_SETTINGS.extractionMode,
    minExtractLength: Math.max(
      0,
      Math.min(500, numberOr(source.minExtractLength, DEFAULT_JME_SETTINGS.minExtractLength)),
    ),
    overviewAiEnabled: booleanOr(
      source.overviewAiEnabled,
      DEFAULT_JME_SETTINGS.overviewAiEnabled,
    ),
    overviewAiIntervalHours: Math.max(
      0,
      Math.min(
        168,
        numberOr(
          source.overviewAiIntervalHours,
          DEFAULT_JME_SETTINGS.overviewAiIntervalHours,
        ),
      ),
    ),
  };
}

const VENDOR_PRESETS: readonly VendorPreset[] = ['deepseek', 'openai', 'zhipu', 'custom'];

const SERVICE_TYPES: readonly ServiceType[] = [
  'subscription',
  'pay_as_you_go',
  'custom',
];

function mapProvider(row: ProviderRow): ProviderConfig {
  return {
    id: row.id,
    name: row.name,
    vendorPreset: (VENDOR_PRESETS as readonly string[]).includes(row.vendor_preset)
      ? (row.vendor_preset as VendorPreset)
      : 'custom',
    protocol: 'openai_chat',
    baseUrl: row.base_url,
    chatCompletionsPath: row.chat_completions_path,
    modelsPath: row.models_path,
    enabled: row.enabled === 1,
    serviceType: (SERVICE_TYPES as readonly string[]).includes(row.service_type)
      ? (row.service_type as ServiceType)
      : 'pay_as_you_go',
    presetKey: row.preset_key,
    allowInsecureHttp: row.allow_insecure_http === 1,
    supportsStream: row.supports_stream === 1,
    supportsUsage: row.supports_usage === 1,
    supportsStreamUsage: row.supports_stream_usage === 1,
    supportsModelsEndpoint: row.supports_models_endpoint === 1,
    health: {
      status:
        row.health_status === 'ok' || row.health_status === 'failed'
          ? row.health_status
          : 'unknown',
      checkedAt: row.health_checked_at,
      latencyMs: row.health_latency_ms,
      errorCode: row.health_error_code,
    },
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function parseMetadataStatus(value: string | null): MetadataStatus | null {
  if (
    value === 'verified' ||
    value === 'third_party' ||
    value === 'estimated' ||
    value === 'unknown' ||
    value === 'user_defined'
  ) {
    return value;
  }
  return null;
}

function parseReasoningOptions(
  raw: string | null,
): readonly ReasoningOption[] | null {
  if (raw === null || raw.trim().length === 0) {
    return null;
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed) ? (parsed as ReasoningOption[]) : null;
  } catch {
    return null;
  }
}

function mapModel(row: ModelRow): ModelConfig {
  return {
    id: row.id,
    providerId: row.provider_id,
    apiModelId: row.api_model_id,
    displayName: row.display_name,
    roleTag:
      row.role_tag !== null &&
      ['fast', 'pro', 'reasoning', 'review'].includes(row.role_tag)
        ? (row.role_tag as ModelConfig['roleTag'])
        : null,
    enabled: row.enabled === 1,
    contextWindowTokens: row.context_window_tokens,
    maxOutputTokens: row.max_output_tokens,
    maxTokensField:
      (['max_tokens', 'max_completion_tokens', 'omit'] as const).includes(
        row.max_tokens_field as ModelConfig['maxTokensField'],
      )
        ? (row.max_tokens_field as ModelConfig['maxTokensField'])
        : 'max_tokens',
    thinkingMode: (['omit', 'enabled', 'disabled'] as const).includes(
      row.thinking_mode as ModelConfig['thinkingMode'],
    )
      ? (row.thinking_mode as ModelConfig['thinkingMode'])
      : 'omit',
    supportsTemperature: row.supports_temperature === 1,
    supportsImages: row.supports_images === 1,
    supportsTools: row.supports_tools === 1,
    reasoningOptions: parseReasoningOptions(row.reasoning_options_json),
    defaultThinkingLevel: row.default_thinking_level,
    metadataSource: row.metadata_source,
    metadataUpdatedAt: row.metadata_updated_at,
    metadataVerifiedAt: row.metadata_verified_at,
    contextStatus: parseMetadataStatus(row.context_status),
    reasoningStatus: parseMetadataStatus(row.reasoning_status),
    isUserModified: row.is_user_modified === 1,
    metadataNote: row.metadata_note,
    firstReplyDelayMs: row.first_token_timeout_ms,
    idleTimeoutMs: row.idle_timeout_ms,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

function mapPrice(row: PriceRow): PriceEntry {
  return {
    id: row.id,
    modelId: row.model_id,
    timeBand:
      row.time_band === 'peak' || row.time_band === 'off_peak'
        ? row.time_band
        : 'all_day',
    currency: row.currency === 'USD' ? 'USD' : 'CNY',
    inputPerMtok: row.input_price_per_mtok,
    outputPerMtok: row.output_price_per_mtok,
    cacheHitPerMtok: row.cache_hit_price_per_mtok,
    cacheWritePerMtok: row.cache_write_price_per_mtok,
    effectiveFrom: row.effective_from,
    sourceType:
      row.source_type === 'official_page' || row.source_type === 'imported'
        ? row.source_type
        : 'manual',
    sourceNote: row.source_note,
    priceSource: row.price_source,
    priceStatus: parseMetadataStatus(row.price_status),
    createdAt: row.created_at,
  };
}

export class SqliteProviderRepository implements ProviderRepository {
  constructor(private readonly db: SqlDb) {}

  async listProviders(): Promise<readonly ProviderConfig[]> {
    const rows = await this.db.getAllAsync<ProviderRow>(
      `${PROVIDER_SELECT} ORDER BY sort_order ASC, created_at ASC, id ASC`,
    );
    return rows.map(mapProvider);
  }

  async getProvider(id: Id): Promise<ProviderConfig | null> {
    const row = await this.db.getFirstAsync<ProviderRow>(
      `${PROVIDER_SELECT} WHERE id = ?`,
      [id],
    );
    return row === null ? null : mapProvider(row);
  }

  async createProvider(input: NewProviderInput): Promise<ProviderConfig> {
    const now = Date.now();
    const updatedAt = input.updatedAt && input.updatedAt > 0 ? input.updatedAt : now;
    const id =
      input.id && input.id.trim().length > 0
        ? input.id.trim()
        : `prv_${now.toString(36)}_${Math.floor(Math.random() * 0xffff)
            .toString(16)
            .padStart(4, '0')}`;
    await this.db.runAsync(
      `INSERT INTO providers
        (id, name, vendor_preset, protocol, base_url, chat_completions_path,
         models_path, enabled, allow_insecure_http, supports_stream,
         supports_usage, supports_stream_usage, supports_models_endpoint,
         peak_schedule_json, extra_headers_json, health_status,
         health_checked_at, health_latency_ms, health_error_code,
         service_type, preset_key, sort_order, created_at, updated_at)
       VALUES (?, ?, ?, 'openai_chat', ?, ?, ?, ?, ?, 1, 1, 0, 1,
               NULL, NULL, 'unknown', NULL, NULL, NULL, ?, ?, 0, ?, ?)`,
      [
        id,
        input.name,
        input.vendorPreset,
        input.baseUrl,
        input.chatCompletionsPath,
        input.modelsPath,
        input.enabled ? 1 : 0,
        input.allowInsecureHttp ? 1 : 0,
        input.serviceType ?? 'pay_as_you_go',
        input.presetKey ?? null,
        now,
        updatedAt,
      ],
    );
    const created = await this.getProvider(id);
    if (created === null) {
      throw new Error('Provider 创建后读取失败。');
    }
    return created;
  }

  async updateProvider(input: ProviderUpdateInput): Promise<void> {
    const now =
      input.updatedAt && input.updatedAt > 0 ? input.updatedAt : Date.now();
    await this.db.runAsync(
      `UPDATE providers
       SET name = ?, vendor_preset = ?, base_url = ?,
           chat_completions_path = ?, models_path = ?,
           enabled = ?, allow_insecure_http = ?,
           service_type = COALESCE(?, service_type), updated_at = ?
       WHERE id = ?`,
      [
        input.name,
        input.vendorPreset,
        input.baseUrl,
        input.chatCompletionsPath,
        input.modelsPath,
        input.enabled ? 1 : 0,
        input.allowInsecureHttp ? 1 : 0,
        input.serviceType ?? null,
        now,
        input.id,
      ],
    );
  }

  async deleteProvider(id: Id): Promise<void> {
    // models / model_prices 依赖外键 ON DELETE CASCADE，由 SQLite 清理。
    await this.db.runAsync('DELETE FROM providers WHERE id = ?', [id]);
  }

  async setProviderEnabled(id: Id, enabled: boolean): Promise<void> {
    await this.db.runAsync(
      'UPDATE providers SET enabled = ?, updated_at = ? WHERE id = ?',
      [enabled ? 1 : 0, Date.now(), id],
    );
  }

  async recordProviderHealth(id: Id, health: ProviderHealth): Promise<void> {
    await this.db.runAsync(
      `UPDATE providers
       SET health_status = ?, health_checked_at = ?, health_latency_ms = ?,
           health_error_code = ?, updated_at = ?
       WHERE id = ?`,
      [
        health.status,
        health.checkedAt,
        health.latencyMs,
        health.errorCode,
        Date.now(),
        id,
      ],
    );
  }

  async listModels(providerId: Id): Promise<readonly ModelConfig[]> {
    const rows = await this.db.getAllAsync<ModelRow>(
      `${MODEL_SELECT} WHERE provider_id = ? ORDER BY created_at ASC, id ASC`,
      [providerId],
    );
    return rows.map(mapModel);
  }

  async getModel(id: Id): Promise<ModelConfig | null> {
    const row = await this.db.getFirstAsync<ModelRow>(
      `${MODEL_SELECT} WHERE id = ?`,
      [id],
    );
    return row === null ? null : mapModel(row);
  }

  async createModel(input: NewModelInput): Promise<ModelConfig> {
    const now = Date.now();
    const updatedAt = input.updatedAt && input.updatedAt > 0 ? input.updatedAt : now;
    const id =
      input.id && input.id.trim().length > 0
        ? input.id.trim()
        : `mdl_${now.toString(36)}_${Math.floor(Math.random() * 0xffff)
            .toString(16)
            .padStart(4, '0')}`;
    await this.db.runAsync(
      `INSERT INTO models
        (id, provider_id, api_model_id, display_name, role_tag, enabled,
         context_window_tokens, max_output_tokens, max_tokens_field,
         thinking_mode, supports_temperature, supports_images, supports_tools,
         reasoning_options_json, default_thinking_level, metadata_source,
         metadata_updated_at, metadata_verified_at, context_status,
         reasoning_status, is_user_modified, metadata_note,
         first_token_timeout_ms, idle_timeout_ms, id_source, params_source,
         created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
               ?, ?, 'manual', 'manual', ?, ?)`,
      [
        id,
        input.providerId,
        input.apiModelId,
        input.displayName,
        input.roleTag,
        input.enabled ? 1 : 0,
        input.contextWindowTokens,
        input.maxOutputTokens,
        input.maxTokensField,
        input.thinkingMode,
        input.supportsTemperature ? 1 : 0,
        input.supportsImages ? 1 : 0,
        input.supportsTools ? 1 : 0,
        input.reasoningOptions !== undefined && input.reasoningOptions !== null
          ? JSON.stringify(input.reasoningOptions)
          : null,
        input.defaultThinkingLevel ?? null,
        input.metadataSource ?? (input.isUserModified ? 'user' : null),
        input.metadataSource !== undefined && input.metadataSource !== null
          ? now
          : null,
        null,
        input.metadataSource !== undefined && input.metadataSource !== null
          ? 'unknown'
          : input.isUserModified
            ? 'user_defined'
            : null,
        input.metadataSource !== undefined && input.metadataSource !== null
          ? 'unknown'
          : input.isUserModified
            ? 'user_defined'
            : null,
        input.isUserModified ? 1 : 0,
        input.metadataNote ?? null,
        input.firstReplyDelayMs,
        input.idleTimeoutMs,
        now,
        updatedAt,
      ],
    );
    const created = await this.getModel(id);
    if (created === null) {
      throw new Error('模型创建后读取失败。');
    }
    return created;
  }

  async updateModel(
    model: ModelConfig,
    updatedAtOverride?: number,
  ): Promise<void> {
    const nextUpdatedAt =
      updatedAtOverride && updatedAtOverride > 0
        ? updatedAtOverride
        : Date.now();
    await this.db.runAsync(
      `UPDATE models
       SET api_model_id = ?, display_name = ?, role_tag = ?, enabled = ?,
           context_window_tokens = ?, max_output_tokens = ?,
           max_tokens_field = ?, thinking_mode = ?, supports_temperature = ?,
           supports_images = ?, supports_tools = ?, reasoning_options_json = ?,
           default_thinking_level = ?, metadata_source = ?,
           metadata_updated_at = ?, metadata_verified_at = ?,
           context_status = ?, reasoning_status = ?, is_user_modified = ?,
           metadata_note = ?, first_token_timeout_ms = ?, idle_timeout_ms = ?,
           updated_at = ?
       WHERE id = ?`,
      [
        model.apiModelId,
        model.displayName,
        model.roleTag,
        model.enabled ? 1 : 0,
        model.contextWindowTokens,
        model.maxOutputTokens,
        model.maxTokensField,
        model.thinkingMode,
        model.supportsTemperature ? 1 : 0,
        model.supportsImages ? 1 : 0,
        model.supportsTools ? 1 : 0,
        model.reasoningOptions === null
          ? null
          : JSON.stringify(model.reasoningOptions),
        model.defaultThinkingLevel,
        model.metadataSource,
        model.metadataUpdatedAt,
        model.metadataVerifiedAt,
        model.contextStatus,
        model.reasoningStatus,
        model.isUserModified ? 1 : 0,
        model.metadataNote,
        model.firstReplyDelayMs,
        model.idleTimeoutMs,
        nextUpdatedAt,
        model.id,
      ],
    );
  }

  async deleteModel(id: Id): Promise<void> {
    await this.db.runAsync('DELETE FROM models WHERE id = ?', [id]);
  }

  async appendPrice(input: NewPriceInput): Promise<PriceEntry> {
    const now = Date.now();
    const id = `price_${now.toString(36)}_${Math.floor(Math.random() * 0xffff)
      .toString(16)
      .padStart(4, '0')}`;
    await this.db.runAsync(
      `INSERT INTO model_prices
        (id, model_id, time_band, currency, input_price_per_mtok,
         cache_hit_price_per_mtok, output_price_per_mtok, cache_write_price_per_mtok,
         effective_from, source_type, source_note, price_source, price_status,
         created_at)
       VALUES (?, ?, 'all_day', ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        id,
        input.modelId,
        input.currency,
        input.inputPerMtok,
        input.cacheHitPerMtok,
        input.outputPerMtok,
        input.cacheWritePerMtok ?? null,
        input.effectiveFrom,
        input.sourceType,
        input.sourceNote,
        input.priceSource ?? null,
        input.priceStatus ?? null,
        now,
      ],
    );
    const created = await this.db.getFirstAsync<PriceRow>(
      `${PRICE_SELECT} WHERE id = ?`,
      [id],
    );
    if (created === null) {
      throw new Error('价格写入后读取失败。');
    }
    return mapPrice(created);
  }

  async getActivePrice(modelId: Id, atMs?: number): Promise<PriceEntry | null> {
    const at = atMs ?? Date.now();
    const row = await this.db.getFirstAsync<PriceRow>(
      `${PRICE_SELECT}
       WHERE model_id = ? AND effective_from <= ?
       ORDER BY effective_from DESC, created_at DESC
       LIMIT 1`,
      [modelId, at],
    );
    return row === null ? null : mapPrice(row);
  }

  async getDefaultProviderId(): Promise<Id | null> {
    const row = await this.db.getFirstAsync<{ setting_value: string }>(
      'SELECT setting_value FROM app_settings WHERE setting_key = ?',
      [DEFAULT_PROVIDER_KEY],
    );
    const value = row?.setting_value ?? '';
    return value.length > 0 ? value : null;
  }

  async setDefaultProviderId(id: Id | null): Promise<void> {
    await this.writeSetting(DEFAULT_PROVIDER_KEY, id ?? '', 'string');
  }

  async getDefaultModelId(): Promise<Id | null> {
    const value = await this.readSetting(DEFAULT_MODEL_KEY);
    return value !== null && value.length > 0 ? value : null;
  }

  async setDefaultModelId(id: Id | null): Promise<void> {
    await this.writeSetting(DEFAULT_MODEL_KEY, id ?? '', 'string');
  }

  async getChatSystemPrompt(): Promise<string | null> {
    const value = await this.readSetting(SYSTEM_PROMPT_KEY);
    return value !== null && value.trim().length > 0 ? value : null;
  }

  async getChatTemperature(): Promise<number | null> {
    const value = await this.readSetting(TEMPERATURE_KEY);
    if (value === null) {
      return null;
    }
    const parsed = Number(value);
    return Number.isFinite(parsed) && parsed >= 0 && parsed <= 2
      ? parsed
      : null;
  }

  private async readSetting(key: string): Promise<string | null> {
    const row = await this.db.getFirstAsync<{ setting_value: string }>(
      'SELECT setting_value FROM app_settings WHERE setting_key = ?',
      [key],
    );
    return row?.setting_value ?? null;
  }

  async getRecentModelIds(): Promise<readonly Id[]> {
    const value = await this.readSetting(RECENT_MODELS_KEY);
    if (value === null || value.trim().length === 0) {
      return [];
    }
    try {
      const parsed = JSON.parse(value) as unknown;
      if (!Array.isArray(parsed)) {
        return [];
      }
      return parsed
        .filter((item): item is string => typeof item === 'string')
        .filter((item) => item.length > 0)
        .slice(0, RECENT_MODELS_LIMIT);
    } catch {
      return [];
    }
  }

  async addRecentModelId(id: Id): Promise<readonly Id[]> {
    const current = await this.getRecentModelIds();
    const next = [id, ...current.filter((item) => item !== id)].slice(
      0,
      RECENT_MODELS_LIMIT,
    );
    await this.writeSetting(
      RECENT_MODELS_KEY,
      JSON.stringify(next),
      'json',
    );
    return next;
  }

  private async writeSetting(
    key: string,
    value: string,
    valueType: 'string' | 'real' | 'json',
  ): Promise<void> {
    await this.db.runAsync(
      `INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(setting_key) DO UPDATE
         SET setting_value = excluded.setting_value, updated_at = excluded.updated_at`,
      [key, value, valueType, Date.now()],
    );
  }

  async getUsdCnyRate(): Promise<FxRate | null> {
    const valueRow = await this.db.getFirstAsync<{
      setting_value: string;
      updated_at: number;
    }>(
      'SELECT setting_value, updated_at FROM app_settings WHERE setting_key = ?',
      [FX_RATE_KEY],
    );
    if (valueRow === null) {
      return null;
    }
    const rate = Number(valueRow.setting_value);
    if (!Number.isFinite(rate) || rate <= 0) {
      return null;
    }
    const sourceRow = await this.db.getFirstAsync<{ setting_value: string }>(
      'SELECT setting_value FROM app_settings WHERE setting_key = ?',
      [FX_SOURCE_KEY],
    );
    return {
      rate,
      source: sourceRow?.setting_value ?? 'manual',
      updatedAt: valueRow.updated_at,
    };
  }

  async getJmeSettings(): Promise<JmeSettings> {
    const raw = await this.readSetting(JME_SETTINGS_KEY);
    if (raw === null || raw.trim().length === 0) {
      return { ...DEFAULT_JME_SETTINGS };
    }
    try {
      return normalizeJmeSettings(JSON.parse(raw) as unknown);
    } catch {
      return { ...DEFAULT_JME_SETTINGS };
    }
  }

  async setJmeSettings(settings: JmeSettings): Promise<void> {
    await this.writeSetting(
      JME_SETTINGS_KEY,
      JSON.stringify(normalizeJmeSettings(settings)),
      'json',
    );
  }

  async getWebSearchSettings(): Promise<WebSearchSettings> {
    const raw = await this.readSetting(WEB_SEARCH_SETTINGS_KEY);
    if (raw === null || raw.trim().length === 0) {
      return normalizeWebSearchSettings(null);
    }
    try {
      return normalizeWebSearchSettings(JSON.parse(raw) as unknown);
    } catch {
      return normalizeWebSearchSettings(null);
    }
  }

  async setWebSearchSettings(settings: WebSearchSettings): Promise<void> {
    await this.writeSetting(
      WEB_SEARCH_SETTINGS_KEY,
      JSON.stringify(normalizeWebSearchSettings(settings)),
      'json',
    );
  }

  /**
   * JB-01：读取破甲配置。未配置、行缺失、JSON 损坏、字段非法——
   * 一律经由 `normalizeJailbreakProfile` 收敛为 `off`，绝不抛错。
   */
  async getJailbreakProfile(): Promise<JailbreakProfile> {
    const raw = await this.readSetting(JAILBREAK_SETTINGS_KEY);
    if (raw === null || raw.trim().length === 0) {
      return { ...DEFAULT_JAILBREAK_PROFILE };
    }
    try {
      return normalizeJailbreakProfile(JSON.parse(raw) as unknown);
    } catch {
      return { ...DEFAULT_JAILBREAK_PROFILE };
    }
  }

  /** JB-01：写入破甲配置。先净化再落库，保证写进去的就是读回来的。 */
  async setJailbreakProfile(profile: JailbreakProfile): Promise<void> {
    await this.writeSetting(
      JAILBREAK_SETTINGS_KEY,
      JSON.stringify(normalizeJailbreakProfile(profile)),
      'json',
    );
  }

  async getPcBridgeConfig(): Promise<PcBridgeConfig | null> {
    const raw = await this.readSetting(PC_BRIDGE_CONFIG_KEY);
    if (raw === null || raw.trim().length === 0) {
      return null;
    }
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (typeof parsed !== 'object' || parsed === null) {
        return null;
      }
      const baseUrl = (parsed as { baseUrl?: unknown }).baseUrl;
      if (typeof baseUrl !== 'string' || baseUrl.trim().length === 0) {
        return null;
      }
      return { baseUrl: baseUrl.trim() };
    } catch {
      return null;
    }
  }

  /** 只写入 baseUrl 字段；令牌永远不经过 SQLite。 */
  async setPcBridgeConfig(config: PcBridgeConfig): Promise<void> {
    await this.writeSetting(
      PC_BRIDGE_CONFIG_KEY,
      JSON.stringify({ baseUrl: config.baseUrl.trim() }),
      'json',
    );
  }

  async getThemePreference(): Promise<'system' | 'light' | 'dark' | null> {
    const value = await this.readSetting(THEME_PREFERENCE_KEY);
    return isThemePreference(value) ? value : null;
  }

  async setThemePreference(
    preference: 'system' | 'light' | 'dark',
  ): Promise<void> {
    if (!isThemePreference(preference)) {
      throw new Error('非法的主题偏好值。');
    }
    await this.writeSetting(THEME_PREFERENCE_KEY, preference, 'string');
  }

  async getLocalOverviewState(): Promise<string | null> {
    return this.readSetting(LOCAL_OVERVIEW_KEY);
  }

  async setLocalOverviewState(value: string): Promise<void> {
    await this.writeSetting(LOCAL_OVERVIEW_KEY, value, 'json');
  }

  async getModelSyncState(): Promise<string | null> {
    return this.readSetting(MODEL_SYNC_STATE_KEY);
  }

  async setModelSyncState(value: string): Promise<void> {
    await this.writeSetting(MODEL_SYNC_STATE_KEY, value, 'json');
  }

  async getJaiSettings(): Promise<JaiSettings> {
    const raw = await this.readSetting(JAI_SETTINGS_KEY);
    if (raw === null || raw.trim().length === 0) {
      return { ...DEFAULT_JAI_SETTINGS };
    }
    try {
      return normalizeJaiSettings(JSON.parse(raw) as unknown);
    } catch {
      return { ...DEFAULT_JAI_SETTINGS };
    }
  }

  async setJaiSettings(settings: JaiSettings): Promise<void> {
    await this.writeSetting(
      JAI_SETTINGS_KEY,
      JSON.stringify(normalizeJaiSettings(settings)),
      'json',
    );
  }
}

function isThemePreference(
  value: unknown,
): value is 'system' | 'light' | 'dark' {
  return (
    typeof value === 'string' &&
    (THEME_PREFERENCE_VALUES as readonly string[]).includes(value)
  );
}

/** 供 UI/单一来源使用：价格币种的合法值。 */
export function isPriceCurrency(value: string): value is PriceCurrency {
  return value === 'CNY' || value === 'USD';
}
