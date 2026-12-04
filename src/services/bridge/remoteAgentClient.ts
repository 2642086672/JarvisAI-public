/**
 * V2-UNIFIED 模块 B/D（手机端）：电脑端「远程项目 + Agent 会话」HTTP 客户端。
 *
 * 持的是**设备令牌**（配对后签发），不是控制台令牌：能列项目、跑 Agent、看成本、
 * 读写记忆，但改设置、注册工作区、导数据库一律 403。这不是限制得不够，而是
 * 有意为之 —— 手机丢了的时候，损失上限就是「能跑已经授权的项目」。
 *
 * 三个刻意的设计点：
 *
 * 1. **发消息与执行分开。** `POST /messages` 只把话追加进会话（便宜、可重试），
 *    `POST /runs` 才真正起进程（贵、占写锁）。合成一个接口时，一次网络重试就会
 *    多起一个 Agent 进程。
 * 2. **`--resume` 由服务端定义，客户端只读取。** 响应里的 `supports_resume`
 *    决定界面是显示「CLI 自己续接」还是「服务端折叠了上下文」。客户端绝不
 *    自己猜某个 CLI 有没有这个参数 —— 猜错会让整轮直接失败。
 * 3. **401 与 403 不混。** 401 表示令牌失效（该重新配对），403 表示「这条路由
 *    不是给你的」（该停止重试）。混在一起会让手机在只是碰了一次设置接口之后，
 *    反复要求用户重新扫码。
 */
import type { DesktopLink } from '@/services/security/apiKeyStore';

export type RemoteAgentFetch = (url: string, init?: RequestInit) => Promise<Response>;

export const REMOTE_API_PREFIX = '/api/v1';
export const REMOTE_TIMEOUT_MS = 10_000;
/** 起一个 Agent 进程比普通查询慢得多，但要能在写锁上排队。 */
export const REMOTE_RUN_TIMEOUT_MS = 20_000;

export type RemoteErrorCode =
  | 'not_configured'
  | 'unauthorized'
  | 'console_only'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'workspace_busy'
  | 'agent_unavailable'
  | 'bad_request'
  | 'unsupported'
  | 'unreachable'
  | 'timeout'
  | 'server_error'
  | 'invalid_response';

const MESSAGES: Record<RemoteErrorCode, string> = {
  not_configured: '还没有连接电脑端，请在设置里开启「接受服务端连接」并完成配对。',
  unauthorized: '设备授权已失效，请重新配对。',
  console_only: '这个操作只能在电脑端完成。',
  forbidden: '该操作被电脑端拒绝。',
  not_found: '电脑端找不到对应的项目或会话。',
  conflict: '该项目正在执行另一个任务，请稍后再试。',
  workspace_busy: '该项目正在执行另一个任务，请稍后再试。',
  agent_unavailable: '电脑端当前没有可用的 Agent。',
  bad_request: '请求参数不合法。',
  unsupported: '电脑端不支持这个操作。',
  unreachable: '连不上电脑端，请确认手机与电脑在同一网络。',
  timeout: '连接电脑端超时，请检查网络。',
  server_error: '电脑端返回异常，请查看电脑端的日志。',
  invalid_response: '电脑端返回了无法识别的数据。',
};

export class RemoteError extends Error {
  readonly code: RemoteErrorCode;
  readonly status: number | null;

  constructor(code: RemoteErrorCode, status: number | null = null, message?: string) {
    super(message ?? MESSAGES[code]);
    this.name = 'RemoteError';
    this.code = code;
    this.status = status;
  }
}

export function remoteError(code: RemoteErrorCode, status: number | null = null): RemoteError {
  return new RemoteError(code, status);
}

/** 服务端 `error.code` → 本地错误码；未知码统一落到 `server_error`。 */
export function mapErrorCode(raw: string): RemoteErrorCode {
  switch (raw) {
    case 'console_only':
      return 'console_only';
    case 'workspace_busy':
    case 'workspace_locked':
      return 'workspace_busy';
    case 'agent_unavailable':
      return 'agent_unavailable';
    case 'project_not_found':
    case 'session_not_found':
    case 'device_not_found':
      return 'not_found';
    case 'invalid_request':
      return 'bad_request';
    default:
      return 'server_error';
  }
}

