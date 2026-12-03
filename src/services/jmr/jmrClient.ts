import { redact } from '@/utils/redact';
import type {
  JmrClaimType,
  JmrConflictClass,
  JmrControlResponse,
  JmrProposal,
  JmrProposalDetail,
  JmrProposalPage,
  JmrProposalRule,
  JmrProposalStatus,
  JmrReviewRequest,
  JmrReviewResponse,
  JmrRun,
  JmrSourceTable,
  JmrStatus,
  JmrTaskStatus,
} from '@/types/jmr';

/**
 * JMR HTTP 客户端（JMR-UI-01）。
 *
 * 边界：
 * - 所有请求都走真实 `/api/v1/jmr/*`，使用 JME 的 baseUrl / timeout / X-API-Token；
 * - 只有 HTTP 2xx 且响应结构合法才返回成功，绝不伪造提案或审核结果；
 * - 401/403/404/409/422/5xx/超时/网络异常统一映射为 JmrClientError；
 * - Token 只作为请求头在发送瞬间拼装，不进入日志、错误信息或实例状态。
 */

export type JmrClientErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'server'
  | 'timeout'
  | 'network'
  | 'missing_token'
  | 'invalid_url';

export class JmrClientError extends Error {
  constructor(
    message: string,
    readonly code: JmrClientErrorCode,
    readonly status: number | null = null,
    /** 服务端错误体中的稳定错误码（例如 jmr_source_stale）。 */
    readonly serverCode: string | null = null,
  ) {
    super(message);
    this.name = 'JmrClientError';
  }
}

export interface JmrClientConfig {
  baseUrl: string;
  timeoutMs: number;
  /** 测试注入；默认全局 fetch。 */
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
}

export interface JmrProposalQuery {
  rule?: JmrProposalRule | null;
  status?: JmrProposalStatus | null;
  page?: number;
  pageSize?: number;
}

export interface JmrConflictQuery {
  conflictClass?: JmrConflictClass | null;
  page?: number;
  pageSize?: number;
}

const PROPOSAL_RULES: readonly JmrProposalRule[] = [
  'MERGE',
  'CONFLICT',
  'STATUS_CHANGE',
  'SUMMARY',
  'CORRUPT',
];

const PROPOSAL_STATUSES: readonly JmrProposalStatus[] = [
  'PENDING',
  'APPROVED',
  'REJECTED',
  'VOID',
  'RESOLVED',
];

const SOURCE_TABLES: readonly JmrSourceTable[] = [
  'memory_summaries',
  'memory_corrections',
  'memory_merges',
];

const CLAIM_TYPES: readonly JmrClaimType[] = [
  'FACT',
  'INFERENCE',
  'SPECULATION',
];

const CONFLICT_CLASSES: readonly JmrConflictClass[] = [
  'FACT_CONFLICT',
  'TIME_UPDATE',
  'WORDING_DIFF',
  'INSUFFICIENT_INFO',
];

const TASK_STATUSES: readonly JmrTaskStatus[] = [
  'CREATED',
  'RUNNING',
  'PAUSED',
  'SUCCEEDED',
  'FAILED',
  'CANCELLED',
  'BLOCKED',
];

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.length === 0) {
    throw new JmrClientError('JME 服务地址未配置。', 'invalid_url');
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new JmrClientError('JME 服务地址必须是 http(s) URL。', 'invalid_url');
  }
  return trimmed;
}

function requireToken(token: string | null): string {
  if (token === null || token.trim().length === 0) {
    throw new JmrClientError('未配置 JME API Token。', 'missing_token');
  }
  return token.trim();
}

function buildUrl(baseUrl: string, path: string, params: Record<string, string>): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value.length > 0) {
      search.set(key, value);
    }
  }
  const query = search.toString();
  return query.length === 0 ? `${baseUrl}${path}` : `${baseUrl}${path}?${query}`;
}

