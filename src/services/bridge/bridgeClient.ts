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

export type PcBridgeFetch = (url: string, init?: RequestInit) => Promise<Response>;

export const PC_BRIDGE_TIMEOUT_MS = 8_000;

const API_PREFIX = '/api/v1/bridge';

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
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), this.timeoutMs);
    try {
      let response: Response;
      try {
        response = await this.fetchImpl(`${this.baseUrl}${API_PREFIX}${path}`, {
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
