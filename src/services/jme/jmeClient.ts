import { redact } from '@/utils/redact';
import type {
  JmeAutoRememberReceipt,
  JmeAutoRememberStatus,
  JmeCandidate,
  JmeCandidateStatus,
  JmeExtractResponse,
  JmeGovernanceRunReport,
  JmeGovernanceSummary,
  JmeHealthStatus,
  JmeMceContextItem,
  JmeMceContextKind,
  JmeMceDecisionStatus,
  JmeMceExcludedCounts,
  JmeMceKnowledgeItem,
  JmeMceProjectContext,
  JmeMceResolveResponse,
  JmeMceSourceItem,
  JmeMceStatusResponse,
  JmeMemoryContextItem,
  JmeProjectSummary,
  JmeMemoryContextResponse,
  JmeMemoryItem,
  JmeMemoryType,
  JmeModificationRequest,
  JmeSearchResponse,
} from '@/types/jme';
import type { JmeOverview } from '@/types/jmeOverview';

/**
 * JME HTTP 客户端（JME-6）。
 *
 * 边界：
 * - Base URL / 超时 / 请求实现集中在本类；
 * - API Token 只作为请求头在发送瞬间拼装，不保存在实例字段、日志或错误信息中；
 * - 401/403/404/422/5xx/超时/网络异常统一映射为 JmeClientError；
 * - 错误消息经 redact 脱敏，绝不包含 Token、Authorization 头或完整记忆库。
 */

export type JmeClientErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'invalid'
  | 'server'
  | 'timeout'
  | 'network'
  | 'missing_token'
  | 'invalid_url'
  /**
   * MCE-01B：MCE 未开启（GET /api/v1/mce/projects 返回 503 +
   * code=mce_disabled）。调用方据此降级为「仅手动输入 / 解绑」。
   */
  | 'mce_disabled';

export class JmeClientError extends Error {
  constructor(
    message: string,
    readonly code: JmeClientErrorCode,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = 'JmeClientError';
  }
}

export interface JmeClientConfig {
  baseUrl: string;
  timeoutMs: number;
  /** 测试注入；默认全局 fetch。 */
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
}

export interface JmeSearchOptions {
  limit?: number;
  memoryType?: JmeMemoryType | null;
  status?: 'ACTIVE' | 'ARCHIVED' | 'DELETED' | 'MERGED';
  /** 单次调用超时覆盖；用于聊天前检索的短超时。 */
  timeoutMs?: number;
}

export interface JmeMemoryCreate {
  memory_type: JmeMemoryType;
  content: string;
  summary?: string | null;
  importance?: number;
  confidence?: number;
  status?: 'ACTIVE' | 'ARCHIVED';
  source_id?: string | null;
  expires_at?: string | null;
}

export interface JmeListOptions {
  page?: number;
  pageSize?: number;
  memoryType?: JmeMemoryType | null;
  status?: 'ACTIVE' | 'ARCHIVED' | 'DELETED' | 'MERGED';
}

export interface JmeCandidateListOptions {
  status?: JmeCandidateStatus;
  memoryType?: JmeMemoryType | null;
  page?: number;
  pageSize?: number;
}

/** MCE-01B：项目目录分页参数。 */
export interface JmeProjectListOptions {
  page?: number;
  pageSize?: number;
}

/** MCE-01B：项目目录分页结果。 */
export interface JmeProjectsResult {
  readonly data: readonly JmeProjectSummary[];
  readonly total: number;
}

export interface JmeExtractInput {
  conversation: string;
  conversationId: string;
  mode: 'local' | 'llm' | 'auto';
  sourceId?: string | null;
}

/** JW-01 遗忘申请状态。PENDING 只代表待用户确认，不代表已删除。 */
export type JmeForgetRequestStatus =
  | 'PENDING'
  | 'APPROVED'
  | 'EXECUTED'
  | 'REJECTED'
  | 'FAILED';

export interface JmeForgetRequest {
  id: string;
  memory_id: string;
  status: JmeForgetRequestStatus;
  request_source: string;
  requester_label: string;
  reason: string | null;
  authentication_level: string;
  authorization_verification_result: string;
  requested_at: string;
  confirmation_expires_at: string | null;
  decided_at: string | null;
  decided_by: string | null;
  decision_source: string | null;
  executed_at: string | null;
  execution_result: string | null;
  failure_reason: string | null;
  updated_at: string;
  /** 仅 PENDING 为 true：仍等待用户决定。 */
  awaiting_user_decision: boolean;
  /** 仅真正执行完成才为 true。前端不得凭申请成功推断此值。 */
  memory_forgotten: boolean;
}

export interface JmeForgetRequestCreated extends JmeForgetRequest {
  /** 一次性确认令牌，只在创建响应里返回一次。 */
  confirmation_token: string;
  reused_existing: boolean;
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.length === 0) {
    throw new JmeClientError('JME 服务地址未配置。', 'invalid_url');
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new JmeClientError('JME 服务地址必须是 http(s) URL。', 'invalid_url');
  }
  return trimmed;
}

function requireToken(token: string | null): string {
  if (token === null || token.trim().length === 0) {
    throw new JmeClientError('未配置 JME API Token。', 'missing_token');
  }
  return token.trim();
}

function buildUrl(baseUrl: string, path: string, params?: Record<string, string>): string {
  const url = `${normalizeBaseUrl(baseUrl)}${path}`;
  if (params === undefined) {
    return url;
  }
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.set(key, value);
    }
  }
  const query = search.toString();
  return query.length === 0 ? url : `${url}?${query}`;
}

function toClientError(error: unknown, timeoutMs: number): JmeClientError {
  if (error instanceof JmeClientError) {
    return error;
  }
  if (error instanceof Error && error.name === 'TimeoutError') {
    return new JmeClientError(`JME 请求超时（${timeoutMs}ms）。`, 'timeout');
  }
  if (error instanceof Error && error.name === 'AbortError') {
    return new JmeClientError('JME 请求已取消。', 'network');
  }
  const message = error instanceof Error ? error.message : '网络请求失败。';
  return new JmeClientError(redact(message).slice(0, 300), 'network');
}