function statusToError(status: number, bodyText: string): JmrClientError {
  let message = `HTTP ${status}`;
  let serverCode: string | null = null;
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>;
    const error = parsed.error;
    if (typeof error === 'string' && error.length > 0) {
      message = error;
    } else if (typeof error === 'object' && error !== null) {
      const record = error as Record<string, unknown>;
      if (typeof record.code === 'string' && record.code.length > 0) {
        serverCode = record.code;
      }
      if (typeof record.message === 'string' && record.message.length > 0) {
        message = record.message;
      }
    } else if (typeof parsed.detail === 'string' && parsed.detail.length > 0) {
      message = parsed.detail;
    }
  } catch {
    // 非 JSON 错误体：保留 HTTP 状态描述。
  }
  const safeMessage = redact(message).slice(0, 300);
  if (status === 401) {
    return new JmrClientError(
      'JMR 鉴权失败，请检查 API Token。',
      'unauthorized',
      status,
      serverCode,
    );
  }
  if (status === 403) {
    return new JmrClientError(
      serverCode === null ? 'JMR 拒绝访问。' : `JMR 拒绝访问（${serverCode}）。`,
      'forbidden',
      status,
      serverCode,
    );
  }
  if (status === 404) {
    return new JmrClientError('JMR 资源不存在。', 'not_found', status, serverCode);
  }
  if (status === 409) {
    return new JmrClientError(
      safeMessage === `HTTP ${status}` ? 'JMR 状态冲突。' : safeMessage,
      'conflict',
      status,
      serverCode,
    );
  }
  if (status === 400 || status === 422) {
    return new JmrClientError(safeMessage, 'validation', status, serverCode);
  }
  return new JmrClientError(safeMessage, 'server', status, serverCode);
}

function recordOrNull(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function readString(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function readNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

function readInteger(value: unknown): number | null {
  const number = readNumber(value);
  return number === null ? null : Math.trunc(number);
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value
    .filter((item): item is string => typeof item === 'string' && item.length > 0);
}

function readRecordArray(value: unknown): Record<string, unknown>[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is Record<string, unknown> =>
      typeof item === 'object' && item !== null && !Array.isArray(item),
  );
}

function readCount(value: unknown, label: string): number {
  const number = readNumber(value);
  if (number === null || number < 0) {
    throw new JmrClientError(`JMR 响应缺少合法的 ${label}。`, 'validation');
  }
  return Math.trunc(number);
}

function readRequiredString(
  row: Record<string, unknown>,
  key: string,
  label: string,
): string {
  const value = readString(row[key]);
  if (value === null) {
    throw new JmrClientError(`JMR 响应缺少合法的 ${label}。`, 'validation');
  }
  return value;
}

function readProposalRule(value: unknown): JmrProposalRule {
  if (PROPOSAL_RULES.includes(value as JmrProposalRule)) {
    return value as JmrProposalRule;
  }
  throw new JmrClientError('JMR 返回了未知的提案类型。', 'validation');
}

function readProposalStatus(value: unknown): JmrProposalStatus {
  if (PROPOSAL_STATUSES.includes(value as JmrProposalStatus)) {
    return value as JmrProposalStatus;
  }
  throw new JmrClientError('JMR 返回了未知的提案状态。', 'validation');
}

function readSourceTable(value: unknown): JmrSourceTable {
  if (SOURCE_TABLES.includes(value as JmrSourceTable)) {
    return value as JmrSourceTable;
  }
  throw new JmrClientError('JMR 返回了未知的来源表。', 'validation');
}

function readClaimType(value: unknown): JmrClaimType | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (CLAIM_TYPES.includes(value as JmrClaimType)) {
    return value as JmrClaimType;
  }
  throw new JmrClientError('JMR 返回了未知的声明类型。', 'validation');
}

function readConflictClass(value: unknown): JmrConflictClass | null {
  if (value === undefined || value === null) {
    return null;
  }
  if (CONFLICT_CLASSES.includes(value as JmrConflictClass)) {
    return value as JmrConflictClass;
  }
  throw new JmrClientError('JMR 返回了未知的冲突类型。', 'validation');
}

