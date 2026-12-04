/**
 * PC-BRIDGE-01：电脑工作台 REST 客户端（移动端）。
 *
 * - 鉴权：Authorization: Bearer <token>，令牌由调用方从 SecureStore 注入；
 * - 超时：默认 8s，超时与网络不可达分开映射；
 * - 错误映射严格对齐契约：401 鉴权失败、403 越权、404 未找到、409 项目占用、
 *   501 不支持（远程审批通道不可用）；
 * - 错误信息只使用固定中文文案，绝不拼接令牌、请求头、URL 或服务端原文。
 */

import type {
  PcBridgeApprovalDecision,
  PcBridgeCreateRunInput,
  PcBridgeErrorCode,
  PcBridgeEvent,
  PcBridgeRun,
  PcBridgeRunStatus,
  PcBridgeWorkspace,
} from '@/types/bridge';
import { PC_BRIDGE_RUN_STATUSES } from '@/types/bridge';
import type {
  CcSwitchAppBreakdown,
  CcSwitchAvailabilityReason,
  CcSwitchDailyPoint,
  CcSwitchLogItem,
  CcSwitchLogs,
  CcSwitchModelBreakdown,
  CcSwitchSummary,
  CcSwitchTotals,
} from '@/types/ccSwitchUsage';

export type PcBridgeFetch = (url: string, init?: RequestInit) => Promise<Response>;

export const PC_BRIDGE_TIMEOUT_MS = 8_000;

const API_PREFIX = '/api/v1/bridge';
const ROOT_API_PREFIX = '/api/v1';

export class PcBridgeError extends Error {
  constructor(
    readonly code: PcBridgeErrorCode,
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = 'PcBridgeError';
  }
}

const ERROR_MESSAGES: Record<PcBridgeErrorCode, string> = {
  not_configured: '尚未配置电脑工作台地址或令牌。',
  unauthorized: '鉴权失败：令牌无效或已过期，请重新填写令牌。',
  forbidden: '越权：该项目不在白名单内或路径不被允许。',
  not_found: '未找到对应的项目或运行记录。',
  conflict: '该项目正在被其他任务占用，请稍后再试。',
  unsupported: '当前 OpenCode 通道不支持远程审批。',
  bad_request: '请求参数不合法。',
  unreachable: '无法连接电脑 Bridge，请确认地址与网络。',
  timeout: '连接电脑超时，请检查网络或 Bridge 是否运行。',
  server_error: '电脑 Bridge 返回异常，请查看电脑端日志。',
  invalid_response: '电脑 Bridge 返回了无法识别的数据。',
};

export function createPcBridgeError(code: PcBridgeErrorCode): PcBridgeError {
  return new PcBridgeError(code, ERROR_MESSAGES[code]);
}

export function mapStatusToErrorCode(status: number): PcBridgeErrorCode {
  switch (status) {
    case 400:
    case 422:
      return 'bad_request';
    case 401:
      return 'unauthorized';
    case 403:
      return 'forbidden';
    case 404:
      return 'not_found';
    case 409:
      return 'conflict';
    case 501:
      return 'unsupported';
    default:
      return 'server_error';
  }
}

