import type { EpochMs, Id } from '@/types/jarvis-contracts';

/**
 * T1.5 Provider 运行期模型。字段与 V1.0.1 数据库设计的
 * providers / models / model_prices 表对齐。
 * API Key 永不出现在本文件的任何类型里：密钥只经 SecureStore 按需读取。
 */

export type ProviderProtocol = 'openai_chat';

export type VendorPreset = 'deepseek' | 'openai' | 'zhipu' | 'custom';

/** 产品计费分类（与 API 协议无关）：订阅 / 按量付费 / 自定义。 */
export type ServiceType = 'subscription' | 'pay_as_you_go' | 'custom';

export type ProviderHealthStatus = 'unknown' | 'ok' | 'failed';

export interface ProviderHealth {
  status: ProviderHealthStatus;
  checkedAt: EpochMs | null;
  latencyMs: number | null;
  errorCode: string | null;
}

export interface ProviderConfig {
  id: Id;
  name: string;
  vendorPreset: VendorPreset;
  protocol: ProviderProtocol;
  baseUrl: string;
  chatCompletionsPath: string;
  modelsPath: string;
  enabled: boolean;
  /** T1.6.2：产品计费分类。 */
  serviceType: ServiceType;
  /** T1.6.2：来源预设 key（自定义为空）。 */
  presetKey: string | null;
  /** 为 true 时连接测试允许 http:// Base URL（仅本机开发联调）。 */
  allowInsecureHttp: boolean;
  supportsStream: boolean;
  supportsUsage: boolean;
  supportsStreamUsage: boolean;
  supportsModelsEndpoint: boolean;
  health: ProviderHealth;
  sortOrder: number;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export type ModelRoleTag = 'fast' | 'pro' | 'reasoning' | 'review';

export type MaxTokensField = 'max_tokens' | 'max_completion_tokens' | 'omit';

export interface ModelConfig {
  id: Id;
  providerId: Id;
  /** 真正发送给服务商的模型 ID，与 displayName 分离。 */
  apiModelId: string;
  /** 仅用于 UI 展示的模型名称。 */
  displayName: string;
  roleTag: ModelRoleTag | null;
  enabled: boolean;
  contextWindowTokens: number;
  maxOutputTokens: number;
  maxTokensField: MaxTokensField;
  thinkingMode: 'omit' | 'enabled' | 'disabled';
  supportsTemperature: boolean;
  /** T1.8：模型能力与元数据（自动同步 + 来源追踪）。 */
  supportsImages: boolean;
  supportsTools: boolean;
  reasoningOptions: readonly ReasoningOption[] | null;
  defaultThinkingLevel: string | null;
  metadataSource: string | null;
  metadataUpdatedAt: EpochMs | null;
  metadataVerifiedAt: EpochMs | null;
  contextStatus: MetadataStatus | null;
  reasoningStatus: MetadataStatus | null;
  /** true = 用户手工录入/修改过：自动同步不得覆盖名称/上下文/输出/价格。 */
  isUserModified: boolean;
  metadataNote: string | null;
  /** 对应库列 first_token_timeout_ms。 */
  firstReplyDelayMs: number;
  idleTimeoutMs: number;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export type PriceCurrency = 'CNY' | 'USD';

/** T1.8：元数据可信状态。unknown 不等于免费，价格为空即不能发送。 */
export type MetadataStatus =
  | 'verified'
  | 'third_party'
  | 'estimated'
  | 'unknown'
  | 'user_defined';

export type ReasoningLevel =
  | 'none'
  | 'low'
  | 'medium'
  | 'high'
  | 'xhigh'
  | 'max';

/** 思考强度参数形态（按厂商真实资料，不统一强加）。 */
export type ReasoningOption =
  | { type: 'toggle' }
  | { type: 'effort'; values: readonly string[] }
  | { type: 'other'; raw: string };

export type PriceSourceType = 'official_page' | 'manual' | 'imported';

export interface PriceEntry {
  id: Id;
  modelId: Id;
  timeBand: 'all_day' | 'peak' | 'off_peak';
  currency: PriceCurrency;
  /** 每 100 万 token 的原币种单价。 */
  inputPerMtok: number;
  outputPerMtok: number;
  cacheHitPerMtok: number | null;
  /** 缓存写入价（数据源提供时；缺失不假设免费）。 */
  cacheWritePerMtok: number | null;
  effectiveFrom: EpochMs;
  sourceType: PriceSourceType;
  sourceNote: string | null;
  /** T1.8：价格来源与可信状态。 */
  priceSource: string | null;
  priceStatus: MetadataStatus | null;
  createdAt: EpochMs;
}

/** 新建 Provider 的输入。id/健康状态/时间戳由 Store 生成，同步时可显式指定。 */
export interface NewProviderInput {
  id?: Id;
  updatedAt?: EpochMs;
  name: string;
  vendorPreset: VendorPreset;
  baseUrl: string;
  chatCompletionsPath: string;
  modelsPath: string;
  enabled: boolean;
  allowInsecureHttp: boolean;
  /** 缺省按 pay_as_you_go 落库（兼容 T1.5 调用方）。 */
  serviceType?: ServiceType;
  presetKey?: string | null;
}

/** Provider 可编辑字段的完整更新。ID 不可变。 */
export interface ProviderUpdateInput {
  id: Id;
  updatedAt?: EpochMs;
  name: string;
  vendorPreset: VendorPreset;
  baseUrl: string;
  chatCompletionsPath: string;
  modelsPath: string;
  enabled: boolean;
  allowInsecureHttp: boolean;
  /** 缺省保持数据库现值。 */
  serviceType?: ServiceType;
}

export interface NewModelInput {
  id?: Id;
  updatedAt?: EpochMs;
  providerId: Id;
  apiModelId: string;
  displayName: string;
  roleTag: ModelRoleTag | null;
  enabled: boolean;
  contextWindowTokens: number;
  maxOutputTokens: number;
  maxTokensField: MaxTokensField;
  thinkingMode: 'omit' | 'enabled' | 'disabled';
  supportsTemperature: boolean;
  supportsImages?: boolean;
  supportsTools?: boolean;
  reasoningOptions?: readonly ReasoningOption[] | null;
  defaultThinkingLevel?: string | null;
  metadataSource?: string | null;
  metadataNote?: string | null;
  /** 缺省 false：目录/探测导入；用户表单保存应传 true。 */
  isUserModified?: boolean;
  /** 对应库列 first_token_timeout_ms。 */
  firstReplyDelayMs: number;
  idleTimeoutMs: number;
}

/** 价格采用“只追加新版本”策略：同一模型写入新行。 */
export interface NewPriceInput {
  modelId: Id;
  currency: PriceCurrency;
  inputPerMtok: number;
  outputPerMtok: number;
  cacheHitPerMtok: number | null;
  /** 数据源提供时记录；缺失保持 null，不按 0 处理。 */
  cacheWritePerMtok?: number | null;
  effectiveFrom: EpochMs;
  sourceType: PriceSourceType;
  sourceNote: string | null;
  priceSource?: string | null;
  priceStatus?: MetadataStatus | null;
}

export interface FxRate {
  /** USD 兑 CNY，必须 > 0。 */
  rate: number;
  source: string;
  updatedAt: EpochMs;
}