function readTaskStatus(value: unknown): JmrTaskStatus {
  if (TASK_STATUSES.includes(value as JmrTaskStatus)) {
    return value as JmrTaskStatus;
  }
  return 'UNKNOWN';
}

/** 服务端契约固定 false；意外的 true 必须暴露为解析错误，不能悄悄吞掉。 */
function readAuthoritativeFalse(value: unknown): false {
  if (value === true) {
    throw new JmrClientError('JMR 审核响应包含意外的权威标记。', 'validation');
  }
  return false;
}

function mapReview(row: Record<string, unknown>): {
  status: JmrProposalStatus;
  authoritative: false;
  source: 'stored_snapshot';
} {
  return {
    status: readProposalStatus(row.status),
    authoritative: readAuthoritativeFalse(row.authoritative),
    source: 'stored_snapshot',
  };
}

function mapProposal(row: Record<string, unknown>): JmrProposal {
  const status = readProposalStatus(row.status);
  const reviewRow = recordOrNull(row.review);
  const review =
    reviewRow === null
      ? { status, authoritative: false as const, source: 'stored_snapshot' as const }
      : mapReview(reviewRow);
  return {
    proposal_id: readRequiredString(row, 'proposal_id', 'proposal_id'),
    rule: readProposalRule(row.rule),
    status,
    source_table: readSourceTable(row.source_table),
    source_memory_ids: readStringArray(row.source_memory_ids),
    lineage: readRecordArray(row.lineage),
    task_id: readString(row.task_id),
    run_id: readString(row.run_id),
    algorithm_version: readString(row.algorithm_version),
    projection_digest: readString(row.projection_digest),
    confidence: readNumber(row.confidence),
    claim_type: readClaimType(row.claim_type),
    sensitivity: readString(row.sensitivity),
    conflict_class: readConflictClass(row.conflict_class),
    generation: readInteger(row.generation),
    evidence: readRecordArray(row.evidence),
    source_fingerprint: readString(row.source_fingerprint),
    source_watermark: readString(row.source_watermark),
    created_at: readString(row.created_at),
    expires_at: readString(row.expires_at),
    review,
    corrupt_reason: readString(row.corrupt_reason),
  };
}

function mapProposalDetail(row: Record<string, unknown>): JmrProposalDetail {
  return {
    ...mapProposal(row),
    before_state_json: readString(row.before_state_json),
    after_state_json: readString(row.after_state_json),
  };
}

function mapProposalPage(payload: Record<string, unknown>): JmrProposalPage {
  const items = payload.items;
  if (!Array.isArray(items)) {
    throw new JmrClientError('JMR 提案列表响应缺少 items。', 'validation');
  }
  return {
    items: items.map((item) => {
      const record = recordOrNull(item);
      if (record === null) {
        throw new JmrClientError('JMR 提案列表包含非法条目。', 'validation');
      }
      return mapProposal(record);
    }),
    total: readCount(payload.total, 'total'),
    page: Math.max(1, readCount(payload.page, 'page')),
    page_size: Math.max(1, readCount(payload.page_size, 'page_size')),
  };
}

function unwrapData(payload: Record<string, unknown>): Record<string, unknown> {
  const data = recordOrNull(payload.data);
  if (data === null) {
    throw new JmrClientError('JMR 响应缺少 data。', 'validation');
  }
  return data;
}