/** 规范化地址：去掉首尾空白与末尾斜杠；只接受 http / https。 */
export function normalizePcBridgeBaseUrl(raw: string): string | null {
  const trimmed = raw.trim().replace(/\/+$/, '');
  if (!/^https?:\/\/[^\s/?#]+$/i.test(trimmed)) {
    return null;
  }
  return trimmed;
}

export interface PcBridgeClientOptions {
  baseUrl: string;
  token: string;
  fetchImpl?: PcBridgeFetch;
  timeoutMs?: number;
}

type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asCount(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.trunc(num) : 0;
}

function summarizeUnknownEvent(raw: JsonRecord): string {
  const text =
    asText(raw.text) ??
    asText(raw.summary) ??
    asText(raw.message) ??
    asText(raw.content);
  if (text !== null) {
    return text.slice(0, 300);
  }
  try {
    return JSON.stringify(raw).slice(0, 300);
  } catch {
    return '';
  }
}

export function mapWorkspace(raw: unknown): PcBridgeWorkspace | null {
  const row = asRecord(raw);
  if (row === null) {
    return null;
  }
  const id = asText(row.id) ?? asText(row.workspace_id);
  if (id === null) {
    return null;
  }
  return {
    id,
    name: asText(row.name) ?? id,
    branch: asText(row.branch),
    dirtyCount: asCount(row.dirty_count ?? row.dirtyCount),
    defaultAgent: asText(row.default_agent ?? row.defaultAgent),
  };
}

export function mapRun(raw: unknown): PcBridgeRun | null {
  const row = asRecord(raw);
  if (row === null) {
    return null;
  }
  const id = asText(row.run_id) ?? asText(row.id);
  if (id === null) {
    return null;
  }
  const rawStatus = asText(row.status);
  const status: PcBridgeRunStatus =
    rawStatus !== null &&
    (PC_BRIDGE_RUN_STATUSES as readonly string[]).includes(rawStatus)
      ? (rawStatus as PcBridgeRunStatus)
      : 'failed';

  // 后端运行详情的日志尾部字段为 log_tail（列表接口不含日志）；events 作为兼容别名。
  const rawEvents = Array.isArray(row.log_tail)
    ? row.log_tail
    : Array.isArray(row.events)
      ? row.events
      : [];
  const events: PcBridgeEvent[] = rawEvents.map((item) => {
    const event = asRecord(item);
    if (event === null) {
      return { type: 'unknown', timestamp: null, text: '' };
    }
    return {
      type: asText(event.type) ?? 'unknown',
      timestamp: asText(event.timestamp),
      text: summarizeUnknownEvent(event),
    };
  });

  const approvalRaw = asRecord(row.pending_approval ?? row.approval);
  const approvalId = approvalRaw === null ? null : asText(approvalRaw.approval_id);
  const pendingApproval =
    approvalRaw === null || approvalId === null
      ? null
      : {
          approvalId,
          summary: summarizeUnknownEvent(approvalRaw),
        };

  return {
    id,
    workspaceId: asText(row.workspace_id) ?? '',
    status,
    prompt: asText(row.prompt),
    sessionId: asText(row.session_id),
    agent: asText(row.agent),
    createdAt: asText(row.created_at),
    updatedAt: asText(row.updated_at),
    events,
    pendingApproval,
  };
}

/* ------------------------------------------------------------------ *
 * COST-CCSWITCH-01：电脑端用量只读接口
 *
 * 契约（snake_case）→ 领域模型（camelCase）的容错映射：
 * - 未知 / 缺失 / 非法字段一律回落 0、null 或空数组，绝不抛非 PcBridgeError；
 * - available=true 但核心结构非法（缺少 totals / items）才抛 invalid_response；
 * - 金额保留服务端浮点原值，不在此处做汇率折算。
 * ------------------------------------------------------------------ */

export const CC_SWITCH_SUMMARY_DAYS_DEFAULT = 30;
export const CC_SWITCH_SUMMARY_DAYS_MIN = 1;
export const CC_SWITCH_SUMMARY_DAYS_MAX = 90;
export const CC_SWITCH_LOGS_LIMIT_DEFAULT = 50;
export const CC_SWITCH_LOGS_LIMIT_MIN = 1;
export const CC_SWITCH_LOGS_LIMIT_MAX = 100;

/** 把统计天数钳制到 1..90；非法输入回落默认 30。 */
export function clampCcSwitchSummaryDays(days?: number | null): number {
  if (days === null || days === undefined) {
    return CC_SWITCH_SUMMARY_DAYS_DEFAULT;
  }
  const num = Number(days);
  if (!Number.isFinite(num)) {
    return CC_SWITCH_SUMMARY_DAYS_DEFAULT;
  }
  return Math.min(
    CC_SWITCH_SUMMARY_DAYS_MAX,
    Math.max(CC_SWITCH_SUMMARY_DAYS_MIN, Math.trunc(num)),
  );
}

/** 把流水条数钳制到 1..100；非法输入回落默认 50。 */
export function clampCcSwitchLogsLimit(limit?: number | null): number {
  if (limit === null || limit === undefined) {
    return CC_SWITCH_LOGS_LIMIT_DEFAULT;
  }
  const num = Number(limit);
  if (!Number.isFinite(num)) {
    return CC_SWITCH_LOGS_LIMIT_DEFAULT;
  }
  return Math.min(
    CC_SWITCH_LOGS_LIMIT_MAX,
    Math.max(CC_SWITCH_LOGS_LIMIT_MIN, Math.trunc(num)),
  );
}

/** app_type 过滤只允许白名单字符；空值或非法值返回 null（不带该参数）。 */
export function sanitizeCcSwitchAppTypeFilter(
  appType?: string | null,
): string | null {
  if (typeof appType !== 'string') {
    return null;
  }
  const trimmed = appType.trim();
  return /^[A-Za-z0-9_-]{1,64}$/.test(trimmed) ? trimmed : null;
}

function asMoney(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num > 0 ? num : 0;
}

function asNullableCount(value: unknown): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const num = Number(value);
  return Number.isFinite(num) ? Math.trunc(num) : null;
}