/**
 * 状态码 + 服务端码 → 本地错误码。
 *
 * 顺序很重要：状态码决定「这类失败该让用户做什么」（401 重配对、403 停止重试），
 * 而服务端码只在同一状态码下区分细节（409 是项目忙还是项目不存在）。反过来用
 * 服务端码覆盖状态码，会把 403 里携带的 `console_only` 当成普通的服务端错误。
 */
export function resolveErrorCode(status: number, code: string | null): RemoteErrorCode {
  if (status === 403) return 'console_only';
  if (status === 409 && code !== null) return mapErrorCode(code);
  if (code !== null) {
    const mapped = mapErrorCode(code);
    if (mapped !== 'server_error') return mapped;
  }
  return mapStatus(status);
}

function mapStatus(status: number): RemoteErrorCode {
  switch (status) {
    case 400:
    case 422:
      return 'bad_request';
    case 401:
      return 'unauthorized';
    case 403:
      // A device token hitting a console route: recognised, then refused. It is
      // *not* a stale token, so the UI must not offer "re-pair".
      return 'console_only';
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

// ----------------------------------------------------------------------- types
// Wire shapes. Field names follow the daemon; the app keeps its own camelCase
// models where one exists already (see `src/types/bridge.ts`) and maps at the edge.

export interface RemoteAgent {
  name: string;
  label: string;
  available: boolean;
  version: string | null;
  status: string;
  reason: string | null;
  /** True only when the CLI really has a resume flag. Never inferred. */
  supports_resume: boolean;
}

export interface RemoteProject {
  project_id: string;
  name: string;
  path: string;
  status: 'ok' | 'unavailable';
  reason?: string;
  default_agent: string | null;
  agents: RemoteAgent[];
  available_agents: string[];
  runnable: boolean;
  locked?: boolean;
  git?: { branch: string; dirty_count: number } | null;
  last_session_id: string | null;
  source?: 'workspace' | 'discovered';
  source_agents?: string[];
  last_active_at?: string | null;
}

export interface NativeSessionSummary {
  native_session_id: string;
  agent: string;
  title: string;
  created_at: string;
  updated_at: string;
  message_count: number;
}

export interface NativeSessionMessage {
  role: 'user' | 'agent';
  text: string;
  at: string;
}

export interface NativeSessionMessagesResult {
  agent: string;
  native_session_id: string;
  messages: NativeSessionMessage[];
  total: number;
  has_more: boolean;
}

export interface RemoteProjectList {
  projects: RemoteProject[];
  count: number;
  runnable_count: number;
  agents: RemoteAgent[];
  available_agents: string[];
  device_name: string;
  platform: string | null;
}

export interface RemoteSessionTurn {
  role: 'user' | 'agent';
  text: string;
  at: string;
  run_id: string | null;
  status: string | null;
}

export interface RemoteSessionSummary {
  session_id: string;
  project_id: string;
  agent: string;
  title: string;
  created_at: string;
  updated_at: string;
  turn_count: number;
  last_run_id: string | null;
}

export interface RemoteRun {
  run_id: string;
  workspace_id: string;
  agent: string;
  status: string;
  created_at: string;
  started_at: string | null;
  finished_at: string | null;
  exit_code: number | null;
  error_code: string | null;
  cancel_requested: boolean;
  timed_out: boolean;
  approval_id: string | null;
  approval_decision: string | null;
  risk_hits: string[];
  prompt_preview: string;
  changed_count: number;
  duration_seconds: number | null;
}

export interface RemoteSessionDetail extends RemoteSessionSummary {
  turns: RemoteSessionTurn[];
  last_run: RemoteRun | null;
}

/**
 * One line of a run's event log.
 *
 * ``type`` is ``stdout`` / ``stderr`` / ``status`` / ``progress`` / ``exit`` /
 * ``approval_required`` / ``gap`` / ``heartbeat``. The phone renders ``stdout``
 * as the agent's words and the rest as progress; it never infers success from
 * any of them (the daemon's ``wait()``-derived ``exit`` event owns that).
 */
export interface RemoteRunEvent {
  seq: number;
  at: string;
  type: string;
  data: Record<string, unknown>;
}

export interface RemoteRunDetail extends RemoteRun {
  events: RemoteRunEvent[];
}

export interface RemoteMessageResult {
  session_id: string;
  project_id: string;
  agent: string;
  accepted: boolean;
  turn_count: number;
  supports_resume?: boolean;
  native_session_id?: string | null;
}

export interface RemoteRunResult {
  session_id: string;
  project_id: string;
  agent: string;
  supports_resume: boolean;
  run: RemoteRun;
}

// ------------------------------------------------------------------- helpers
type JsonRecord = Record<string, unknown>;

function asRecord(value: unknown): JsonRecord | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as JsonRecord)
    : null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function asInt(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? Math.trunc(value) : null;
}

function mapAgent(raw: unknown): RemoteAgent | null {
  const row = asRecord(raw);
  if (row === null) return null;
  const name = asText(row.name);
  if (name === null) return null;
  return {
    name,
    label: asText(row.label) ?? name,
    available: row.available === true,
    version: asText(row.version),
    status: asText(row.status) ?? (row.available === true ? 'ready' : 'unavailable'),
    reason: asText(row.reason),
    supports_resume: row.supports_resume === true,
  };
}

function mapAgents(value: unknown): RemoteAgent[] {
  return Array.isArray(value)
    ? value.map(mapAgent).filter((item): item is RemoteAgent => item !== null)
    : [];
}

function asStringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value.filter((item): item is string => typeof item === 'string' && item.length > 0)
    : [];
}