export class JmrClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;

  constructor(config: JmrClientConfig) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl);
    this.timeoutMs = Math.max(500, config.timeoutMs);
    this.fetchImpl = config.fetchImpl ?? ((url, init) => globalThis.fetch(url, init));
  }

  async getStatus(token: string): Promise<JmrStatus> {
    const response = await this.request(token, '/api/v1/jmr/status', 'GET');
    const payload = await this.readJson(response);
    return {
      governance_active: payload.governance_active === true,
      p1_schema_installed: payload.p1_schema_installed === true,
      p1_tables_present: readStringArray(payload.p1_tables_present),
      algorithm_version: readString(payload.algorithm_version) ?? '',
      llm_online: payload.llm_online === true,
      notes: readStringArray(payload.notes),
      expired_pending: Math.max(0, readInteger(payload.expired_pending) ?? 0),
      breaker_tripped: payload.breaker_tripped === true,
      automatic_execution_authorized:
        payload.automatic_execution_authorized === true,
      daily_spend_cny: Math.max(0, readNumber(payload.daily_spend_cny) ?? 0),
      monthly_spend_cny: Math.max(0, readNumber(payload.monthly_spend_cny) ?? 0),
      daily_budget_cny: Math.max(0, readNumber(payload.daily_budget_cny) ?? 0),
      monthly_budget_cny: Math.max(0, readNumber(payload.monthly_budget_cny) ?? 0),
    };
  }

  async listProposals(
    token: string,
    query: JmrProposalQuery = {},
  ): Promise<JmrProposalPage> {
    const params: Record<string, string> = {
      page: String(Math.max(1, query.page ?? 1)),
      page_size: String(Math.max(1, Math.min(100, query.pageSize ?? 20))),
    };
    if (query.rule !== undefined && query.rule !== null) {
      params.rule = query.rule;
    }
    if (query.status !== undefined && query.status !== null) {
      params.status = query.status;
    }
    const response = await this.request(
      token,
      buildUrl(this.baseUrl, '/api/v1/jmr/proposals', params),
      'GET',
      null,
      true,
    );
    return mapProposalPage(await this.readJson(response));
  }

  async getProposal(token: string, proposalId: string): Promise<JmrProposalDetail> {
    const response = await this.request(
      token,
      `${this.baseUrl}/api/v1/jmr/proposals/${encodeURIComponent(proposalId)}`,
      'GET',
      null,
      true,
    );
    const payload = unwrapData(await this.readJson(response));
    return mapProposalDetail(payload);
  }

  async listConflicts(
    token: string,
    query: JmrConflictQuery = {},
  ): Promise<JmrProposalPage> {
    const params: Record<string, string> = {
      page: String(Math.max(1, query.page ?? 1)),
      page_size: String(Math.max(1, Math.min(100, query.pageSize ?? 20))),
    };
    if (query.conflictClass !== undefined && query.conflictClass !== null) {
      params.conflict_class = query.conflictClass;
    }
    const response = await this.request(
      token,
      buildUrl(this.baseUrl, '/api/v1/jmr/conflicts', params),
      'GET',
      null,
      true,
    );
    return mapProposalPage(await this.readJson(response));
  }

  async reviewProposal(
    token: string,
    proposalId: string,
    input: JmrReviewRequest,
  ): Promise<JmrReviewResponse> {
    const body: Record<string, unknown> = {
      decision: input.decision,
      actor: input.actor,
      reason: input.reason ?? null,
    };
    if (input.chosen_memory_id !== undefined) {
      body.chosen_memory_id = input.chosen_memory_id;
    }
    if (input.corrected_content !== undefined) {
      body.corrected_content = input.corrected_content;
    }
    const response = await this.request(
      token,
      `${this.baseUrl}/api/v1/jmr/proposals/${encodeURIComponent(proposalId)}/review`,
      'POST',
      body,
      true,
    );
    const payload = unwrapData(await this.readJson(response));
    return {
      proposal_id: readRequiredString(payload, 'proposal_id', 'proposal_id'),
      rule: readString(payload.rule) ?? '',
      status: readRequiredString(payload, 'status', 'status'),
      decision: readString(payload.decision) ?? '',
      authoritative: readAuthoritativeFalse(payload.authoritative),
      audit_id: readString(payload.audit_id) ?? '',
      review: recordOrNull(payload.review) ?? {},
    };
  }

  async getRun(token: string, taskId: string): Promise<JmrRun> {
    const response = await this.request(
      token,
      `${this.baseUrl}/api/v1/jmr/runs/${encodeURIComponent(taskId)}`,
      'GET',
      null,
      true,
    );
    const payload = unwrapData(await this.readJson(response));
    return {
      task_id: readRequiredString(payload, 'task_id', 'task_id'),
      status: readTaskStatus(payload.status),
      run_id: readString(payload.run_id) ?? '',
      event_count: Math.max(0, readInteger(payload.event_count) ?? 0),
      last_event: readString(payload.last_event),
      failure_reason: readString(payload.failure_reason) ?? '',
      retry_count: Math.max(0, readInteger(payload.retry_count) ?? 0),
      retry_eligible: payload.retry_eligible === true,
      created_at: readString(payload.created_at),
    };
  }

  async pauseRun(
    token: string,
    taskId: string,
    reason?: string,
  ): Promise<JmrControlResponse> {
    return this.controlRun(token, taskId, 'pause', reason);
  }

  async resumeRun(token: string, taskId: string): Promise<JmrControlResponse> {
    return this.controlRun(token, taskId, 'resume');
  }

  async cancelRun(
    token: string,
    taskId: string,
    reason?: string,
  ): Promise<JmrControlResponse> {
    return this.controlRun(token, taskId, 'cancel', reason);
  }

  private async controlRun(
    token: string,
    taskId: string,
    action: 'pause' | 'resume' | 'cancel',
    reason?: string,
  ): Promise<JmrControlResponse> {
    const body: Record<string, unknown> =
      action === 'resume' ? {} : { reason: reason ?? '' };
    const response = await this.request(
      token,
      `${this.baseUrl}/api/v1/jmr/runs/${encodeURIComponent(taskId)}/${action}`,
      'POST',
      body,
      true,
    );
    const payload = unwrapData(await this.readJson(response));
    return {
      task_id: readRequiredString(payload, 'task_id', 'task_id'),
      status: readTaskStatus(payload.status),
      noop: payload.noop === true,
      event_id: readString(payload.event_id) ?? '',
    };
  }

  /**
   * 统一请求。`absolute` 为 true 时 path 已是完整 URL。
   * Token 只在发送瞬间进入请求头；错误路径不引用 headers。
   */
  private async request(
    token: string,
    pathOrUrl: string,
    method: 'GET' | 'POST',
    body: Record<string, unknown> | null = null,
    absolute = false,
  ): Promise<Response> {
    const validToken = requireToken(token);
    const url = absolute ? pathOrUrl : `${this.baseUrl}${pathOrUrl}`;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
        'Content-Type': 'application/json',
      };
      Object.defineProperty(headers, 'X-API-Token', {
        value: validToken,
        enumerable: true,
        writable: true,
        configurable: true,
      });
      const response = await this.fetchImpl(url, {
        method,
        headers,
        body: body === null ? undefined : JSON.stringify(body),
        signal: controller.signal,
      });
      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        throw statusToError(response.status, bodyText);
      }
      return response;
    } catch (error) {
      if (error instanceof JmrClientError) {
        throw error;
      }
      if (
        timedOut ||
        (error instanceof Error && error.name === 'TimeoutError')
      ) {
        throw new JmrClientError(`JMR 请求超时（${this.timeoutMs}ms）。`, 'timeout');
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new JmrClientError('JMR 请求已取消。', 'network');
      }
      const message = error instanceof Error ? error.message : '网络请求失败。';
      throw new JmrClientError(redact(message).slice(0, 300), 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  private async readJson(response: Response): Promise<Record<string, unknown>> {
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new JmrClientError(
        'JMR 返回了无法解析的响应。',
        'validation',
        response.status,
      );
    }
    const record = recordOrNull(payload);
    if (record === null) {
      throw new JmrClientError(
        'JMR 返回了非对象响应。',
        'validation',
        response.status,
      );
    }
    return record;
  }
}