function invalidResponseError(): PcBridgeError {
  return new PcBridgeError('invalid_response', ERROR_MESSAGES.invalid_response);
}

function mapCcSwitchReason(value: unknown): CcSwitchAvailabilityReason | null {
  if (value === 'db_not_found' || value === 'db_unavailable') {
    return value;
  }
  if (typeof value === 'string' && value.includes('不存在')) {
    return 'db_not_found';
  }
  if (typeof value === 'string' && value.trim().length > 0) {
    return 'db_unavailable';
  }
  return null;
}

function mapCcSwitchTotals(raw: unknown, budgetRaw: unknown = null): CcSwitchTotals {
  const row = asRecord(raw);
  const budget = asRecord(budgetRaw);
  if (row === null) {
    return {
      todayUsd: asMoney(budget?.today_cost_usd),
      monthUsd: asMoney(budget?.month_cost_usd),
      rangeUsd: 0,
      requestCount: 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
      totalTokens: 0,
    };
  }
  const inputTokens = asCount(row.input_tokens);
  const outputTokens = asCount(row.output_tokens);
  const cacheReadTokens = asCount(row.cache_read_tokens);
  const cacheCreationTokens = asCount(row.cache_creation_tokens);
  const totalTokens =
    row.total_tokens !== undefined
      ? asCount(row.total_tokens)
      : inputTokens + outputTokens + cacheReadTokens + cacheCreationTokens;
  return {
    todayUsd: asMoney(row.today_usd ?? budget?.today_cost_usd),
    monthUsd: asMoney(row.month_usd ?? budget?.month_cost_usd),
    rangeUsd: asMoney(row.range_usd ?? row.total_cost_usd),
    requestCount: asCount(row.request_count),
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    totalTokens,
  };
}

function mapCcSwitchAppBreakdown(raw: unknown): CcSwitchAppBreakdown | null {
  const row = asRecord(raw);
  if (row === null) {
    return null;
  }
  return {
    appType: asText(row.app_type) ?? '',
    requestCount: asCount(row.request_count),
    totalCostUsd: asMoney(row.total_cost_usd ?? row.cost_usd),
    inputTokens: asCount(row.input_tokens),
    outputTokens: asCount(row.output_tokens),
    cacheReadTokens: asCount(row.cache_read_tokens),
    cacheCreationTokens: asCount(row.cache_creation_tokens),
  };
}

