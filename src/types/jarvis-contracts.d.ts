/**
 * JarvisAI V1.0 类型契约（权威定义，仅类型声明，无运行时代码）
 *
 * 对应文档：04-API接口设计.md、05-长期记忆引擎设计.md、06-成本控制系统设计.md、08-安全设计.md
 * 对应表结构：schema/v1_init.sql（字段名的 snake_case 与此处 camelCase 一一对应）
 *
 * 使用方式：P1 时复制为 src/types/jarvis-contracts.d.ts。
 * 约束：
 *   1. 任何类型都不得包含 API Key 字段；ProviderCredentials 只允许在内存中传递。
 *   2. 金额一律使用 MicroCny（整数）。单价字段单位是“每 100 万 token 的原币种金额”。
 *   3. 修改本文件必须同步修改相关文档，并记入 docs/CHANGELOG.md。
 */

// ---------------------------------------------------------------------------
// 基础类型
// ---------------------------------------------------------------------------

/** UUID v4，由 expo-crypto 的 randomUUID() 生成。 */
export type Id = string;
/** Unix 毫秒时间戳（UTC）。 */
export type EpochMs = number;
/** 整数金额，单位 micro-CNY：1 元 = 1_000_000。 */
export type MicroCny = number;

export type Ledger = 'dev' | 'runtime';
export type EntrySource = 'app' | 'manual';
export type Currency = 'CNY' | 'USD';
export type VendorPreset = 'deepseek' | 'openai' | 'custom';
/** 协议与厂商分离：V1 只实现 openai_chat（Chat Completions 兼容格式）。 */
export type Protocol = 'openai_chat';
export type RoleTag = 'fast' | 'pro' | 'reasoning' | 'review';
export type MaxTokensField = 'max_tokens' | 'max_completion_tokens' | 'omit';
export type ThinkingMode = 'omit' | 'enabled' | 'disabled';
export type TimeBand = 'all_day' | 'peak' | 'off_peak';
export type MessageRole = 'user' | 'assistant';
export type MessageStatus = 'streaming' | 'done' | 'stopped' | 'error';
export type RouteMode = 'manual' | 'auto';
export type MemoryType = 'profile' | 'preference' | 'project' | 'fact' | 'todo' | 'temp';
export type MemoryOrigin = 'manual' | 'rule' | 'auto';
export type CandidateStatus =
  | 'pending' | 'conflict' | 'accepted' | 'auto_saved' | 'merged' | 'rejected' | 'undone';
export type RequestStatus = 'success' | 'failed' | 'aborted' | 'interrupted';
/** none = 服务商明确拒绝且确定未计费（与 UsageReport.source 的 none 对应）。 */
export type UsageSource = 'provider' | 'estimated' | 'reserved' | 'manual' | 'none';
export type TaskKind = 'chat' | 'qa' | 'long_text' | 'reasoning' | 'code_review' | 'evaluation';
export type BudgetLevel = 'normal' | 'warn' | 'restrict' | 'confirm' | 'stop';

// ---------------------------------------------------------------------------
// 错误码（说明与 UI 映射见 04 第 10 节、07 第 6 节）
// ---------------------------------------------------------------------------

export type ProviderErrorCode =
  | 'AUTH_FAILED'
  | 'BAD_REQUEST'
  | 'PAYMENT_REQUIRED'
  | 'NOT_FOUND'
  | 'RATE_LIMITED'
  | 'SERVER_ERROR'
  | 'NETWORK_ERROR'
  | 'TIMEOUT_FIRST_TOKEN'
  | 'TIMEOUT_IDLE'
  | 'TIMEOUT_TOTAL'
  | 'ABORTED'
  | 'MALFORMED_RESPONSE'
  | 'UNKNOWN';

export type AppErrorCode =
  | 'KEY_MISSING'
  | 'PROVIDER_DISABLED'
  | 'MODEL_DISABLED'
  | 'PRICE_NOT_FOUND'
  | 'CONTEXT_TOO_LONG'
  | 'NO_DEFAULT_MODEL'
  | 'ROUTE_NO_CANDIDATE'
  | 'ROUTE_RESTRICTED'
  | 'BUDGET_CONFIRM_REQUIRED'
  | 'BUDGET_EXHAUSTED'
  | 'BUDGET_INSUFFICIENT'
  | 'DB_ERROR'
  | 'MIGRATION_FAILED'
  | 'BACKUP_INVALID'
  | 'BACKUP_DECRYPT_FAILED'
  | 'RESTORE_FAILED'
  | 'UNKNOWN';

// ---------------------------------------------------------------------------
// 服务商与模型
// ---------------------------------------------------------------------------