export function mapProject(raw: unknown): RemoteProject | null {
  const row = asRecord(raw);
  if (row === null) return null;
  const projectId = asText(row.project_id);
  if (projectId === null) return null;
  const git = asRecord(row.git);
  return {
    project_id: projectId,
    name: asText(row.name) ?? projectId,
    path: asText(row.path) ?? '',
    status: row.status === 'unavailable' ? 'unavailable' : 'ok',
    reason: asText(row.reason) ?? undefined,
    default_agent: asText(row.default_agent),
    agents: mapAgents(row.agents),
    available_agents: asStringList(row.available_agents),
    runnable: row.runnable === true,
    locked: row.locked === true,
    git:
      git === null
        ? null
        : {
            branch: asText(git.branch) ?? '',
            dirty_count: asInt(git.dirty_count) ?? 0,
          },
    last_session_id: asText(row.last_session_id),
    source: row.source === 'discovered' ? 'discovered' : 'workspace',
    source_agents: asStringList(row.source_agents),
    last_active_at: asText(row.last_active_at),
  };
}

export function mapSessionSummary(raw: unknown): RemoteSessionSummary | null {
  const row = asRecord(raw);
  if (row === null) return null;
  const sessionId = asText(row.session_id);
  if (sessionId === null) return null;
  return {
    session_id: sessionId,
    project_id: asText(row.project_id) ?? '',
    agent: asText(row.agent) ?? '',
    title: asText(row.title) ?? '',
    created_at: asText(row.created_at) ?? '',
    updated_at: asText(row.updated_at) ?? '',
    turn_count: asInt(row.turn_count) ?? 0,
    last_run_id: asText(row.last_run_id),
  };
}

export function mapTurn(raw: unknown): RemoteSessionTurn | null {
  const row = asRecord(raw);
  if (row === null) return null;
  const text = asText(row.text);
  if (text === null) return null;
  return {
    role: row.role === 'agent' ? 'agent' : 'user',
    text,
    at: asText(row.at) ?? '',
    run_id: asText(row.run_id),
    status: asText(row.status),
  };
}

export function mapRun(raw: unknown): RemoteRun | null {
  const row = asRecord(raw);
  if (row === null) return null;
  const runId = asText(row.run_id);
  if (runId === null) return null;
  return {
    run_id: runId,
    workspace_id: asText(row.workspace_id) ?? '',
    agent: asText(row.agent) ?? '',
    status: asText(row.status) ?? 'queued',
    created_at: asText(row.created_at) ?? '',
    started_at: asText(row.started_at),
    finished_at: asText(row.finished_at),
    exit_code: asInt(row.exit_code),
    error_code: asText(row.error_code),
    cancel_requested: row.cancel_requested === true,
    timed_out: row.timed_out === true,
    approval_id: asText(row.approval_id),
    approval_decision: asText(row.approval_decision),
    risk_hits: asStringList(row.risk_hits),
    prompt_preview: asText(row.prompt_preview) ?? '',
    changed_count: asInt(row.changed_count) ?? 0,
    duration_seconds:
      typeof row.duration_seconds === 'number' && Number.isFinite(row.duration_seconds)
        ? row.duration_seconds
        : null,
  };
}