function mapCcSwitchModelBreakdown(raw: unknown): CcSwitchModelBreakdown | null {
  const row = asRecord(raw);
  if (row === null) {
    return null;
  }
  return {
    model: asText(row.model) ?? '',
    providerName: asText(row.provider_name) ?? asText(row.provider_id) ?? '',
    requestCount: asCount(row.request_count),
    totalCostUsd: asMoney(row.total_cost_usd ?? row.cost_usd),
  };
}

function mapCcSwitchDailyPoint(raw: unknown): CcSwitchDailyPoint | null {
  const row = asRecord(raw);
  if (row === null) {
    return null;
  }
  const date = asText(row.date);
  if (date === null) {
    return null;
  }
  const inputTokens = asCount(row.input_tokens);
  const outputTokens = asCount(row.output_tokens);
  const cacheReadTokens = asCount(row.cache_read_tokens);
  const cacheCreationTokens = asCount(row.cache_creation_tokens);
  const totalTokens =
    row.total_tokens !== undefined
      ? asCount(row.total_tokens)
      : inputTokens + outputTokens + cacheReadTokens + cacheCreationTokens;
  return {
    date,
    requestCount: asCount(row.request_count),
    totalCostUsd: asMoney(row.total_cost_usd ?? row.cost_usd),
    inputTokens,
    outputTokens,
    cacheReadTokens,
    cacheCreationTokens,
    totalTokens,
  };
}

function mapCcSwitchLogItem(raw: unknown): CcSwitchLogItem | null {
  const row = asRecord(raw);
  if (row === null) {
    return null;
  }
  return {
    requestId: asText(row.request_id) ?? asText(row.id) ?? '',
    // 契约时间戳为秒；这里保留原始单位，合并账本时再换算毫秒。
    createdAt: asCount(row.created_at_ts ?? row.created_at),
    appType: asText(row.app_type) ?? '',
    providerName: asText(row.provider_name) ?? '',
    model: asText(row.model) ?? '',
    statusCode: asNullableCount(row.status_code),
    inputTokens: asCount(row.input_tokens),
    outputTokens: asCount(row.output_tokens),
    cacheReadTokens: asCount(row.cache_read_tokens),
    cacheCreationTokens: asCount(row.cache_creation_tokens),
    totalCostUsd: asMoney(row.total_cost_usd),
    dataSource: asText(row.data_source) ?? '',
  };
}

/**
 * 容错映射 summary 响应。
 * available=true 时 totals 必须是对象；其余字段缺失一律补零 / 空数组。
 */
export function mapCcSwitchSummary(raw: unknown): CcSwitchSummary {
  const row = asRecord(raw);
  if (row === null || typeof row.available !== 'boolean') {
    throw invalidResponseError();
  }
  const available = row.available;
  const totalsRaw = asRecord(row.totals);
  if (available && totalsRaw === null) {
    throw invalidResponseError();
  }
  const byAppRaw = Array.isArray(row.by_app) ? row.by_app : [];
  const byModelRaw = Array.isArray(row.by_model) ? row.by_model : [];
  const dailyRaw = Array.isArray(row.daily_trend) ? row.daily_trend : [];

  return {
    available,
    reason: mapCcSwitchReason(row.reason),
    days: clampCcSwitchSummaryDays(asNullableCount(row.days)),
    startDate: asText(row.start_date),
    endDate: asText(row.end_date),
    currency: 'USD',
    asOf: asText(row.as_of) ?? asText(row.generated_at),
    totals: mapCcSwitchTotals(totalsRaw, row.budget),
    byApp: byAppRaw
      .map(mapCcSwitchAppBreakdown)
      .filter((item): item is CcSwitchAppBreakdown => item !== null),
    byModel: byModelRaw
      .map(mapCcSwitchModelBreakdown)
      .filter((item): item is CcSwitchModelBreakdown => item !== null),
    dailyTrend: dailyRaw
      .map(mapCcSwitchDailyPoint)
      .filter((item): item is CcSwitchDailyPoint => item !== null),
  };
}