/** 峰谷时段规则，时区固定为北京时间（UTC+8，无夏令时）。不在 peak 内的时段视为 off_peak。 */
export interface PeakSchedule {
  timezone: 'Asia/Shanghai';
  peak: ReadonlyArray<{
    /** 1 = 周一 … 7 = 周日 */
    days: ReadonlyArray<number>;
    /** [开始, 结束) 形如 ["09:00", "12:00"] */
    windows: ReadonlyArray<readonly [string, string]>;
  }>;
}

export interface ProviderCapabilities {
  supportsStream: boolean;
  /** 非流式或流式响应是否会返回 usage；false 时一律按本地估算记账。 */
  supportsUsage: boolean;
  /** 流式请求能否返回 usage（stream_options.include_usage 或服务商默认附带）。 */
  supportsStreamUsage: boolean;
  supportsModelsEndpoint: boolean;
}

export interface ProviderConfig {
  id: Id;
  name: string;
  vendorPreset: VendorPreset;
  protocol: Protocol;
  /** 不含末尾斜杠，例如 https://api.deepseek.com */
  baseUrl: string;
  /** 相对 baseUrl 的对话路径，必须以 / 开头，例如 /chat/completions 或 /v1/chat/completions。 */
  chatCompletionsPath: string;
  /** 相对 baseUrl 的模型列表路径，必须以 / 开头，例如 /models 或 /v1/models。 */
  modelsPath: string;
  enabled: boolean;
  capabilities: ProviderCapabilities;
  peakSchedule: PeakSchedule | null;
  /** 额外请求头。禁止包含 Authorization、Content-Type 等（运行时校验）。 */
  extraHeaders: Readonly<Record<string, string>>;
}

/** 只存在于内存中。禁止写入日志、数据库、错误对象、UI 状态或备份文件。 */
export interface ProviderCredentials {
  readonly apiKey: string;
}

export interface ModelConfig {
  id: Id;
  providerId: Id;
  /** 真实 API model 参数，发送给服务商。 */
  apiModelId: string;
  /** 仅用于界面显示，禁止发送给服务商。 */
  displayName: string;
  roleTag: RoleTag | null;
  enabled: boolean;
  contextWindowTokens: number;
  maxOutputTokens: number;
  maxTokensField: MaxTokensField;
  thinkingMode: ThinkingMode;
  supportsTemperature: boolean;
  firstTokenTimeoutMs: number;
  idleTimeoutMs: number;
  idSource: 'manual' | 'probed';
  paramsSource: 'manual' | 'probed' | 'preset';
}

export interface ModelPrice {
  id: Id;
  modelId: Id;
  timeBand: TimeBand;
  currency: Currency;
  /** 未命中缓存的输入单价（每 100 万 token） */
  inputPricePerMtok: number;
  /** 命中缓存的输入单价；null 时按 inputPricePerMtok 计费（偏保守）。 */
  cacheHitPricePerMtok: number | null;
  outputPricePerMtok: number;
  effectiveFrom: EpochMs;
  sourceType: 'official_page' | 'manual' | 'imported';
  sourceNote: string | null;
}

/** 价格快照：预留时写入 budget_reservations，结算时原样使用，保证同一请求价格一致。 */
export interface PriceSnapshot {
  priceId: Id;
  timeBand: TimeBand;
  currency: Currency;
  inputPricePerMtok: number;
  /** 已解析：ModelPrice.cacheHitPricePerMtok 为 null 时已回退为 inputPricePerMtok。 */
  cacheHitPricePerMtok: number;
  outputPricePerMtok: number;
  /** currency = 'USD' 时必须有值；CNY 时为 null。 */
  fxUsdCny: number | null;
}

// ---------------------------------------------------------------------------
// 对话与 Provider 调用
// ---------------------------------------------------------------------------

export interface ChatMessageInput {
  role: 'system' | 'user' | 'assistant';
  content: string;
}

export interface ChatCompletionRequest {
  provider: ProviderConfig;
  model: ModelConfig;
  messages: ReadonlyArray<ChatMessageInput>;
  /** 必须显式传入，禁止省略。DeepSeek 思考模式未传 max_tokens 时默认可达 64K。 */
  maxOutputTokens: number;
  /** 仅当 model.supportsTemperature 为 true 且未开启思考模式时才发送。 */
  temperature: number | null;
}

export interface CallContext {
  credentials: ProviderCredentials;
  /** 用户停止或总超时都通过 signal 触发。 */
  signal: AbortSignal;
}

export interface StreamHandlers {
  /** 每次收到非空增量文本时调用。 */
  onDelta: (text: string) => void;
}

export interface UsageReport {
  /** provider：服务商返回；estimated：本地估算；none：无任何用量信息。 */
  source: 'provider' | 'estimated' | 'none';
  inputTokens: number;
  cachedInputTokens: number;
  outputTokens: number;
}

export type FinishReason =
  | 'stop' | 'length' | 'content_filter' | 'tool_calls' | 'aborted' | 'unknown';