export function mapRunEvents(raw: unknown): RemoteRunEvent[] {
  if (!Array.isArray(raw)) return [];
  const events: RemoteRunEvent[] = [];
  for (const item of raw) {
    const row = asRecord(item);
    if (row === null) continue;
    const seq = asInt(row.seq);
    const type = asText(row.type);
    if (seq === null || type === null) continue;
    const data = asRecord(row.data);
    events.push({
      seq,
      at: asText(row.at) ?? '',
      type,
      data: data === null ? {} : data,
    });
  }
  return events.sort((left, right) => left.seq - right.seq);
}

// -------------------------------------------------------------------- client

export interface RemoteAgentClientOptions {
  link: Pick<DesktopLink, 'baseUrl' | 'deviceToken'>;
  fetchImpl?: RemoteAgentFetch;
  timeoutMs?: number;
}

/**
 * 一个已经配对过的电脑端。
 *
 * 不复用 `PcBridgeClient`：那个客户端说 PC-BRIDGE-01 的老协议（workspace/runs），
 * 而这里的会话、审批、续接语义都是 V2 的。两套协议混在一个类里，改一处就会
 * 悄悄影响另一条路径。
 */
export class RemoteAgentClient {
  private readonly baseUrl: string;
  private readonly token: string;
  private readonly fetchImpl: RemoteAgentFetch;
  private readonly timeoutMs: number;

  constructor(options: RemoteAgentClientOptions) {
    this.baseUrl = options.link.baseUrl.trim().replace(/\/+$/, '');
    this.token = options.link.deviceToken.trim();
    this.fetchImpl = options.fetchImpl ?? ((url, init) => fetch(url, init));
    this.timeoutMs = options.timeoutMs ?? REMOTE_TIMEOUT_MS;
  }

  private async request<T>(
    path: string,
    init: {
      method?: string;
      body?: unknown;
      query?: Record<string, string | number | boolean | undefined>;
      timeoutMs?: number;
    } = {},
  ): Promise<T> {
    if (this.baseUrl.length === 0) throw remoteError('not_configured');
    if (this.token.length === 0) throw remoteError('unauthorized');

    const url = new URL(`${this.baseUrl}${REMOTE_API_PREFIX}${path}`);
    for (const [key, value] of Object.entries(init.query ?? {})) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    const controller = new AbortController();
    const timeout = init.timeoutMs ?? this.timeoutMs;
    const timer = setTimeout(() => controller.abort(), timeout);
    let response: Response;
    try {
      response = await this.fetchImpl(url.toString(), {
        method: init.method ?? 'GET',
        headers: {
          Accept: 'application/json',
          'Content-Type': 'application/json',
          // The token travels in a header, never in the URL: query strings end up in
          // proxy logs and in the daemon's own access log.
          Authorization: `Bearer ${this.token}`,
        },
        ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        signal: controller.signal,
      });
    } catch (error) {
      const aborted = error instanceof Error && error.name === 'AbortError';
      throw remoteError(aborted ? 'timeout' : 'unreachable');
    } finally {
      clearTimeout(timer);
    }

    if (!response.ok) {
      // Read the daemon's error code when it sent one: it distinguishes
      // "workspace busy" from "project gone", which the status alone cannot.
      let code: string | null = null;
      try {
        const payload = asRecord(await response.json());
        code = asText(asRecord(payload?.error)?.code);
      } catch {
        code = null;
      }
      throw remoteError(resolveErrorCode(response.status, code), response.status);
    }

    if (response.status === 204) return undefined as T;
    try {
      return (await response.json()) as T;
    } catch {
      throw remoteError('invalid_response', response.status);
    }
  }

  /** 可达性 + 身份确认。返回电脑端设备名，界面上用来确认连的是哪台机器。 */
  async health(): Promise<{ device_name: string; platform: string | null; version: string }> {
    const payload = await this.request<JsonRecord>('/health');
    return {
      device_name: asText(payload.device_name) ?? '',
      platform: asText(payload.platform),
      version: asText(payload.version) ?? '',
    };
  }

  async listProjects(refresh = false): Promise<RemoteProjectList> {
    const payload = await this.request<JsonRecord>('/bridge/projects', {
      query: { refresh: refresh ? 'true' : undefined },
    });
    const projects = Array.isArray(payload.projects)
      ? payload.projects.map(mapProject).filter((item): item is RemoteProject => item !== null)
      : [];
    return {
      projects,
      count: asInt(payload.count) ?? projects.length,
      runnable_count: asInt(payload.runnable_count) ?? projects.filter((item) => item.runnable).length,
      agents: mapAgents(payload.agents),
      available_agents: asStringList(payload.available_agents),
      device_name: asText(payload.device_name) ?? '',
      platform: asText(payload.platform),
    };
  }