/**
 * 容错映射 logs 响应。
 * available=true 时 items 必须是数组（可为空）；单条脏数据被丢弃而不是整体失败。
 */
export function mapCcSwitchLogs(raw: unknown): CcSwitchLogs {
  const row = asRecord(raw);
  if (row === null || typeof row.available !== 'boolean') {
    throw invalidResponseError();
  }
  const available = row.available;
  const rawList = Array.isArray(row.items)
    ? row.items
    : Array.isArray(row.logs)
      ? row.logs
      : null;
  if (available && rawList === null) {
    throw invalidResponseError();
  }
  const itemsRaw = rawList ?? [];
  return {
    available,
    reason: mapCcSwitchReason(row.reason),
    items: itemsRaw
      .map(mapCcSwitchLogItem)
      .filter((item): item is CcSwitchLogItem => item !== null),
  };
}

export class PcBridgeClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: PcBridgeFetch;
  private readonly timeoutMs: number;

  constructor(options: PcBridgeClientOptions) {
    const baseUrl = normalizePcBridgeBaseUrl(options.baseUrl);
    if (baseUrl === null || options.token.trim().length === 0) {
      throw new PcBridgeError('not_configured', ERROR_MESSAGES.not_configured);
    }
    this.baseUrl = baseUrl;
    this.token = options.token.trim();
    this.fetchImpl =
      options.fetchImpl ?? ((url, init) => globalThis.fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? PC_BRIDGE_TIMEOUT_MS;
  }

  async listWorkspaces(): Promise<PcBridgeWorkspace[]> {
    const body = await this.request('GET', '/workspaces');
    return this.mapList(body, mapWorkspace);
  }

  async getWorkspaceDiffStat(workspaceId: string): Promise<string> {
    const body = await this.request(
      'GET',
      `/workspaces/${encodeURIComponent(workspaceId)}/diff`,
    );
    const record = asRecord(body);
    const stat =
      record === null
        ? null
        : asText(record.diff_stat) ?? asText(record.stat) ?? asText(record.diff);
    return stat ?? '';
  }

  async listRuns(): Promise<PcBridgeRun[]> {
    const body = await this.request('GET', '/runs');
    return this.mapList(body, mapRun);
  }

  async getRun(runId: string): Promise<PcBridgeRun> {
    const body = await this.request('GET', `/runs/${encodeURIComponent(runId)}`);
    return this.requireRun(body);
  }

  async createRun(input: PcBridgeCreateRunInput): Promise<PcBridgeRun> {
    const body = await this.request('POST', '/runs', {
      workspace_id: input.workspaceId,
      prompt: input.prompt,
      ...(input.sessionId ? { session_id: input.sessionId } : {}),
      ...(input.agent ? { agent: input.agent } : {}),
    });
    return this.requireRun(body);
  }

  async approveRun(
    runId: string,
    approvalId: string,
    decision: PcBridgeApprovalDecision,
  ): Promise<PcBridgeRun> {
    const body = await this.request(
      'POST',
      `/runs/${encodeURIComponent(runId)}/approve`,
      { approval_id: approvalId, decision },
    );
    return this.requireRun(body);
  }

  async cancelRun(runId: string): Promise<PcBridgeRun> {
    const body = await this.request(
      'POST',
      `/runs/${encodeURIComponent(runId)}/cancel`,
    );
    return this.requireRun(body);
  }

  /**
   * COST-CCSWITCH-01：电脑端（CC Switch）用量汇总，只读。
   * days 钳制 1..90；数据库不可用时后端返回 available=false（HTTP 200）。
   */
  async getCcSwitchSummary(
    days = CC_SWITCH_SUMMARY_DAYS_DEFAULT,
    options?: { startDate?: string; endDate?: string },
  ): Promise<CcSwitchSummary> {
    const normalized = clampCcSwitchSummaryDays(days);
    const params = [`days=${normalized}`];
    if (options?.startDate) {
      params.push(`start_date=${encodeURIComponent(options.startDate)}`);
    }
    if (options?.endDate) {
      params.push(`end_date=${encodeURIComponent(options.endDate)}`);
    }
    const body = await this.rootRequest(
      'GET',
      `/cost/summary?${params.join('&')}`,
    );
    return mapCcSwitchSummary(body);
  }

  /**
   * COST-CCSWITCH-01：电脑端最近请求流水，只读。
   * limit 钳制 1..100；appType 非白名单字符时忽略该过滤（不抛错）。
   */
  async getCcSwitchLogs(
    limit = CC_SWITCH_LOGS_LIMIT_DEFAULT,
    appType: string | null = null,
  ): Promise<CcSwitchLogs> {
    const clamped = clampCcSwitchLogsLimit(limit);
    const filter = sanitizeCcSwitchAppTypeFilter(appType);
    const query =
      filter === null
        ? `?limit=${clamped}`
        : `?limit=${clamped}&app_type=${encodeURIComponent(filter)}`;
    const body = await this.rootRequest('GET', `/cost/logs${query}`);
    return mapCcSwitchLogs(body);
  }

  private mapList<T>(body: unknown, mapper: (raw: unknown) => T | null): T[] {
    const record = asRecord(body);
    const list = Array.isArray(body)
      ? body
      : record !== null && Array.isArray(record.items)
        ? record.items
        : record !== null && Array.isArray(record.runs)
          ? record.runs
          : record !== null && Array.isArray(record.workspaces)
            ? record.workspaces
            : null;
    if (list === null) {
      throw new PcBridgeError('invalid_response', ERROR_MESSAGES.invalid_response);
    }
    return list
      .map((item) => mapper(item))
      .filter((item): item is T => item !== null);
  }

  private requireRun(body: unknown): PcBridgeRun {
    const record = asRecord(body);
    const run = mapRun(record !== null && asRecord(record.run) !== null ? record.run : body);
    if (run === null) {
      throw new PcBridgeError('invalid_response', ERROR_MESSAGES.invalid_response);
    }
    return run;
  }

  private async request(
    method: 'GET' | 'POST',
    path: string,
    payload?: JsonRecord,
  ): Promise<unknown> {
    return this.requestUrl(method, `${this.baseUrl}${API_PREFIX}${path}`, payload);
  }

  private async rootRequest(
    method: 'GET' | 'POST',
    path: string,
    payload?: JsonRecord,
  ): Promise<unknown> {
    return this.requestUrl(method, `${this.baseUrl}${ROOT_API_PREFIX}${path}`, payload);
  }

  private async requestUrl(
    method: 'GET' | 'POST',
    url: string,
    payload?: JsonRecord,
  ): Promise<unknown> {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      let response: Response;
      try {
        response = await this.fetchImpl(url, {
          method,
          headers: {
            Accept: 'application/json',
            Authorization: `Bearer ${this.token}`,
            ...(payload === undefined ? {} : { 'Content-Type': 'application/json' }),
          },
          body: payload === undefined ? undefined : JSON.stringify(payload),
          signal: controller.signal,
        });
      } catch {
        if (controller.signal.aborted) {
          throw new PcBridgeError('timeout', ERROR_MESSAGES.timeout);
        }
        throw new PcBridgeError('unreachable', ERROR_MESSAGES.unreachable);
      }

      if (!response.ok) {
        const code = mapStatusToErrorCode(response.status);
        throw new PcBridgeError(code, ERROR_MESSAGES[code], response.status);
      }

      try {
        return (await response.json()) as unknown;
      } catch {
        throw new PcBridgeError('invalid_response', ERROR_MESSAGES.invalid_response);
      }
    } finally {
      clearTimeout(timer);
    }
  }
}