function statusToError(status: number, bodyText: string): JmeClientError {
  let message = `HTTP ${status}`;
  // MCE-01B：信封里的业务 code 需要透出（如 mce_disabled），
  // 否则前端只能看到笼统的 HTTP 状态，无法给出准确的降级文案。
  let envelopeCode: string | null = null;
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>;
    const detail = parsed.error;
    if (typeof detail === 'string' && detail.length > 0) {
      message = detail;
    } else if (typeof detail === 'object' && detail !== null) {
      const record = detail as Record<string, unknown>;
      const inner = record.message;
      if (typeof inner === 'string' && inner.length > 0) {
        message = inner;
      }
      if (typeof record.code === 'string' && record.code.length > 0) {
        envelopeCode = record.code;
      }
    }
  } catch {
    // 非 JSON 错误体：保留 HTTP 状态描述。
  }
  const safeMessage = redact(message).slice(0, 300);
  if (status === 401) {
    return new JmeClientError('JME 鉴权失败，请检查 API Token。', 'unauthorized', status);
  }
  if (status === 403) {
    return new JmeClientError('JME 拒绝访问。', 'forbidden', status);
  }
  if (status === 404) {
    return new JmeClientError('JME 资源不存在。', 'not_found', status);
  }
  if (status === 422) {
    return new JmeClientError(safeMessage, 'invalid', status);
  }
  // 仅在服务端明确给出 mce_disabled 时透出，避免把普通 5xx 误报成 MCE 关闭。
  if (status === 503 && envelopeCode === 'mce_disabled') {
    return new JmeClientError(safeMessage, 'mce_disabled', status);
  }
  return new JmeClientError(safeMessage, 'server', status);
}

