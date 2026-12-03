/**
 * JME（Jarvis Memory Engine）接入配置与传输模型（JME-6）。
 *
 * JME 是独立的本机 FastAPI 服务；本应用只通过 HTTP + API Token 访问它。
 * Token 不进入本文件定义的任何持久化结构（只存 SecureStore）。
 */

export type JmeExtractionMode = 'local' | 'llm' | 'auto';

export interface JmeSettings {
  /** 总开关：关闭后聊天完全不访问 JME。 */
  enabled: boolean;
  /** 聊天前检索开关。 */
  memorySearchEnabled: boolean;
  /**
   * JME-MEMORY-CONTEXT-01：在助手回复下方显示“使用了 X 条记忆”
   * 与原始记忆片段。关闭后记忆仍然注入，只是不展示来源。
   */
  showMemorySources: boolean;
  /** 聊天后自动提取开关。 */
  autoExtractionEnabled: boolean;
  /**
   * JME 服务地址。必须是可配置项：iPhone 的 localhost 不等于
   * Windows 主机，真机通常使用局域网 IP（例如 http://192.168.x.x:8777）。
   */
  baseUrl: string;
  /** 单次请求超时（毫秒）。 */
  timeoutMs: number;
  /** 检索返回的最大记忆条数。 */
  maxResults: number;
  /** 注入上下文的总字符预算。 */
  maxContextChars: number;
  /** 提取模式；默认 local，避免未经授权产生外部模型费用。 */
  extractionMode: JmeExtractionMode;
  /** 低于该长度的用户消息不触发提取，避免短消息产生无意义候选。 */
  minExtractLength: number;
  /**
   * JME-MEMORY-OVERVIEW-01：用 App 本地配置的模型整理记忆汇总。
   * 关闭时只显示服务端的确定性摘要，不产生任何模型调用。
   */
  overviewAiEnabled: boolean;
  /**
   * 本地整理的自动周期（小时）。0 表示只在手动点击时整理。
   * 到期后进入记忆页会静默整理一次，不阻塞界面。
   */
  overviewAiIntervalHours: number;
}

export const DEFAULT_JME_SETTINGS: JmeSettings = {
  enabled: false,
  memorySearchEnabled: true,
  showMemorySources: true,
  autoExtractionEnabled: false,
  baseUrl: 'http://127.0.0.1:8777',
  timeoutMs: 8000,
  maxResults: 6,
  maxContextChars: 2400,
  extractionMode: 'local',
  minExtractLength: 20,
  overviewAiEnabled: false,
  overviewAiIntervalHours: 24,
};

/** 与 JME 服务端 MemoryType 对齐。 */
export type JmeMemoryType =
  | 'PROFILE'
  | 'SEMANTIC'
  | 'EPISODIC'
  | 'PROJECT'
  | 'WORKING'
  | 'REFLECTION';

export interface JmeMemoryItem {
  memory_id: string;
  content: string;
  summary: string | null;
  memory_type: JmeMemoryType;
  importance: number;
  confidence: number;
  created_at: string;
  score: number;
  sources: readonly string[];
}

export interface JmeSearchResponse {
  data: readonly JmeMemoryItem[];
  total: number;
  degraded_to_fts: boolean;
  embedding_model: string;
}

/**
 * JME-MEMORY-CONTEXT-01：聊天前上下文检索的返回项。
 * 字段与 `/api/v1/memories/context` 一致；`relevance_score` 只表达相关性，
 * 不含时间衰减。
 */
export interface JmeMemoryContextItem {
  memory_id: string;
  content: string;
  summary: string | null;
  memory_type: JmeMemoryType;
  importance: number;
  relevance_score: number;
  updated_at: string;
  source: string;
  truncated: boolean;
}

export interface JmeMemoryContextResponse {
  items: readonly JmeMemoryContextItem[];
  total: number;
  retrieval_version: string;
  degraded_to_fts: boolean;
  excluded: {
    expired: number;
    sensitive: number;
    irrelevant: number;
    duplicate: number;
    filtered: number;
  };
}

/**
 * MCE-01A：只读项目上下文重建（`/api/v1/mce/resolve`）。
 *
 * 字段与后端 `MceResolveResponse` 保持 snake_case 一致；客户端只映射一次。
 * `rendered_context` 已包含服务端安全外壳，为空表示没有可注入上下文。
 */
export type JmeMceContextKind =
  | 'STAGE'
  | 'COMPLETED'
  | 'DECISION'
  | 'TENTATIVE'
  | 'RISK'
  | 'NEXT_STEP'
  | 'NOTE';

export type JmeMceDecisionStatus =
  | 'CONFIRMED'
  | 'TENTATIVE'
  | 'SUPERSEDED'
  | 'DEPRECATED'
  | 'UNKNOWN';

export interface JmeMceContextItem {
  readonly memory_id: string;
  readonly kind: JmeMceContextKind;
  readonly content: string;
  readonly summary: string | null;
  readonly importance: number;
  readonly confidence: number;
  readonly created_at: string;
  readonly updated_at: string;
  readonly relevance: number;
  readonly decision_key: string | null;
  readonly decision_status: JmeMceDecisionStatus | null;
  readonly superseded_by: string | null;
  readonly decision_reasons: readonly string[];
  readonly injected: boolean;
  readonly truncated: boolean;
}

export interface JmeMceKnowledgeItem {
  readonly node_id: string;
  readonly entity_type: string;
  readonly name: string;
  readonly predicate: string;
  readonly direction: string;
  readonly neighbor_id: string;
  readonly neighbor_name: string;
  readonly neighbor_entity_type: string;
  readonly confidence: number;
  readonly valid_source_count: number;
  readonly source_memory_ids: readonly string[];
}