  async listSessions(projectId?: string, limit = 20): Promise<RemoteSessionSummary[]> {
    const payload = await this.request<JsonRecord>('/bridge/sessions', {
      query: { project_id: projectId, limit },
    });
    return Array.isArray(payload.sessions)
      ? payload.sessions
          .map(mapSessionSummary)
          .filter((item): item is RemoteSessionSummary => item !== null)
      : [];
  }

  async getSession(sessionId: string): Promise<RemoteSessionDetail | null> {
    let payload: JsonRecord;
    try {
      payload = await this.request<JsonRecord>(`/bridge/sessions/${encodeURIComponent(sessionId)}`);
    } catch (error) {
      // A session the daemon pruned is a normal outcome (the store is bounded), not a
      // failure the user should see as an error banner.
      if (error instanceof RemoteError && error.code === 'not_found') return null;
      throw error;
    }
    const summary = mapSessionSummary(payload);
    if (summary === null) throw remoteError('invalid_response');
    const turns = Array.isArray(payload.turns)
      ? payload.turns.map(mapTurn).filter((item): item is RemoteSessionTurn => item !== null)
      : [];
    return { ...summary, turns, last_run: mapRun(payload.last_run) };
  }

  /**
   * 追加一条用户消息。
   *
   * 故意不在这里起进程：断网重发时，重试只会在会话里多一条一样的话（可见、
   * 可删），而不是多起一个 Agent 进程（不可见、占写锁、烧配额）。
   */
  async listNativeSessions(projectId: string, limit = 30): Promise<NativeSessionSummary[]> {
    const payload = await this.request<JsonRecord>(
      `/bridge/projects/${encodeURIComponent(projectId)}/native-sessions`,
      { query: { limit } },
    );
    if (!Array.isArray(payload.sessions)) return [];
    const out: NativeSessionSummary[] = [];
    for (const raw of payload.sessions) {
      const row = asRecord(raw);
      if (!row) continue;
      const id = asText(row.native_session_id);
      const agent = asText(row.agent);
      if (!id || !agent) continue;
      out.push({
        native_session_id: id,
        agent,
        title: asText(row.title) ?? '历史会话',
        created_at: asText(row.created_at) ?? '',
        updated_at: asText(row.updated_at) ?? '',
        message_count: asInt(row.message_count) ?? 0,
      });
    }
    return out;
  }

  async getNativeSessionMessages(
    agent: string,
    sessionId: string,
    limit = 50,
  ): Promise<NativeSessionMessagesResult> {
    const payload = await this.request<JsonRecord>(
      `/bridge/native-sessions/${encodeURIComponent(agent)}/${encodeURIComponent(sessionId)}/messages`,
      { query: { limit } },
    );
    const messages: NativeSessionMessage[] = Array.isArray(payload.messages)
      ? payload.messages
          .map((raw) => {
            const row = asRecord(raw);
            if (!row) return null;
            const text = asText(row.text);
            if (!text) return null;
            return {
              role: (row.role === 'agent' ? 'agent' : 'user') as 'user' | 'agent',
              text,
              at: asText(row.at) ?? '',
            };
          })
          .filter((item): item is NativeSessionMessage => item !== null)
      : [];
    return {
      agent: asText(payload.agent) ?? agent,
      native_session_id: asText(payload.native_session_id) ?? sessionId,
      messages,
      total: asInt(payload.total) ?? messages.length,
      has_more: payload.has_more === true,
    };
  }

  async sendMessage(
    projectId: string,
    body: { message: string; sessionId?: string; agent?: string; nativeSessionId?: string },
  ): Promise<RemoteMessageResult> {
    const payload = await this.request<JsonRecord>(
      `/bridge/projects/${encodeURIComponent(projectId)}/messages`,
      {
        method: 'POST',
        body: {
          message: body.message,
          ...(body.sessionId === undefined ? {} : { session_id: body.sessionId }),
          ...(body.agent === undefined ? {} : { agent: body.agent }),
          ...(body.nativeSessionId === undefined ? {} : { native_session_id: body.nativeSessionId }),
        },
      },
    );
    const sessionId = asText(payload.session_id);
    if (sessionId === null) throw remoteError('invalid_response');
    return {
      session_id: sessionId,
      project_id: asText(payload.project_id) ?? projectId,
      agent: asText(payload.agent) ?? '',
      accepted: payload.accepted === true,
      turn_count: asInt(payload.turn_count) ?? 0,
      supports_resume: typeof payload.supports_resume === 'boolean' ? payload.supports_resume : undefined,
      native_session_id: asText(payload.native_session_id),
    };
  }