export class JmeClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;

  constructor(config: JmeClientConfig) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl);
    this.timeoutMs = Math.max(500, config.timeoutMs);
    this.fetchImpl =
      config.fetchImpl ?? ((url, init) => globalThis.fetch(url, init));
  }

  /** 健康检查。 */
  async health(token: string): Promise<JmeHealthStatus> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/health'),
      { method: 'GET' },
    );
    return (await response.json()) as JmeHealthStatus;
  }

  /** 混合检索（FTS5 + 向量 RRF）。 */
  async searchMemories(
    token: string,
    query: string,
    options: JmeSearchOptions = {},
  ): Promise<JmeSearchResponse> {
    const trimmed = query.trim();
    if (trimmed.length === 0) {
      throw new JmeClientError('检索关键词不能为空。', 'invalid');
    }
    const limit = Math.max(1, options.limit ?? 10);
    const params: Record<string, string> = {
      q: trimmed,
      page_size: String(limit),
      page: '1',
    };
    if (options.memoryType !== undefined && options.memoryType !== null) {
      params.memory_type = options.memoryType;
    }
    if (options.status !== undefined) {
      params.status = options.status;
    }
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/memories/hybrid-search', params),
      { method: 'GET' },
      options.timeoutMs,
    );
    const payload = (await response.json()) as {
      data?: readonly Record<string, unknown>[];
      meta?: { total?: number };
      degraded_to_fts?: boolean;
      embedding_model?: string;
    };
    const items = (payload.data ?? []).map(mapJmeMemoryItem);
    return {
      data: items.filter((item) => item.memory_id.length > 0),
      total: Number(payload.meta?.total ?? items.length),
      degraded_to_fts: payload.degraded_to_fts === true,
      embedding_model: payload.embedding_model ?? '',
    };
  }

  /**
   * JME-MEMORY-CONTEXT-01：聊天前检索。只读；服务端负责状态、过期、
   * 敏感与相关性过滤。客户端仍然不信任返回值（见 memoryContextPolicy）。
   */
  async retrieveMemoryContext(
    token: string,
    input: {
      query: string;
      conversationId?: string | null;
      limit?: number;
      includeCategories?: readonly JmeMemoryType[];
      excludeCategories?: readonly JmeMemoryType[];
      maxContentChars?: number;
      timeoutMs?: number;
    },
  ): Promise<JmeMemoryContextResponse> {
    const trimmed = input.query.trim();
    if (trimmed.length === 0) {
      throw new JmeClientError('检索关键词不能为空。', 'invalid');
    }
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/memories/context'),
      {
        method: 'POST',
        body: JSON.stringify({
          query: trimmed,
          conversation_id: input.conversationId ?? null,
          limit: Math.max(1, Math.min(20, input.limit ?? 8)),
          include_categories: input.includeCategories ?? [],
          exclude_categories: input.excludeCategories ?? [],
          max_content_chars: Math.max(80, Math.min(2000, input.maxContentChars ?? 600)),
        }),
      },
      input.timeoutMs,
    );
    const payload = (await response.json()) as {
      items?: readonly Record<string, unknown>[];
      total?: number;
      retrieval_version?: string;
      degraded_to_fts?: boolean;
      excluded?: Record<string, unknown>;
    };
    const excluded = payload.excluded ?? {};
    const count = (value: unknown): number => {
      const parsed = Number(value);
      return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
    };
    return {
      items: (payload.items ?? []).map(mapMemoryContextItem),
      total: Number(payload.total ?? 0),
      retrieval_version: String(payload.retrieval_version ?? ''),
      degraded_to_fts: payload.degraded_to_fts === true,
      excluded: {
        expired: count(excluded.expired),
        sensitive: count(excluded.sensitive),
        irrelevant: count(excluded.irrelevant),
        duplicate: count(excluded.duplicate),
        filtered: count(excluded.filtered),
      },
    };
  }

  /**
   * MCE-01A：只读项目上下文重建。
   *
   * 与 `/memories/context` 并存：旧服务端没有该端点时返回 404。通用路径（无项目）
   * 调用方可静默回退；项目作用域下绝不回退，不能把“端点不存在”当成“没有记忆”，
   * 也不能回退到无项目过滤的路径（B-1）。
   */
  async resolveProjectContext(
    token: string,
    input: {
      query: string;
      projectId: string | null;
      conversationId?: string | null;
      limit?: number;
      maxTokens?: number;
      includeJkg?: boolean;
      includeSuperseded?: boolean;
      timeoutMs?: number;
    },
  ): Promise<JmeMceResolveResponse> {
    const projectId = input.projectId?.trim() ?? '';
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/mce/resolve'),
      {
        method: 'POST',
        body: JSON.stringify({
          query: input.query.trim(),
          project_id: projectId.length > 0 ? projectId : null,
          conversation_id: input.conversationId ?? null,
          limit: Math.max(1, Math.min(50, input.limit ?? 20)),
          max_tokens: Math.max(128, Math.min(8000, input.maxTokens ?? 1200)),
          include_jkg: input.includeJkg ?? true,
          include_superseded: input.includeSuperseded ?? false,
        }),
      },
      input.timeoutMs,
    );
    const payload = (await response.json()) as Record<string, unknown>;
    return mapMceResolveResponse(payload);
  }

  /** MCE-01A：只读诊断状态；只 GET，不触发重建。 */
  async getMceStatus(
    token: string,
    timeoutMs?: number,
  ): Promise<JmeMceStatusResponse> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/mce/status'),
      { method: 'GET' },
      timeoutMs,
    );
    const payload = (await response.json()) as Record<string, unknown>;
    return {
      enabled: payload.enabled === true,
      state: String(payload.state ?? ''),
      resolution_version: String(payload.resolution_version ?? ''),
      read_only: payload.read_only === true,
      database_writes: payload.database_writes === true,
      schema_changes: payload.schema_changes === true,
      projection_module: String(payload.projection_module ?? ''),
      config: asPlainRecord(payload.config),
      jkg: asPlainRecord(payload.jkg),
    };
  }

  /**
   * MCE-01B：只读项目目录（GET /api/v1/mce/projects）。
   *
   * 分页返回；`display_name` 由服务端回退到可用值，客户端直接展示。
   */
  async listProjects(
    token: string,
    options: JmeProjectListOptions = {},
    timeoutMs?: number,
  ): Promise<JmeProjectsResult> {
    const page = Math.max(1, Math.floor(options.page ?? 1));
    const pageSize = Math.max(1, Math.min(100, Math.floor(options.pageSize ?? 20)));
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/mce/projects', {
        page: String(page),
        page_size: String(pageSize),
      }),
      { method: 'GET' },
      timeoutMs,
    );
    const payload = (await response.json()) as {
      data?: readonly Record<string, unknown>[];
      meta?: { total?: number };
    };
    const items = (payload.data ?? []).map(mapJmeProjectSummary);
    return {
      data: items.filter((item) => item.project_id.length > 0),
      total: Number(payload.meta?.total ?? items.length),
    };
  }

  /** JEA-01/JME-AUTO-GOVERNANCE-01: one governed memory decision. */
  async autoRemember(
    token: string,
    input: {
      text: string;
      conversationId: string;
      messageId?: string | null;
      turnId?: string | null;
      sourceId?: string | null;
      /**
       * MCE-01B：可选项目绑定。null/空字符串 = 通用模式（行为不变）。
       * 非空时后端只创建待审候选，绝不直写权威记忆。
       */
      projectId?: string | null;
    },
  ): Promise<JmeAutoRememberReceipt> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/memories/auto-remember'),
      {
        method: 'POST',
        body: JSON.stringify({
          text: input.text,
          conversation_id: input.conversationId,
          message_id: input.messageId ?? null,
          turn_id: input.turnId ?? null,
          source_id: input.sourceId ?? null,
          project_id:
            input.projectId === null || input.projectId === undefined
              ? null
              : input.projectId.trim().length > 0
                ? input.projectId.trim()
                : null,
        }),
      },
    );
    const payload = (await response.json()) as {
      data?: Record<string, unknown>;
    };
    const row = payload.data ?? {};
    const status = String(row.status ?? 'FAILED') as JmeAutoRememberStatus;
    return {
      status,
      code: String(row.code ?? ''),
      message: String(row.message ?? ''),
      candidate_id: row.candidate_id ? String(row.candidate_id) : null,
      memory_id: row.memory_id ? String(row.memory_id) : null,
      content: row.content == null ? null : String(row.content),
      memory_type: (row.memory_type ?? null) as JmeMemoryType | null,
      sensitive_categories: Array.isArray(row.sensitive_categories)
        ? (row.sensitive_categories as readonly unknown[]).map(String)
        : [],
      merged_ids: Array.isArray(row.merged_ids)
        ? (row.merged_ids as readonly unknown[]).map(String)
        : [],
      error_type: row.error_type ? String(row.error_type) : null,
    };
  }

  /** JME-AUTO-GOVERNANCE-01: read real governance counts for the memory page. */
  async getGovernanceSummary(token: string): Promise<JmeGovernanceSummary> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/memories/auto-govern/summary'),
      { method: 'GET' },
    );
    const payload = (await response.json()) as {
      data?: Record<string, unknown>;
    };
    const row = payload.data ?? {};
    const recent = Array.isArray(row.recent_events)
      ? (row.recent_events as readonly Record<string, unknown>[]).map((item) => ({
          memory_id: String(item.memory_id ?? ''),
          action: String(item.action ?? ''),
          created_at: String(item.created_at ?? ''),
          engine: String(item.engine ?? ''),
        }))
      : [];
    return {
      active: Number(row.active ?? 0),
      archived: Number(row.archived ?? 0),
      merged: Number(row.merged ?? 0),
      deleted: Number(row.deleted ?? 0),
      auto_written: Number(row.auto_written ?? 0),
      pending_sensitive: Number(row.pending_sensitive ?? 0),
      pending_conflicts: Number(row.pending_conflicts ?? 0),
      expiring: Number(row.expiring ?? 0),
      expired_pending: Number(row.expired_pending ?? 0),
      recent_events: recent,
    };
  }

  /**
   * JME-AUTO-GOVERNANCE-01: consolidate verified-equivalent memories or archive
   * explicit expiries. `dryRun` is the default so a mistaken call changes nothing.
   */
  async runGovernance(
    token: string,
    kind: 'merge' | 'expire',
    options: { dryRun?: boolean } = {},
  ): Promise<JmeGovernanceRunReport> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, `/api/v1/memories/auto-govern/${kind}`, {
        dry_run: options.dryRun === false ? 'false' : 'true',
      }),
      { method: 'POST' },
    );
    const payload = (await response.json()) as {
      data?: Record<string, unknown>;
    };
    const row = payload.data ?? {};
    return {
      status: String(row.status ?? 'UNKNOWN'),
      clusters: typeof row.clusters === 'number' ? row.clusters : undefined,
      candidates:
        typeof row.candidates === 'number' ? row.candidates : undefined,
      archived: typeof row.archived === 'number' ? row.archived : undefined,
      merged: Array.isArray(row.merged)
        ? (row.merged as readonly Record<string, unknown>[])
        : [],
      skipped: Array.isArray(row.skipped)
        ? (row.skipped as readonly Record<string, unknown>[])
        : [],
      items: Array.isArray(row.items)
        ? (row.items as readonly Record<string, unknown>[])
        : [],
    };
  }

  /** Create a JW-03 modification request. The memory is not changed by this call. */
  async createModificationRequest(
    token: string,
    memoryId: string,
    input: {
      changes: Record<string, unknown>;
      requestKind?: 'UPDATE' | 'ARCHIVE' | 'RESTORE' | 'EXTEND';
      reason?: string | null;
    },
  ): Promise<{ request: JmeModificationRequest; confirmation_token: string }> {
    const response = await this.requestRaw(
      token,
      buildUrl(
        this.baseUrl,
        `/api/v1/memories/${encodeURIComponent(memoryId)}/modification-requests`,
      ),
      {
        method: 'POST',
        body: JSON.stringify({
          proposed_changes: input.changes,
          request_kind: input.requestKind ?? 'UPDATE',
          reason: input.reason ?? null,
          requester_label: 'JarvisAI iOS',
        }),
      },
    );
    const payload = (await response.json()) as {
      data?: { request?: Record<string, unknown>; confirmation_token?: string };
    };
    const request = payload.data?.request ?? {};
    return {
      request: {
        id: String(request.id ?? ''),
        memory_id: String(request.memory_id ?? memoryId),
        request_kind: String(request.request_kind ?? 'UPDATE'),
        status: String(request.status ?? 'PENDING'),
        proposed_changes:
          (request.proposed_changes as Record<string, unknown>) ?? {},
      },
      confirmation_token: String(payload.data?.confirmation_token ?? ''),
    };
  }

  /** Approve and execute a JW-03 modification request. */
  async approveModificationRequest(
    token: string,
    requestId: string,
    confirmationToken: string,
  ): Promise<void> {
    await this.requestRaw(
      token,
      buildUrl(
        this.baseUrl,
        `/api/v1/modification-requests/${encodeURIComponent(requestId)}/approve`,
      ),
      {
        method: 'POST',
        body: JSON.stringify({
          confirmation_token: confirmationToken,
          actor_label: 'JarvisAI iOS',
        }),
      },
    );
  }

  /** 记忆提取：返回候选，不直接写入记忆。 */
  async extractMemories(
    token: string,
    input: JmeExtractInput,
  ): Promise<JmeExtractResponse> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/memories/extract'),
      {
        method: 'POST',
        body: JSON.stringify({
          conversation: input.conversation,
          conversation_id: input.conversationId,
          mode: input.mode,
          source_id: input.sourceId ?? null,
        }),
      },
    );
    const payload = (await response.json()) as Record<string, unknown>;
    return normalizeExtractResponse(payload);
  }

  /**
   * 记忆汇总（JME-MEMORY-OVERVIEW-01）。
   *
   * 只读接口。服务端返回抽取式摘要，每项都带 memory_id。
   * 仅 GET，没有任何写入路径。
   *
   * - 默认（不传参）：确定性摘要 + 复用有效缓存，**不调用模型、零费用**
   * - `enrich`：仅在缓存失效时调用模型
   * - `refresh`：强制重新生成（用户点「重新整理」）
   */
  async getMemoryOverview(
    token: string,
    options: { enrich?: boolean; refresh?: boolean } = {},
  ): Promise<JmeOverview> {
    const params: Record<string, string> = {};
    if (options.refresh === true) {
      params.refresh = 'true';
    } else if (options.enrich === true) {
      params.enrich = 'true';
    }
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/memories/overview', params),
      { method: 'GET' },
    );
    const payload = (await response.json()) as Record<string, unknown>;
    return mapJmeOverview(payload);
  }

  async listCandidates(
    token: string,
    options: JmeCandidateListOptions = {},
  ): Promise<{ data: readonly JmeCandidate[]; total: number }> {
    const params: Record<string, string> = {
      page: String(Math.max(1, options.page ?? 1)),
      page_size: String(Math.max(1, Math.min(100, options.pageSize ?? 20))),
    };
    if (options.status !== undefined) {
      params.status = options.status;
    }
    if (options.memoryType !== undefined && options.memoryType !== null) {
      params.memory_type = options.memoryType;
    }
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/memories/candidates', params),
      { method: 'GET' },
    );
    const payload = (await response.json()) as {
      data?: readonly Record<string, unknown>[];
      meta?: { total?: number };
    };
    return {
      data: (payload.data ?? []).map(mapJmeCandidate),
      total: Number(payload.meta?.total ?? 0),
    };
  }

  async reviewCandidate(
    token: string,
    candidateId: string,
    decision: 'approve' | 'reject',
    reason?: string,
  ): Promise<JmeCandidate> {
    const response = await this.requestRaw(
      token,
      buildUrl(
        this.baseUrl,
        `/api/v1/memories/candidates/${encodeURIComponent(candidateId)}/${decision}`,
      ),
      {
        method: 'POST',
        body: JSON.stringify({ reason: reason ?? null }),
      },
    );
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    return mapJmeCandidate(payload.data ?? {});
  }

  // ------------------------------------------------------- JMR 自动执行（R3）
  async getJmrAutoExecute(token: string): Promise<Record<string, unknown>> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/jmr/auto-execute'),
      { method: 'GET' },
    );
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    return payload.data ?? {};
  }

  async setJmrAutoExecute(
    token: string,
    input: { rules: readonly string[]; acknowledgeRisk: boolean },
  ): Promise<Record<string, unknown>> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/jmr/auto-execute/enable'),
      {
        method: 'POST',
        body: JSON.stringify({
          rules: input.rules,
          acknowledge_risk: input.acknowledgeRisk,
        }),
      },
    );
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    return payload.data ?? {};
  }

  async disableJmrAutoExecute(token: string): Promise<Record<string, unknown>> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/jmr/auto-execute/disable'),
      { method: 'POST', body: JSON.stringify({}) },
    );
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    return payload.data ?? {};
  }

  async runJmrAutoExecute(token: string): Promise<Record<string, unknown>> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/jmr/auto-execute/run'),
      { method: 'POST', body: JSON.stringify({}) },
    );
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    return payload.data ?? {};
  }

  /** 手动新增一条记忆（JME 会同步 FTS 与向量索引）。 */
  async createMemory(
    token: string,
    input: JmeMemoryCreate,
  ): Promise<{
    id: string;
    memory_type: JmeMemoryType;
    content: string;
    status: string;
    importance: number;
    confidence: number;
    created_at: string;
  }> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/memories'),
      {
        method: 'POST',
        body: JSON.stringify({
          memory_type: input.memory_type,
          content: input.content,
          summary: input.summary ?? null,
          importance: input.importance ?? 5.0,
          confidence: input.confidence ?? 0.5,
          status: input.status ?? 'ACTIVE',
          source_id: input.source_id ?? null,
          expires_at: input.expires_at ?? null,
        }),
      },
    );
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    const row = payload.data ?? {};
    return {
      id: String(row.id ?? ''),
      memory_type: (row.memory_type ?? 'SEMANTIC') as JmeMemoryType,
      content: String(row.content ?? ''),
      status: String(row.status ?? 'ACTIVE'),
      importance: Number(row.importance ?? 0),
      confidence: Number(row.confidence ?? 0),
      created_at: String(row.created_at ?? ''),
    };
  }

  async listMemories(
    token: string,
    options: JmeListOptions = {},
  ): Promise<{
    data: readonly {
      id: string;
      memory_type: JmeMemoryType;
      content: string;
      summary?: string | null;
      status: string;
      importance: number;
      confidence: number;
      created_at: string;
      updated_at?: string;
      metadata?: Record<string, unknown> | null;
    }[];
    total: number;
  }> {
    const params: Record<string, string> = {
      page: String(Math.max(1, options.page ?? 1)),
      page_size: String(Math.max(1, Math.min(100, options.pageSize ?? 20))),
    };
    if (options.memoryType !== undefined && options.memoryType !== null) {
      params.memory_type = options.memoryType;
    }
    if (options.status !== undefined) {
      params.status = options.status;
    }
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/memories', params),
      { method: 'GET' },
    );
    const payload = (await response.json()) as {
      data?: readonly Record<string, unknown>[];
      meta?: { total?: number };
    };
    return {
      data: (payload.data ?? []).map((row) => ({
        id: String(row.id ?? ''),
        memory_type: (row.memory_type ?? 'SEMANTIC') as JmeMemoryType,
        content: String(row.content ?? ''),
        summary: row.summary == null ? null : String(row.summary),
        status: String(row.status ?? 'ACTIVE'),
        importance: Number(row.importance ?? 0),
        confidence: Number(row.confidence ?? 0),
        created_at: String(row.created_at ?? ''),
        updated_at: String(row.updated_at ?? row.created_at ?? ''),
        metadata:
          row.metadata !== null && typeof row.metadata === 'object'
            ? (row.metadata as Record<string, unknown>)
            : null,
      })),
      total: Number(payload.meta?.total ?? 0),
    };
  }

  async archiveMemory(token: string, memoryId: string, reason?: string): Promise<boolean> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, `/api/v1/memories/${encodeURIComponent(memoryId)}/archive`),
      { method: 'POST', body: JSON.stringify({ reason: reason ?? null }) },
    );
    const payload = (await response.json()) as { data?: unknown };
    return payload.data === true;
  }

  async restoreMemory(token: string, memoryId: string): Promise<boolean> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, `/api/v1/memories/${encodeURIComponent(memoryId)}/restore`),
      { method: 'POST', body: JSON.stringify({}) },
    );
    const payload = (await response.json()) as { data?: unknown };
    return payload.data === true;
  }

  /**
   * JW-01：创建遗忘申请。**不会删除记忆**。
   *
   * 返回一次性确认令牌；第二步（approveForgetRequest）必须带它才能执行。
   * 请求成功只表示"申请已登记"，绝不等于"记忆已删除"。
   */
  async createForgetRequest(
    token: string,
    memoryId: string,
    options: { reason?: string | null; requesterLabel?: string | null } = {},
  ): Promise<JmeForgetRequestCreated> {
    const response = await this.requestRaw(
      token,
      buildUrl(
        this.baseUrl,
        `/api/v1/memories/${encodeURIComponent(memoryId)}/forget-requests`,
      ),
      {
        method: 'POST',
        body: JSON.stringify({
          reason: options.reason ?? null,
          requester_label: options.requesterLabel ?? null,
          request_source: 'USER_INTERFACE',
        }),
      },
    );
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    return mapForgetRequestCreated(payload.data ?? {});
  }

  /**
   * JW-01：用户批准并触发执行。
   *
   * 只有明确携带一次性令牌才会执行；返回结果的 memory_forgotten 才代表
   * 记忆真的被遗忘。失败会抛 JmeClientError，调用方不得显示"已遗忘"。
   */
  async approveForgetRequest(
    token: string,
    requestId: string,
    confirmationToken: string,
  ): Promise<JmeForgetRequest> {
    const response = await this.requestRaw(
      token,
      buildUrl(
        this.baseUrl,
        `/api/v1/forget-requests/${encodeURIComponent(requestId)}/approve`,
      ),
      {
        method: 'POST',
        body: JSON.stringify({ confirmation_token: confirmationToken }),
      },
    );
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    return mapForgetRequest(payload.data ?? {});
  }

  /** JW-01：用户拒绝遗忘申请，原记忆保持不变。 */
  async rejectForgetRequest(
    token: string,
    requestId: string,
    confirmationToken: string,
    reason?: string | null,
  ): Promise<JmeForgetRequest> {
    const response = await this.requestRaw(
      token,
      buildUrl(
        this.baseUrl,
        `/api/v1/forget-requests/${encodeURIComponent(requestId)}/reject`,
      ),
      {
        method: 'POST',
        body: JSON.stringify({
          confirmation_token: confirmationToken,
          reason: reason ?? null,
        }),
      },
    );
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    return mapForgetRequest(payload.data ?? {});
  }

  /** JW-01：查询单条遗忘申请的真实状态（网络中断后用它对账）。 */
  async getForgetRequest(token: string, requestId: string): Promise<JmeForgetRequest> {
    const response = await this.requestRaw(
      token,
      buildUrl(
        this.baseUrl,
        `/api/v1/forget-requests/${encodeURIComponent(requestId)}`,
      ),
      { method: 'GET' },
    );
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    return mapForgetRequest(payload.data ?? {});
  }

  /**
   * 旧接口：直接 DELETE 记忆。
   *
   * JW-01 起后端拒绝无审批凭据的调用（403 forget_approval_required）。
   * 保留本方法只为让旧调用点得到明确错误，不应再被 UI 使用。
   * @deprecated 改用 createForgetRequest + approveForgetRequest。
   */
  async deleteMemory(token: string, memoryId: string): Promise<void> {
    await this.requestRaw(
      token,
      buildUrl(this.baseUrl, `/api/v1/memories/${encodeURIComponent(memoryId)}`),
      { method: 'DELETE' },
    );
  }

  async exportMemories(token: string): Promise<Record<string, unknown>> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/memories/export'),
      { method: 'GET' },
    );
    return (await response.json()) as Record<string, unknown>;
  }

  async importMemories(
    token: string,
    document: Record<string, unknown>,
    skipDuplicates = true,
  ): Promise<Record<string, unknown>> {
    const response = await this.requestRaw(
      token,
      buildUrl(this.baseUrl, '/api/v1/memories/import'),
      {
        method: 'POST',
        body: JSON.stringify({ document, skip_duplicates: skipDuplicates }),
      },
    );
    const payload = (await response.json()) as { data?: Record<string, unknown> };
    return payload.data ?? {};
  }

  /**
   * 统一请求：Token 只在发送瞬间写入请求头，不进入实例状态。
   * 超时用 AbortController 实现，错误统一映射。
   */
  private async requestRaw(
    token: string,
    url: string,
    init: { method: string; body?: string },
    timeoutMsOverride?: number,
  ): Promise<Response> {
    const validToken = requireToken(token);
    const timeoutMs =
      timeoutMsOverride === undefined
        ? this.timeoutMs
        : Math.max(100, timeoutMsOverride);
    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(new DOMException('Timeout', 'TimeoutError')),
      timeoutMs,
    );
    try {
      const headers: Record<string, string> = {
        'Content-Type': 'application/json',
        Accept: 'application/json',
      };
      // Token 只在此处进入请求头；错误路径不引用 headers。
      Object.defineProperty(headers, 'X-API-Token', {
        value: validToken,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      const response = await this.fetchImpl(url, {
        method: init.method,
        headers,
        body: init.body,
        signal: controller.signal,
      });
      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        throw statusToError(response.status, bodyText);
      }
      return response;
    } catch (error) {
      throw toClientError(error, timeoutMs);
    } finally {
      clearTimeout(timer);
    }
  }
}