export interface JmeMceSourceItem {
  readonly memory_id: string;
  readonly kind: JmeMceContextKind;
  readonly updated_at: string;
  readonly injected: boolean;
}

export interface JmeMceExcludedCounts {
  readonly scanned: number;
  readonly other_project: number;
  readonly no_project: number;
  readonly expired: number;
  readonly sensitive: number;
  readonly filtered: number;
  readonly irrelevant: number;
  readonly duplicate: number;
  readonly superseded: number;
  readonly budget_dropped: number;
  readonly cap_dropped: number;
  readonly jkg_nodes_scanned: number;
  readonly jkg_edges_rejected: number;
}

export interface JmeMceProjectContext {
  readonly project_id: string | null;
  readonly project_name: string | null;
  readonly project_status: string | null;
  readonly stage: JmeMceContextItem | null;
  readonly completed_items: readonly JmeMceContextItem[];
  readonly confirmed_decisions: readonly JmeMceContextItem[];
  readonly tentative_items: readonly JmeMceContextItem[];
  readonly superseded_decisions: readonly JmeMceContextItem[];
  readonly open_risks: readonly JmeMceContextItem[];
  readonly next_steps: readonly JmeMceContextItem[];
  readonly background_items: readonly JmeMceContextItem[];
  readonly related_knowledge: readonly JmeMceKnowledgeItem[];
  readonly sources: readonly JmeMceSourceItem[];
  readonly excluded: JmeMceExcludedCounts;
  readonly jkg_state: string;
  readonly jkg_enriched: boolean;
  readonly jkg_reason: string;
  readonly generated_at: string;
  readonly truncated: boolean;
  readonly scan_truncated: boolean;
}

/**
 * MCE-01B：项目目录项（GET /api/v1/mce/projects）。
 *
 * `display_name` 由服务端回退到可用值，前端直接展示，不再二次推断；
 * `last_active_at` 为 null 表示该项目尚无活动时间。
 */
export interface JmeProjectSummary {
  readonly project_id: string;
  readonly display_name: string;
  readonly memory_count: number;
  readonly last_active_at: string | null;
}

export interface JmeMceResolveResponse {
  readonly project_context: JmeMceProjectContext;
  readonly rendered_context: string;
  readonly resolution_version: string;
  readonly token_estimate: number;
  readonly budget_max_tokens: number;
  readonly shell_tokens: number;
  readonly dropped_by_budget: number;
  readonly truncated: boolean;
  readonly empty_reason: string | null;
  readonly read_only: boolean;
}

export interface JmeMceStatusResponse {
  readonly enabled: boolean;
  readonly state: string;
  readonly resolution_version: string;
  readonly read_only: boolean;
  readonly database_writes: boolean;
  readonly schema_changes: boolean;
  readonly projection_module: string;
  readonly config: Readonly<Record<string, unknown>>;
  readonly jkg: Readonly<Record<string, unknown>>;
}

export type JmeCandidateStatus =
  | 'PENDING'
  | 'PENDING_AUTHORIZATION'
  | 'APPROVED'
  | 'REJECTED';

export type JmeAutoRememberStatus =
  | 'SAVED'
  | 'UPDATED'
  | 'MERGED'
  | 'PROTECTED'
  | 'DUPLICATE'
  | 'CONFLICT'
  | 'DENIED'
  | 'NO_INTENT'
  | 'NO_MEMORY'
  | 'FAILED'
  /**
   * MCE-01B：带 project_id 的 capture 不直写权威记忆，只创建一条待审候选。
   * 语义 = 「已捕获待审」，绝不是「已保存」。
   */
  | 'PENDING_REVIEW';

export interface JmeAutoRememberReceipt {
  status: JmeAutoRememberStatus;
  code: string;
  message: string;
  candidate_id: string | null;
  memory_id: string | null;
  content: string | null;
  memory_type: JmeMemoryType | null;
  sensitive_categories: readonly string[];
  merged_ids: readonly string[];
  error_type: string | null;
}

export interface JmeGovernanceSummary {
  active: number;
  archived: number;
  merged: number;
  deleted: number;
  auto_written: number;
  pending_sensitive: number;
  pending_conflicts: number;
  expiring: number;
  expired_pending: number;
  recent_events: readonly {
    memory_id: string;
    action: string;
    created_at: string;
    engine: string;
  }[];
}

export interface JmeGovernanceRunReport {
  status: string;
  clusters?: number;
  candidates?: number;
  archived?: number;
  merged?: readonly Record<string, unknown>[];
  skipped?: readonly Record<string, unknown>[];
  items?: readonly Record<string, unknown>[];
}

export interface JmeModificationRequest {
  id: string;
  memory_id: string;
  request_kind: string;
  status: string;
  proposed_changes: Record<string, unknown>;
}

export interface JmeCandidate {
  id: string;
  conversation_id: string | null;
  memory_type: JmeMemoryType;
  content: string;
  summary: string | null;
  importance: number;
  confidence: number;
  status: JmeCandidateStatus;
  duplicate_of: string | null;
  conflicts_with: string | null;
  extraction_engine: string;
  reject_reason: string | null;
}

export interface JmeExtractCounts {
  PENDING: number;
  APPROVED: number;
  REJECTED: number;
}

export interface JmeExtractResponse {
  conversation_id: string;
  engine: string;
  candidates: readonly JmeCandidate[];
  counts: JmeExtractCounts;
}

export interface JmeHealthStatus {
  status: string;
  version: string;
  database_connected: boolean;
  schema_version: number;
}