  /**
   * 执行会话里最新的一条用户消息。
   *
   * `require_approval` 默认开启：手机上误触一个「帮我删掉旧分支」不该立刻起进程。
   * 真正执行前，风险检查与人工确认都在服务端完成。
   */
  async runSession(
    sessionId: string,
    body: {
      model?: string;
      timeoutSeconds?: number;
      requireApproval?: boolean;
      nativeSessionId?: string;
    } = {},
  ): Promise<RemoteRunResult> {
    const payload = await this.request<JsonRecord>(
      `/bridge/sessions/${encodeURIComponent(sessionId)}/runs`,
      {
        method: 'POST',
        timeoutMs: REMOTE_RUN_TIMEOUT_MS,
        body: {
          ...(body.model === undefined ? {} : { model: body.model }),
          ...(body.timeoutSeconds === undefined ? {} : { timeout_seconds: body.timeoutSeconds }),
          ...(body.nativeSessionId === undefined ? {} : { native_session_id: body.nativeSessionId }),
          require_approval: body.requireApproval ?? true,
        },
      },
    );
    const run = mapRun(payload.run);
    const sessionIdOut = asText(payload.session_id);
    if (run === null || sessionIdOut === null) throw remoteError('invalid_response');
    return {
      session_id: sessionIdOut,
      project_id: asText(payload.project_id) ?? '',
      agent: asText(payload.agent) ?? '',
      supports_resume: payload.supports_resume === true,
      run,
    };
  }

  async getRun(runId: string): Promise<RemoteRun | null> {
    try {
      return mapRun(await this.request<JsonRecord>(`/bridge/runs/${encodeURIComponent(runId)}`));
    } catch (error) {
      if (error instanceof RemoteError && error.code === 'not_found') return null;
      throw error;
    }
  }

  /**
   * Run snapshot **with** its event log.
   *
   * This is the phone's streaming substitute: Expo Go cannot hold an SSE stream
   * across a Wi-Fi sleep, and the daemon already buffers the run's events for
   * late subscribers, so polling this endpoint yields the same lines in order.
   */
  async getRunDetail(runId: string): Promise<RemoteRunDetail | null> {
    let payload: JsonRecord;
    try {
      payload = await this.request<JsonRecord>(`/bridge/runs/${encodeURIComponent(runId)}`);
    } catch (error) {
      if (error instanceof RemoteError && error.code === 'not_found') return null;
      throw error;
    }
    const run = mapRun(payload);
    if (run === null) throw remoteError('invalid_response');
    return { ...run, events: mapRunEvents(payload.events) };
  }

  async approve(
    runId: string,
    approvalId: string,
    decision: 'approve' | 'reject',
    reason?: string,
  ): Promise<RemoteRun | null> {
    const payload = await this.request<JsonRecord>(
      `/bridge/runs/${encodeURIComponent(runId)}/approve`,
      {
        method: 'POST',
        body: {
          approval_id: approvalId,
          decision,
          ...(reason === undefined ? {} : { reason }),
        },
      },
    );
    return mapRun(payload);
  }

  async cancelRun(runId: string): Promise<RemoteRun | null> {
    const payload = await this.request<JsonRecord>(
      `/bridge/runs/${encodeURIComponent(runId)}/cancel`,
      { method: 'POST' },
    );
    return mapRun(payload);
  }

  async deleteSession(sessionId: string): Promise<void> {
    await this.request<unknown>(`/bridge/sessions/${encodeURIComponent(sessionId)}`, {
      method: 'DELETE',
    });
  }
}

/** 终态判断：与服务端 `ACTIVE_STATES` 互补。 */
export const REMOTE_TERMINAL_STATUSES = ['completed', 'failed', 'cancelled'] as const;

export function isActiveRun(status: string | null | undefined): boolean {
  return status === 'queued' || status === 'running' || status === 'awaiting_approval';
}

export function isTerminalRun(status: string | null | undefined): boolean {
  return (
    status === 'completed' || status === 'failed' || status === 'cancelled'
  );
}