function mapJmeMemoryItem(row: Record<string, unknown>): JmeMemoryItem {
  return {
    memory_id: String(row.memory_id ?? ''),
    content: String(row.content ?? ''),
    summary: typeof row.summary === 'string' ? row.summary : null,
    memory_type: (row.memory_type ?? 'SEMANTIC') as JmeMemoryType,
    importance: Number(row.importance ?? 0),
    confidence: Number(row.confidence ?? 0),
    created_at: String(row.created_at ?? ''),
    score: Number(row.score ?? 0),
    sources: Array.isArray(row.sources)
      ? row.sources.filter((item): item is string => typeof item === 'string')
      : [],
  };
}

const MCE_CONTEXT_KINDS: readonly JmeMceContextKind[] = [
  'STAGE',
  'COMPLETED',
  'DECISION',
  'TENTATIVE',
  'RISK',
  'NEXT_STEP',
  'NOTE',
];

const MCE_DECISION_STATUSES: readonly JmeMceDecisionStatus[] = [
  'CONFIRMED',
  'TENTATIVE',
  'SUPERSEDED',
  'DEPRECATED',
  'UNKNOWN',
];

function asPlainRecord(value: unknown): Readonly<Record<string, unknown>> {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function asMceKind(value: unknown): JmeMceContextKind {
  return MCE_CONTEXT_KINDS.includes(value as JmeMceContextKind)
    ? (value as JmeMceContextKind)
    : 'NOTE';
}

function asMceDecisionStatus(
  value: unknown,
): JmeMceDecisionStatus | null {
  return MCE_DECISION_STATUSES.includes(value as JmeMceDecisionStatus)
    ? (value as JmeMceDecisionStatus)
    : null;
}

function asMceCount(value: unknown): number {
  const parsed = Number(value ?? 0);
  return Number.isFinite(parsed) && parsed > 0 ? Math.trunc(parsed) : 0;
}

function asNullableString(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

function mapMceContextItem(row: Record<string, unknown>): JmeMceContextItem {
  return {
    memory_id: String(row.memory_id ?? ''),
    kind: asMceKind(row.kind),
    content: String(row.content ?? ''),
    summary: asNullableString(row.summary),
    importance: Number(row.importance ?? 0),
    confidence: Number(row.confidence ?? 0),
    created_at: String(row.created_at ?? ''),
    updated_at: String(row.updated_at ?? ''),
    relevance: Number(row.relevance ?? 0),
    decision_key: asNullableString(row.decision_key),
    decision_status: asMceDecisionStatus(row.decision_status),
    superseded_by: asNullableString(row.superseded_by),
    decision_reasons: Array.isArray(row.decision_reasons)
      ? (row.decision_reasons as readonly unknown[]).map(String)
      : [],
    injected: row.injected === true,
    truncated: row.truncated === true,
  };
}

function mapMceKnowledgeItem(row: Record<string, unknown>): JmeMceKnowledgeItem {
  return {
    node_id: String(row.node_id ?? ''),
    entity_type: String(row.entity_type ?? ''),
    name: String(row.name ?? ''),
    predicate: String(row.predicate ?? ''),
    direction: String(row.direction ?? ''),
    neighbor_id: String(row.neighbor_id ?? ''),
    neighbor_name: String(row.neighbor_name ?? ''),
    neighbor_entity_type: String(row.neighbor_entity_type ?? ''),
    confidence: Number(row.confidence ?? 0),
    valid_source_count: Number(row.valid_source_count ?? 0),
    source_memory_ids: Array.isArray(row.source_memory_ids)
      ? (row.source_memory_ids as readonly unknown[]).map(String)
      : [],
  };
}

function mapMceSourceItem(row: Record<string, unknown>): JmeMceSourceItem {
  return {
    memory_id: String(row.memory_id ?? ''),
    kind: asMceKind(row.kind),
    updated_at: String(row.updated_at ?? ''),
    injected: row.injected === true,
  };
}

function mapMceExcludedCounts(
  row: Record<string, unknown>,
): JmeMceExcludedCounts {
  return {
    scanned: asMceCount(row.scanned),
    other_project: asMceCount(row.other_project),
    no_project: asMceCount(row.no_project),
    expired: asMceCount(row.expired),
    sensitive: asMceCount(row.sensitive),
    filtered: asMceCount(row.filtered),
    irrelevant: asMceCount(row.irrelevant),
    duplicate: asMceCount(row.duplicate),
    superseded: asMceCount(row.superseded),
    budget_dropped: asMceCount(row.budget_dropped),
    cap_dropped: asMceCount(row.cap_dropped),
    jkg_nodes_scanned: asMceCount(row.jkg_nodes_scanned),
    jkg_edges_rejected: asMceCount(row.jkg_edges_rejected),
  };
}

function mapMceContextItems(value: unknown): JmeMceContextItem[] {
  return Array.isArray(value)
    ? (value as readonly Record<string, unknown>[]).map(mapMceContextItem)
    : [];
}

function mapMceProjectContext(row: Record<string, unknown>): JmeMceProjectContext {
  return {
    project_id: asNullableString(row.project_id),
    project_name: asNullableString(row.project_name),
    project_status: asNullableString(row.project_status),
    stage:
      row.stage !== null && typeof row.stage === 'object'
        ? mapMceContextItem(row.stage as Record<string, unknown>)
        : null,
    completed_items: mapMceContextItems(row.completed_items),
    confirmed_decisions: mapMceContextItems(row.confirmed_decisions),
    tentative_items: mapMceContextItems(row.tentative_items),
    superseded_decisions: mapMceContextItems(row.superseded_decisions),
    open_risks: mapMceContextItems(row.open_risks),
    next_steps: mapMceContextItems(row.next_steps),
    background_items: mapMceContextItems(row.background_items),
    related_knowledge: Array.isArray(row.related_knowledge)
      ? (row.related_knowledge as readonly Record<string, unknown>[]).map(
          mapMceKnowledgeItem,
        )
      : [],
    sources: Array.isArray(row.sources)
      ? (row.sources as readonly Record<string, unknown>[]).map(mapMceSourceItem)
      : [],
    excluded: mapMceExcludedCounts(asPlainRecord(row.excluded)),
    jkg_state: String(row.jkg_state ?? ''),
    jkg_enriched: row.jkg_enriched === true,
    jkg_reason: String(row.jkg_reason ?? ''),
    generated_at: String(row.generated_at ?? ''),
    truncated: row.truncated === true,
    scan_truncated: row.scan_truncated === true,
  };
}

/**
 * MCE-01B：项目目录项。直接采用服务端回退后的 display_name，不做二次推断。
 */
function mapJmeProjectSummary(row: Record<string, unknown>): JmeProjectSummary {
  return {
    project_id: String(row.project_id ?? ''),
    display_name: String(row.display_name ?? ''),
    memory_count: Math.max(0, Math.floor(Number(row.memory_count ?? 0))),
    last_active_at:
      row.last_active_at === null || row.last_active_at === undefined
        ? null
        : String(row.last_active_at),
  };
}

function mapMceResolveResponse(
  payload: Record<string, unknown>,
): JmeMceResolveResponse {
  return {
    project_context: mapMceProjectContext(asPlainRecord(payload.project_context)),
    rendered_context: String(payload.rendered_context ?? ''),
    resolution_version: String(payload.resolution_version ?? ''),
    token_estimate: Number(payload.token_estimate ?? 0),
    budget_max_tokens: Number(payload.budget_max_tokens ?? 0),
    shell_tokens: Number(payload.shell_tokens ?? 0),
    dropped_by_budget: Number(payload.dropped_by_budget ?? 0),
    truncated: payload.truncated === true,
    empty_reason: asNullableString(payload.empty_reason),
    read_only: payload.read_only === true,
  };
}

function mapMemoryContextItem(row: Record<string, unknown>): JmeMemoryContextItem {
  const relevance = Number(row.relevance_score ?? 0);
  return {
    memory_id: String(row.memory_id ?? ''),
    content: String(row.content ?? ''),
    summary: typeof row.summary === 'string' ? row.summary : null,
    memory_type: (row.memory_type ?? 'SEMANTIC') as JmeMemoryType,
    importance: Number(row.importance ?? 0),
    relevance_score: Number.isFinite(relevance)
      ? Math.max(0, Math.min(1, relevance))
      : 0,
    updated_at: String(row.updated_at ?? ''),
    source: String(row.source ?? 'user_memory'),
    truncated: row.truncated === true,
  };
}

function mapForgetRequest(row: Record<string, unknown>): JmeForgetRequest {
  const status = String(row.status ?? 'PENDING') as JmeForgetRequestStatus;
  return {
    id: String(row.id ?? ''),
    memory_id: String(row.memory_id ?? ''),
    status,
    request_source: String(row.request_source ?? ''),
    requester_label: String(row.requester_label ?? ''),
    reason: typeof row.reason === 'string' ? row.reason : null,
    authentication_level: String(row.authentication_level ?? 'API_TOKEN_SHARED'),
    authorization_verification_result: String(
      row.authorization_verification_result ?? 'NOT_VERIFIED',
    ),
    requested_at: String(row.requested_at ?? ''),
    confirmation_expires_at:
      typeof row.confirmation_expires_at === 'string'
        ? row.confirmation_expires_at
        : null,
    decided_at: typeof row.decided_at === 'string' ? row.decided_at : null,
    decided_by: typeof row.decided_by === 'string' ? row.decided_by : null,
    decision_source:
      typeof row.decision_source === 'string' ? row.decision_source : null,
    executed_at: typeof row.executed_at === 'string' ? row.executed_at : null,
    execution_result:
      typeof row.execution_result === 'string' ? row.execution_result : null,
    failure_reason:
      typeof row.failure_reason === 'string' ? row.failure_reason : null,
    updated_at: String(row.updated_at ?? ''),
    // 服务端字段缺失时保守判定：一律不认为已删除。
    awaiting_user_decision: row.awaiting_user_decision === true,
    memory_forgotten: row.memory_forgotten === true && status === 'EXECUTED',
  };
}

function mapForgetRequestCreated(
  row: Record<string, unknown>,
): JmeForgetRequestCreated {
  return {
    ...mapForgetRequest(row),
    confirmation_token: String(row.confirmation_token ?? ''),
    reused_existing: row.reused_existing === true,
  };
}

function mapJmeCandidate(row: Record<string, unknown>): JmeCandidate {
  const status = row.status;
  return {
    id: String(row.id ?? ''),
    conversation_id:
      typeof row.conversation_id === 'string' ? row.conversation_id : null,
    memory_type: (row.memory_type ?? 'SEMANTIC') as JmeMemoryType,
    content: String(row.content ?? ''),
    summary: typeof row.summary === 'string' ? row.summary : null,
    importance: Number(row.importance ?? 0),
    confidence: Number(row.confidence ?? 0),
    status:
      status === 'APPROVED' || status === 'REJECTED'
        ? status
        : ('PENDING' as JmeCandidateStatus),
    duplicate_of:
      typeof row.duplicate_of === 'string' ? row.duplicate_of : null,
    conflicts_with:
      typeof row.conflicts_with === 'string' ? row.conflicts_with : null,
    extraction_engine: String(row.extraction_engine ?? 'local'),
    reject_reason:
      typeof row.reject_reason === 'string' ? row.reject_reason : null,
  };
}

function mapJmeOverview(payload: Record<string, unknown>): JmeOverview {
  const stringList = (value: unknown): readonly string[] =>
    Array.isArray(value) ? value.map((item) => String(item)) : [];
  const categoryList = Array.isArray(payload.categories) ? payload.categories : [];
  const reasonEntries =
    payload.excluded_reasons !== null && typeof payload.excluded_reasons === 'object'
      ? Object.entries(payload.excluded_reasons as Record<string, unknown>)
      : [];

  return {
    generated_at: String(payload.generated_at ?? ''),
    source_version: String(payload.source_version ?? ''),
    eligible_count: Number(payload.eligible_count ?? 0),
    excluded_count: Number(payload.excluded_count ?? 0),
    excluded_reasons: Object.fromEntries(
      reasonEntries.map(([key, value]) => [key, Number(value ?? 0)]),
    ),
    recent_days: Number(payload.recent_days ?? 30),
    recent_min_importance: Number(payload.recent_min_importance ?? 0),
    categories: categoryList.map((entry) => {
      const row = (entry ?? {}) as Record<string, unknown>;
      const items = Array.isArray(row.items) ? row.items : [];
      const conflicts = Array.isArray(row.conflicts) ? row.conflicts : [];
      return {
        key: String(row.key ?? ''),
        title: String(row.title ?? ''),
        summary: String(row.summary ?? ''),
        ...(typeof row.ai_summary === 'string' && row.ai_summary.length > 0
          ? { ai_summary: row.ai_summary }
          : {}),
        item_count: Number(row.item_count ?? 0),
        items: items.map((item) => {
          const itemRow = (item ?? {}) as Record<string, unknown>;
          return {
            memory_id: String(itemRow.memory_id ?? ''),
            memory_type: String(itemRow.memory_type ?? ''),
            excerpt: String(itemRow.excerpt ?? ''),
            created_at: String(itemRow.created_at ?? ''),
            updated_at: String(itemRow.updated_at ?? ''),
          };
        }),
        truncated: row.truncated === true,
        uncertain: row.uncertain === true,
        conflicts: conflicts.map((conflict) => {
          const conflictRow = (conflict ?? {}) as Record<string, unknown>;
          return {
            attribute: stringList(conflictRow.attribute),
            memory_ids: stringList(conflictRow.memory_ids),
            note: String(conflictRow.note ?? ''),
          };
        }),
        available: row.available === true,
      };
    }),
    ai_enhanced: payload.ai_enhanced === true,
    ai_model:
      typeof payload.ai_model === 'string' && payload.ai_model.length > 0
        ? payload.ai_model
        : null,
    ai_state:
      payload.ai_state === 'current' || payload.ai_state === 'stale'
        ? payload.ai_state
        : 'none',
    ai_generated_at:
      typeof payload.ai_generated_at === 'string' &&
      payload.ai_generated_at.length > 0
        ? payload.ai_generated_at
        : null,
  };
}

function normalizeExtractResponse(
  payload: Record<string, unknown>,
): JmeExtractResponse {
  const candidates = Array.isArray(payload.candidates)
    ? (payload.candidates as readonly Record<string, unknown>[]).map(mapJmeCandidate)
    : [];
  const counts = (payload.counts ?? {}) as Record<string, unknown>;
  const countOf = (key: string): number => {
    const value = Number(counts[key] ?? 0);
    return Number.isFinite(value) && value >= 0 ? Math.trunc(value) : 0;
  };
  return {
    conversation_id: String(payload.conversation_id ?? ''),
    engine: String(payload.engine ?? 'local'),
    candidates,
    counts: {
      PENDING: countOf('PENDING'),
      APPROVED: countOf('APPROVED'),
      REJECTED: countOf('REJECTED'),
    },
  };
}
 