export interface ProviderError {
  code: ProviderErrorCode;
  httpStatus: number | null;
  /** 已脱敏，最长 300 字符。禁止包含请求头、Key 或完整响应体。 */
  message: string;
  /** V1 恒为 false：不自动重试。保留字段供未来协议级重试；用户手动重试是新请求。 */
  retryable: boolean;
  /** 无 usage 时的结算策略：none = 确定未计费；reserved = 按预留额保守计费。 */
  chargePolicy: 'none' | 'reserved';
}

export interface ChatOutcome {
  status: 'success' | 'aborted' | 'failed';
  /** 成功、停止或失败时已收到的全部文本（失败时可能为空）。 */
  content: string;
  finishReason: FinishReason;
  usage: UsageReport;
  error: ProviderError | null;
  /** 第几次尝试，从 1 开始。 */
  attempt: number;
  latencyMs: number;
  firstTokenMs: number | null;
}

export interface RemoteModelInfo {
  apiModelId: string;
  name: string | null;
  contextWindowTokens: number | null;
  maxOutputTokens: number | null;
  supportedEffortLevels: ReadonlyArray<string> | null;
}

export type ModelListResult =
  | { ok: true; models: ReadonlyArray<RemoteModelInfo> }
  | { ok: false; error: ProviderError };

export interface AIProvider {
  readonly providerId: string;
  streamChat(
    req: ChatCompletionRequest,
    ctx: CallContext,
    handlers: StreamHandlers
  ): Promise<ChatOutcome>;
  listModels(ctx: CallContext): Promise<ModelListResult>;
}

// ---------------------------------------------------------------------------
// 会话与消息（领域对象，与 conversations / messages 表对应）
// ---------------------------------------------------------------------------

export interface Conversation {
  id: Id;
  title: string;
  modelId: Id | null;
  ledger: 'runtime' | 'dev';
  memoryMode: 'normal' | 'off';
  isArchived: boolean;
  lastMessageAt: EpochMs | null;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export interface Message {
  id: Id;
  conversationId: Id;
  seq: number;
  role: MessageRole;
  content: string;
  status: MessageStatus;
  modelId: Id | null;
  modelNameSnapshot: string | null;
  routeReason: string | null;
  errorCode: string | null;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export interface SendMessageInput {
  conversationId: Id;
  text: string;
  /** 用户在“预算 90% 确认”弹窗中点击继续时为 true，仅对本次请求有效。 */
  confirmBudget: boolean;
  signal: AbortSignal;
}

export type SendMessageResult =
  | {
      kind: 'completed';
      assistantMessageId: Id;
      status: 'done' | 'stopped' | 'error';
      errorCode: string | null;
    }
  | {
      kind: 'blocked';
      code: AppErrorCode;
      budget: BudgetSnapshot | null;
      requiredMicroCny: MicroCny | null;
      shortfallMicroCny: MicroCny | null;
    };

// ---------------------------------------------------------------------------
// 预算与成本
// ---------------------------------------------------------------------------

export interface BudgetSnapshot {
  ledger: Ledger;
  periodId: Id;
  periodKey: string;
  totalMicroCny: MicroCny;
  /** 已结算流水（排除作废）的合计。 */
  spentMicroCny: MicroCny;
  /** 在途预留的合计（未过期）。 */
  reservedMicroCny: MicroCny;
  /** spent 中 usage_source 为 estimated 或 reserved 的部分（界面需单独标注）。 */
  estimatedMicroCny: MicroCny;
  /** (spent + reserved) / total，可大于 1。 */
  usedRatio: number;
  level: BudgetLevel;
}

/**
 * 预留费率：同一模型所有时段中的最高输入、输出单价（保守）。
 * 预留时假设缓存命中为 0。结算时仍使用 PriceSnapshot（当前时段）。
 */
export interface ReservationRates {
  currency: Currency;
  inputPricePerMtok: number;
  outputPricePerMtok: number;
  fxUsdCny: number | null;
}

export interface AuthorizeInput {
  ledger: Ledger;
  conversationId: Id | null;
  provider: ProviderConfig;
  model: ModelConfig;
  /** 当前时段的价格快照，结算时使用。 */
  price: PriceSnapshot;
  /** 用于计算预留金额的最高费率。 */
  reservationRates: ReservationRates;
  messages: ReadonlyArray<ChatMessageInput>;
  requestedMaxOutputTokens: number;
  routeMode: RouteMode;
  roleTag: RoleTag | null;
  confirmed: boolean;
  nowMs: EpochMs;
  /** 用于计算预留过期时间：expires_at = nowMs + timeoutMs + 60 秒。 */
  timeoutMs: number;
}

export type AuthorizeDecision =
  | {
      kind: 'allowed';
      reservationId: Id;
      periodId: Id;
      /** 剩余预算不足时可能被下调，但不低于 256。 */
      maxOutputTokens: number;
      reservedMicroCny: MicroCny;
      budget: BudgetSnapshot;
    }
  | {
      kind: 'confirm_required';
      budget: BudgetSnapshot;
      requiredMicroCny: MicroCny;
    }
  | {
      kind: 'denied';
      code: AppErrorCode;
      budget: BudgetSnapshot | null;
      requiredMicroCny: MicroCny | null;
      shortfallMicroCny: MicroCny | null;
    };

export interface SettleInput {
  reservationId: Id;
  requestStatus: RequestStatus;
  usage: UsageReport;
  chargePolicy: 'none' | 'reserved';
  messageId: Id | null;
  attemptNo: number;
  latencyMs: number | null;
  nowMs: EpochMs;
}

export interface ManualUsageInput {
  ledger: Ledger;
  /** 手动登记时的人民币金额；原币种金额见 originalCurrency 与 originalAmountMicro。 */
  amountMicroCny: MicroCny;
  originalCurrency: Currency;
  originalAmountMicro: number;
  fxUsdCny: number | null;
  /** 例如 “OpenCode（DeepSeek）”。 */
  label: string;
  note: string | null;
  createdAt: EpochMs;
}

// ---------------------------------------------------------------------------
// 模型路由
// ---------------------------------------------------------------------------

export interface RouteCandidate {
  model: ModelConfig;
  providerEnabled: boolean;
  hasCredentials: boolean;
  /** 所有时段中的最高基准价 = 最高输入单价 + 最高输出单价（人民币 / 百万 token，USD 已折算）。用于价格上限比较；无价格为 null。 */
  basePriceCny: number | null;
}

export interface RouteInput {
  mode: RouteMode;
  manualModelId: Id | null;
  /** route.default_model_id：自动模式的价格上限，禁止自动选择比它更贵的模型。 */
  defaultModelId: Id | null;
  taskKind: TaskKind;
  budgetLevel: BudgetLevel;
  candidates: ReadonlyArray<RouteCandidate>;
  suggestUpgrade: boolean;
}

export type RouteDecision =
  | {
      kind: 'selected';
      modelId: Id;
      reason: 'manual' | 'auto';
      taskKind: TaskKind | null;
      /** 任务更适合的更高价模型；只提示，不自动切换。 */
      suggestedUpgradeModelId: Id | null;
    }
  | {
      kind: 'failed';
      code: AppErrorCode;
      excluded: ReadonlyArray<{ modelId: Id; reason: string }>;
    };

// ---------------------------------------------------------------------------
// 长期记忆
// ---------------------------------------------------------------------------

export interface MemoryItem {
  id: Id;
  memoryType: MemoryType;
  content: string;
  normalizedKey: string;
  slotKey: string | null;
  /** 1–5 */
  importance: number;
  origin: MemoryOrigin;
  sourceConversationId: Id | null;
  sourceMessageId: Id | null;
  accessCount: number;
  lastUsedAt: EpochMs | null;
  expiresAt: EpochMs | null;
  createdAt: EpochMs;
  updatedAt: EpochMs;
}

export interface MemoryCandidate {
  id: Id;
  content: string;
  memoryType: MemoryType;
  normalizedKey: string;
  slotKey: string | null;
  suggestedImportance: number;
  /** 0–1 */
  confidence: number;
  ruleCode: string;
  status: CandidateStatus;
  conflictMemoryId: Id | null;
  resolvedMemoryId: Id | null;
  sourceConversationId: Id | null;
  sourceMessageId: Id | null;
  createdAt: EpochMs;
  resolvedAt: EpochMs | null;
}

/** 规则提取器的输出，尚未入库。 */
export interface ExtractedCandidate {
  content: string;
  memoryType: MemoryType;
  slotKey: string | null;
  suggestedImportance: number;
  confidence: number;
  ruleCode: string;
}

export interface RetrievedMemory {
  memory: MemoryItem;
  score: number;
  reason: 'pinned' | 'query' | 'recent';
}

// ---------------------------------------------------------------------------
// 备份
// ---------------------------------------------------------------------------

export interface BackupManifest {
  format: 'jarvisai-backup';
  formatVersion: 1;
  /** 对应 PRAGMA user_version */
  schemaVersion: number;
  appVersion: string;
  createdAt: EpochMs;
  encrypted: boolean;
  /** 每张表导出的行数 */
  counts: Readonly<Record<string, number>>;
  /** 对 tables 节点做规范化 JSON 后的 SHA-256（十六进制） */
  sha256: string;
}

export interface BackupPayload {
  manifest: BackupManifest;
  /** 键为表名，值为行数组。不包含 budget_reservations、memories_fts、API Key。 */
  tables: Readonly<Record<string, ReadonlyArray<Readonly<Record<string, unknown>>>>>;
}
