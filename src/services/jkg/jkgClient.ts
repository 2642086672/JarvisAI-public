import { redact } from '@/utils/redact';
import type {
  JkgDirection,
  JkgEdge,
  JkgEdgeListParams,
  JkgNode,
  JkgNodeDetail,
  JkgNeighbor,
  JkgNeighborParams,
  JkgNodeListParams,
  JkgOverview,
  JkgPage,
  JkgPageMeta,
  JkgPredicate,
  JkgSensitivity,
  JkgInitCreateParams,
  JkgInitFailure,
  JkgInitFailurePage,
  JkgInitFailureParams,
  JkgInitPreview,
  JkgInitProgress,
  JkgInitRunParams,
  JkgInitTask,
  JkgInitTaskListParams,
  JkgInitTaskPage,
  JkgSource,
  JkgState,
  JkgStatus,
} from '@/types/jkg';

/**
 * JKG 只读 HTTP 客户端（JKG-INT-03）。
 *
 * 边界与 `jmrClient` 一致：
 * - 只访问真实 `/api/v1/jkg/*`，只用 JME 的 baseUrl / timeout / X-API-Token；
 * - 只有 HTTP 2xx 且响应结构合法才返回成功，绝不伪造节点、关系或统计；
 * - 401/403/404/409/422/5xx/超时/网络异常统一映射为 JkgClientError；
 * - **503 必须区分「功能关闭」与「表结构未就绪」**：两者都是 503，但补救办法
 *   不同（前者要运维开启开关，后者要跑独立安装器），所以读服务端 `error.code`
 *   映射为 `disabled` / `schema_not_ready` 并保留 `serverCode`；
 * - Token 只作为请求头在发送瞬间拼装，不进入日志、错误信息或实例状态。
 *
 * 图谱数据本身只读：没有任何「创建节点 / 编辑关系」入口。唯一的写操作是历史建图
 * 任务（JKG-INT-05，`/init/*`），全部经服务端的任务接口，客户端不直接写表。
 */

export type JkgClientErrorCode =
  | 'unauthorized'
  | 'forbidden'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'server'
  | 'timeout'
  | 'network'
  | 'missing_token'
  | 'invalid_url'
  | 'disabled'
  | 'schema_not_ready';

export class JkgClientError extends Error {
  constructor(
    message: string,
    readonly code: JkgClientErrorCode,
    readonly status: number | null = null,
    /** 服务端错误体中的稳定错误码（例如 jkg_schema_not_ready）。 */
    readonly serverCode: string | null = null,
    /** 表结构未就绪时服务端报告的缺失表名。 */
    readonly missingTables: readonly string[] = [],
  ) {
    super(message);
    this.name = 'JkgClientError';
  }
}

export interface JkgDesktopOverview {
  enabled: boolean;
  state: JkgState;
  status: string;
  nodeCount: number;
  edgeCount: number;
  memoryCount: number;
  activeMemoryCount: number;
  sourceCount: number;
  entityCounts: Record<'PERSON' | 'PROJECT' | 'EVENT', number>;
  updatedAt: string | null;
}

export interface JkgClientConfig {
  baseUrl: string;
  timeoutMs: number;
  /** 测试注入；默认全局 fetch。 */
  fetchImpl?: (url: string, init?: RequestInit) => Promise<Response>;
}

const ENTITY_TYPES = ['PERSON', 'PROJECT', 'EVENT'] as const;
const NODE_STATUSES = ['ACTIVE', 'INVALID'] as const;
const PREDICATES = ['WORKS_ON', 'ATTENDS', 'BELONGS_TO', 'KNOWS'] as const;
const DIRECTIONS = ['outgoing', 'incoming', 'both'] as const;
const STATES = ['disabled', 'schema_not_ready', 'ready'] as const;
const SENSITIVITIES = ['PUBLIC', 'SENSITIVE', 'CREDENTIAL'] as const;
const INIT_TASK_STATUSES = [
  'PENDING',
  'RUNNING',
  'PAUSED',
  'COMPLETED',
  'FAILED',
  'CANCELLED',
] as const;
const INIT_TASK_MODES = ['full', 'retry'] as const;
const INIT_PHASES = ['scanning', 'finalizing', 'retrying', 'completed'] as const;

interface JkgRequestOptions {
  method?: 'GET' | 'POST';
  /** 以 JSON 发送；缺省时不带 body。 */
  body?: unknown;
  /** 鉴权头格式：旧 JME 用 X-API-Token，V2 桌面端用 Bearer 设备令牌。 */
  authScheme?: 'api-token' | 'bearer';
}

function normalizeBaseUrl(baseUrl: string): string {
  const trimmed = baseUrl.trim().replace(/\/+$/, '');
  if (trimmed.length === 0) {
    throw new JkgClientError('JME 服务地址未配置。', 'invalid_url');
  }
  if (!/^https?:\/\//i.test(trimmed)) {
    throw new JkgClientError('JME 服务地址必须是 http(s) URL。', 'invalid_url');
  }
  return trimmed;
}

function requireToken(token: string | null): string {
  if (token === null || token.trim().length === 0) {
    throw new JkgClientError('未配置 JME API Token。', 'missing_token');
  }
  return token.trim();
}

/**
 * 拼装 query string。每个键和值都过 `encodeURIComponent`，中文搜索词与
 * 含空格/斜杠的 id 都不会破坏 URL 结构。
 *
 * 用 `encodeURIComponent` 而不是 `URLSearchParams`：后者的 toString() 把空格
 * 变成 `+`，而 FastAPI 的查询解析对 `+` 的处理依赖上下文，显式的 %20 更确定。
 */
function buildQuery(params: readonly (readonly [string, string])[]): string {
  const parts: string[] = [];
  for (const [key, value] of params) {
    if (value.length === 0) {
      continue;
    }
    parts.push(`${encodeURIComponent(key)}=${encodeURIComponent(value)}`);
  }
  return parts.length === 0 ? '' : `?${parts.join('&')}`;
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

function readBoolean(value: unknown, fallback = false): boolean {
  return typeof value === 'boolean' ? value : fallback;
}

/**
 * 读 `total`：`null` 是合法且有意义的取值（扫描被截断），不能当解析失败。
 * 与 `readNumber` 的区别就在这里：非数字或负数仍然报错，`null`/缺失则返回 null。
 */
function readNullableCount(value: unknown, label: string): number | null {
  if (value === null || value === undefined) {
    return null;
  }
  const number = readNumber(value);
  if (number === null || number < 0) {
    throw new JkgClientError(`JKG 响应缺少合法的 ${label}。`, 'validation');
  }
  return Math.trunc(number);
}

function readCount(value: unknown, label: string): number {
  const number = readNullableCount(value, label);
  if (number === null) {
    throw new JkgClientError(`JKG 响应缺少合法的 ${label}。`, 'validation');
  }
  return number;
}

function readRequiredString(
  row: Record<string, unknown>,
  key: string,
  label: string,
): string {
  const value = readString(row[key]);
  if (value === null) {
    throw new JkgClientError(`JKG 响应缺少合法的 ${label}。`, 'validation');
  }
  return value;
}

function readStringArray(value: unknown): string[] {
  if (!Array.isArray(value)) {
    return [];
  }
  return value.filter(
    (item): item is string => typeof item === 'string' && item.length > 0,
  );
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

function readMetadata(value: unknown): Record<string, unknown> | null {
  return recordOrNull(value);
}

function readState(value: unknown): JkgState {
  if (STATES.includes(value as JkgState)) {
    return value as JkgState;
  }
  throw new JkgClientError('JKG 返回了未知的功能状态。', 'validation');
}

function readSensitivity(value: unknown): JkgSensitivity {
  if (SENSITIVITIES.includes(value as JkgSensitivity)) {
    return value as JkgSensitivity;
  }
  // 未知敏感级一律按最严格处理，而不是假装 PUBLIC。
  return 'CREDENTIAL';
}

function readDirection(value: unknown): JkgDirection {
  if (DIRECTIONS.includes(value as JkgDirection)) {
    return value as JkgDirection;
  }
  throw new JkgClientError('JKG 返回了未知的关系方向。', 'validation');
}

function readSources(value: unknown): JkgSource[] {
  return readRecordArray(value).map((row) => ({
    sourceId: readRequiredString(row, 'source_id', 'source_id'),
    edgeId: readRequiredString(row, 'edge_id', 'edge_id'),
    memoryId: readRequiredString(row, 'memory_id', 'memory_id'),
    memoryStatus: readString(row.memory_status),
    createdAt: readString(row.created_at),
    invalidatedAt: readString(row.invalidated_at),
    invalidationReason: readString(row.invalidation_reason),
    isValid: readBoolean(row.is_valid),
  }));
}

function mapNode(row: Record<string, unknown>): JkgNode {
  return {
    nodeId: readRequiredString(row, 'node_id', 'node_id'),
    entityType: readRequiredString(row, 'entity_type', 'entity_type'),
    // 脱敏后服务端会把 name 换成占位符，那仍然是非空字符串，所以这里可以照读。
    name: readRequiredString(row, 'name', 'name'),
    displayName: readString(row.display_name) ?? '',
    canonicalName: readString(row.canonical_name) ?? '',
    normalizedKey: readString(row.normalized_key) ?? '',
    sourceMemoryId: readString(row.source_memory_id) ?? '',
    status: readString(row.status) ?? '',
    generation: readCount(row.generation, 'generation'),
    metadata: readMetadata(row.metadata),
    createdAt: readString(row.created_at),
    updatedAt: readString(row.updated_at),
    sourceMemoryStatus: readString(row.source_memory_status),
    sourceMemoryValid: readBoolean(row.source_memory_valid),
    sensitivity: readSensitivity(row.sensitivity),
    nameRedacted: readBoolean(row.name_redacted),
    metadataRedacted: readBoolean(row.metadata_redacted),
  };
}

function mapEdge(row: Record<string, unknown>): JkgEdge {
  return {
    edgeId: readRequiredString(row, 'edge_id', 'edge_id'),
    predicate: readRequiredString(row, 'predicate', 'predicate'),
    relationType: readString(row.relation_type) ?? '',
    subjectId: readRequiredString(row, 'subject_id', 'subject_id'),
    objectId: readRequiredString(row, 'object_id', 'object_id'),
    status: readString(row.status) ?? '',
    generation: readCount(row.generation, 'generation'),
    confidence: readNumber(row.confidence) ?? 0,
    metadata: readMetadata(row.metadata),
    recordedAt: readString(row.recorded_at),
    updatedAt: readString(row.updated_at),
    sourceCount: readCount(row.source_count, 'source_count'),
    validSourceCount: readCount(row.valid_source_count, 'valid_source_count'),
    isValid: readBoolean(row.is_valid),
    sensitivity: readSensitivity(row.sensitivity),
    metadataRedacted: readBoolean(row.metadata_redacted),
    sources: readSources(row.sources),
  };
}

function mapNodeItem(value: unknown): JkgNode {
  const row = recordOrNull(value);
  if (row === null) {
    throw new JkgClientError('JKG 节点列表包含非法条目。', 'validation');
  }
  return mapNode(row);
}

function mapEdgeItem(value: unknown): JkgEdge {
  const row = recordOrNull(value);
  if (row === null) {
    throw new JkgClientError('JKG 关系列表包含非法条目。', 'validation');
  }
  return mapEdge(row);
}

function mapPageMeta(payload: Record<string, unknown>): JkgPageMeta {
  const metaRow = recordOrNull(payload.meta);
  if (metaRow === null) {
    throw new JkgClientError('JKG 响应缺少 meta。', 'validation');
  }
  return {
    page: Math.max(1, readCount(metaRow.page, 'page')),
    pageSize: Math.max(1, readCount(metaRow.page_size, 'page_size')),
    // 关键：total 可以是 null，代表"扫描被截断，真实总数未知"。
    total: readNullableCount(metaRow.total, 'total'),
    totalPages: readNullableCount(metaRow.total_pages, 'total_pages'),
    truncated: readBoolean(metaRow.truncated),
    scanned: readNullableCount(metaRow.scanned, 'scanned'),
    candidateTotal: readNullableCount(metaRow.candidate_total, 'candidate_total'),
  };
}

function mapPage<T>(
  payload: Record<string, unknown>,
  mapItem: (value: unknown) => T,
): JkgPage<T> {
  const data = payload.data;
  if (!Array.isArray(data)) {
    throw new JkgClientError('JKG 列表响应缺少 data。', 'validation');
  }
  return { data: data.map(mapItem), meta: mapPageMeta(payload) };
}

function mapStatus(payload: Record<string, unknown>): JkgStatus {
  return {
    enabled: readBoolean(payload.enabled),
    enabledSource: readString(payload.enabled_source) ?? '',
    state: readState(payload.state),
    usable: readBoolean(payload.usable),
    schemaReady: readBoolean(payload.schema_ready),
    // 缺失表名是「schema 未就绪」状态下唯一可执行的线索，必须完整读出。
    missingTables: readStringArray(payload.missing_tables),
    presentTables: readStringArray(payload.present_tables),
    schemaVersionExpected: readCount(
      payload.schema_version_expected,
      'schema_version_expected',
    ),
    pageSize: readCount(payload.page_size, 'page_size'),
    maxPageSize: readCount(payload.max_page_size, 'max_page_size'),
    maxScan: readCount(payload.max_scan, 'max_scan'),
  };
}

function mapOverview(payload: Record<string, unknown>): JkgOverview {
  const counts = recordOrNull(payload.counts);
  if (counts === null) {
    throw new JkgClientError('JKG 概览响应缺少 counts。', 'validation');
  }
  return {
    counts: {
      nodes: readCount(counts.nodes, 'counts.nodes'),
      edges: readCount(counts.edges, 'counts.edges'),
      sources: readCount(counts.sources, 'counts.sources'),
      invalidatedSources: readCount(
        counts.invalidated_sources,
        'counts.invalidated_sources',
      ),
    },
    scannedEdges: readCount(payload.scanned_edges, 'scanned_edges'),
    validEdges: readCount(payload.valid_edges, 'valid_edges'),
    invalidEdges: readCount(payload.invalid_edges, 'invalid_edges'),
    truncated: readBoolean(payload.truncated),
    orphanEdges: readRecordArray(payload.orphan_edges).map((row) => ({
      nodeId: readString(row.edge_id) ?? '',
      predicate: readString(row.predicate) ?? '',
      subjectId: readString(row.subject_id) ?? '',
      objectId: readString(row.object_id) ?? '',
      sourceCount: readCount(row.source_count, 'source_count'),
    })),
  };
}

/** 从 `data` 信封里取出对象载荷。详情类端点都有这一层。 */
function unwrapData(payload: Record<string, unknown>): Record<string, unknown> {
  const data = recordOrNull(payload.data);
  if (data === null) {
    throw new JkgClientError('JKG 响应缺少 data。', 'validation');
  }
  return data;
}

function mapNodeDetail(payload: Record<string, unknown>): JkgNodeDetail {
  const row = recordOrNull(payload.node);
  if (row === null) {
    throw new JkgClientError('JKG 节点详情缺少 node。', 'validation');
  }
  const sources = readRecordArray(payload.sources).map((source) => ({
    memoryId: readRequiredString(source, 'memory_id', 'memory_id'),
    memoryStatus: readString(source.memory_status),
    isValid: readBoolean(source.is_valid),
  }));
  return {
    node: mapNode(row),
    outgoingEdges: readRecordArray(payload.outgoing_edges).map(mapEdge),
    incomingEdges: readRecordArray(payload.incoming_edges).map(mapEdge),
    sources,
    edgeTotal: readNullableCount(payload.edge_total, 'edge_total'),
    edgesTruncated: readBoolean(payload.edges_truncated),
  };
}

function mapNeighbor(value: unknown): JkgNeighbor {
  const row = recordOrNull(value);
  if (row === null) {
    throw new JkgClientError('JKG 邻居列表包含非法条目。', 'validation');
  }
  const node = recordOrNull(row.node);
  const edge = recordOrNull(row.edge);
  if (node === null || edge === null) {
    throw new JkgClientError('JKG 邻居条目缺少 node 或 edge。', 'validation');
  }
  const direction = readDirection(row.direction);
  if (direction === 'both') {
    // 服务端为每个邻居明确标注出/入方向；both 在这里是无意义的取值。
    throw new JkgClientError('JKG 邻居条目返回了非法方向。', 'validation');
  }
  return { node: mapNode(node), edge: mapEdge(edge), direction };
}

/**
 * 把 Client 已经持有的 token 从任何将要展示的文本里剔除。
 *
 * 服务端偶尔会把请求上下文回显进错误消息；token 只在请求头里，本就不该
 * 出现在消息里。这里做一次显式擦除，而不是指望上游文案永远干净。
 */
function scrubToken(text: string, token: string): string {
  if (token.length === 0) {
    return text;
  }
  return text.split(token).join('[REDACTED]');
}

/** 把 503 的两种业务原因和其它 5xx 区分开。 */
function statusToError(
  status: number,
  bodyText: string,
  token: string,
): JkgClientError {
  let message = `HTTP ${status}`;
  let serverCode: string | null = null;
  let missingTables: string[] = [];
  try {
    const parsed = JSON.parse(bodyText) as Record<string, unknown>;
    const error = parsed.error;
    if (typeof error === 'object' && error !== null) {
      const record = error as Record<string, unknown>;
      if (typeof record.code === 'string' && record.code.length > 0) {
        serverCode = record.code;
      }
      if (typeof record.message === 'string' && record.message.length > 0) {
        message = record.message;
      }
      const details = recordOrNull(record.details);
      if (details !== null) {
        missingTables = readStringArray(details.missing);
      }
    } else if (typeof error === 'string' && error.length > 0) {
      message = error;
    } else if (typeof parsed.detail === 'string' && parsed.detail.length > 0) {
      message = parsed.detail;
    }
  } catch {
    // 非 JSON 错误体：保留 HTTP 状态描述。
  }
  const safeMessage = scrubToken(redact(message).slice(0, 300), token);

  if (status === 401) {
    return new JkgClientError(
      'JKG 鉴权失败，请检查 API Token。',
      'unauthorized',
      status,
      serverCode,
    );
  }
  if (status === 403) {
    return new JkgClientError(
      serverCode === null ? 'JKG 拒绝访问。' : `JKG 拒绝访问（${serverCode}）。`,
      'forbidden',
      status,
      serverCode,
    );
  }
  if (status === 404) {
    return new JkgClientError('JKG 资源不存在。', 'not_found', status, serverCode);
  }
  if (status === 409) {
    return new JkgClientError(
      safeMessage === `HTTP ${status}` ? 'JKG 状态冲突。' : safeMessage,
      'conflict',
      status,
      serverCode,
    );
  }
  if (status === 400 || status === 422) {
    return new JkgClientError(safeMessage, 'validation', status, serverCode);
  }
  if (status === 503) {
    if (serverCode === 'jkg_disabled') {
      return new JkgClientError(
        '知识图谱未启用：服务端开关处于关闭状态。',
        'disabled',
        status,
        serverCode,
      );
    }
    if (serverCode === 'jkg_schema_not_ready') {
      return new JkgClientError(
        '知识图谱表结构尚未安装。',
        'schema_not_ready',
        status,
        serverCode,
        missingTables,
      );
    }
    return new JkgClientError(safeMessage, 'server', status, serverCode);
  }
  return new JkgClientError(safeMessage, 'server', status, serverCode);
}

export class JkgClient {
  private readonly baseUrl: string;
  private readonly timeoutMs: number;
  private readonly fetchImpl: (url: string, init?: RequestInit) => Promise<Response>;

  constructor(config: JkgClientConfig) {
    this.baseUrl = normalizeBaseUrl(config.baseUrl);
    this.timeoutMs = Math.max(500, config.timeoutMs);
    this.fetchImpl = config.fetchImpl ?? ((url, init) => globalThis.fetch(url, init));
  }

  async getStatus(token: string): Promise<JkgStatus> {
    const response = await this.request(token, '/api/v1/jkg/status');
    return mapStatus(await this.readJson(response));
  }

  async getOverview(token: string): Promise<JkgOverview> {
    const response = await this.request(token, '/api/v1/jkg/overview');
    return mapOverview(await this.readJson(response));
  }

  /** V2 桌面端内嵌 JME 的只读 JKG 概览接口（Tier 2，设备 Bearer 令牌可达）。 */
  async getDesktopOverview(token: string): Promise<JkgDesktopOverview> {
    const response = await this.request(token, '/api/v1/jme/jkg/overview', {
      authScheme: 'bearer',
    });
    const payload = await this.readJson(response);
    const entities = recordOrNull(payload.entity_counts);
    const rawState = readString(payload.state);
    const state: JkgState =
      rawState !== null && STATES.includes(rawState as JkgState)
        ? (rawState as JkgState)
        : 'ready';
    return {
      enabled: readBoolean(payload.enabled, true),
      state,
      status: readString(payload.status) ?? 'not_extracted',
      nodeCount: readCountOrZero(payload.node_count),
      edgeCount: readCountOrZero(payload.edge_count),
      memoryCount: readCountOrZero(payload.memory_count),
      activeMemoryCount: readCountOrZero(payload.active_memory_count),
      sourceCount: readCountOrZero(payload.source_count),
      entityCounts: {
        PERSON: readCountOrZero(entities?.PERSON),
        PROJECT: readCountOrZero(entities?.PROJECT),
        EVENT: readCountOrZero(entities?.EVENT),
      },
      updatedAt: readString(payload.updated_at),
    };
  }

  async listNodes(token: string, params: JkgNodeListParams = {}): Promise<JkgPage<JkgNode>> {
    const query: [string, string][] = [
      ['page', String(Math.max(1, params.page ?? 1))],
      ['page_size', String(clampPageSize(params.pageSize))],
    ];
    if (params.entityType !== undefined) {
      if (!ENTITY_TYPES.includes(params.entityType)) {
        throw new JkgClientError('JKG 实体类型取值非法。', 'validation');
      }
      query.push(['entity_type', params.entityType]);
    }
    if (params.q !== undefined && params.q.trim().length > 0) {
      query.push(['q', params.q.trim()]);
    }
    // STAGE2-P1-CLOSURE-01 (P1-03): the backend keeps its "nodes are never
    // hidden" default, so the caller must ask for ACTIVE explicitly to keep
    // soft-invalidated stale nodes out of the panel.
    if (params.status !== undefined) {
      if (!NODE_STATUSES.includes(params.status)) {
        throw new JkgClientError('JKG 节点状态取值非法。', 'validation');
      }
      query.push(['status', params.status]);
    }
    const response = await this.request(token, `/api/v1/jkg/nodes${buildQuery(query)}`);
    return mapPage(await this.readJson(response), mapNodeItem);
  }

  async getNode(token: string, nodeId: string): Promise<JkgNodeDetail> {
    const id = requireResourceId(nodeId, '节点');
    const response = await this.request(
      token,
      `/api/v1/jkg/nodes/${encodeURIComponent(id)}`,
    );
    return mapNodeDetail(unwrapData(await this.readJson(response)));
  }

  async listNeighbors(
    token: string,
    nodeId: string,
    params: JkgNeighborParams = {},
  ): Promise<JkgPage<JkgNeighbor>> {
    const id = requireResourceId(nodeId, '节点');
    const query: [string, string][] = [
      ['page', String(Math.max(1, params.page ?? 1))],
      ['page_size', String(clampPageSize(params.pageSize))],
    ];
    if (params.direction !== undefined) {
      if (!DIRECTIONS.includes(params.direction)) {
        throw new JkgClientError('JKG 关系方向取值非法。', 'validation');
      }
      query.push(['direction', params.direction]);
    }
    if (params.predicate !== undefined) {
      query.push(['predicate', requirePredicate(params.predicate)]);
    }
    if (params.validOnly !== undefined) {
      query.push(['valid_only', params.validOnly ? 'true' : 'false']);
    }
    const response = await this.request(
      token,
      `/api/v1/jkg/nodes/${encodeURIComponent(id)}/neighbors${buildQuery(query)}`,
    );
    return mapPage(await this.readJson(response), mapNeighbor);
  }

  async listEdges(token: string, params: JkgEdgeListParams = {}): Promise<JkgPage<JkgEdge>> {
    const query: [string, string][] = [
      ['page', String(Math.max(1, params.page ?? 1))],
      ['page_size', String(clampPageSize(params.pageSize))],
    ];
    if (params.nodeId !== undefined && params.nodeId.trim().length > 0) {
      query.push(['node_id', params.nodeId.trim()]);
    }
    if (params.predicate !== undefined) {
      query.push(['predicate', requirePredicate(params.predicate)]);
    }
    if (params.direction !== undefined) {
      if (!DIRECTIONS.includes(params.direction)) {
        throw new JkgClientError('JKG 关系方向取值非法。', 'validation');
      }
      query.push(['direction', params.direction]);
    }
    if (params.validOnly !== undefined) {
      query.push(['valid_only', params.validOnly ? 'true' : 'false']);
    }
    const response = await this.request(token, `/api/v1/jkg/edges${buildQuery(query)}`);
    return mapPage(await this.readJson(response), mapEdgeItem);
  }

  async getEdge(token: string, edgeId: string): Promise<JkgEdge> {
    const id = requireResourceId(edgeId, '关系');
    const response = await this.request(
      token,
      `/api/v1/jkg/edges/${encodeURIComponent(id)}`,
    );
    const payload = await this.readJson(response);
    return mapEdge(unwrapData(payload));
  }

  async getInitPreview(token: string): Promise<JkgInitPreview> {
    const response = await this.request(token, '/api/v1/jkg/init/preview');
    return mapInitPreview(await this.readJson(response));
  }

  async createInitTask(
    token: string,
    params: JkgInitCreateParams = {},
  ): Promise<JkgInitTask> {
    const response = await this.request(token, '/api/v1/jkg/init/tasks', {
      method: 'POST',
      body: { batch_size: clampInt(params.batchSize, 1, 100, 20), mode: 'full' },
    });
    return mapInitTask(await this.readJson(response));
  }

  async listInitTasks(
    token: string,
    params: JkgInitTaskListParams = {},
  ): Promise<JkgInitTaskPage> {
    const query: [string, string][] = [];
    if (params.status !== undefined) {
      if (!INIT_TASK_STATUSES.includes(params.status)) {
        throw new JkgClientError('JKG 建图任务状态取值非法。', 'validation');
      }
      query.push(['status', params.status]);
    }
    query.push(
      ['limit', String(clampInt(params.limit, 1, 100, 20))],
      ['offset', String(clampInt(params.offset, 0, Number.MAX_SAFE_INTEGER, 0))],
    );
    const response = await this.request(
      token,
      `/api/v1/jkg/init/tasks${buildQuery(query)}`,
    );
    return mapInitTaskPage(await this.readJson(response));
  }

  async runInitTask(
    token: string,
    taskId: string,
    params: JkgInitRunParams = {},
  ): Promise<JkgInitTask> {
    const id = requireResourceId(taskId, '建图任务');
    const maxBatches = clampInt(params.maxBatches, 1, 20, 1);
    const response = await this.request(
      token,
      `${initTaskPath(id)}/run${buildQuery([['max_batches', String(maxBatches)]])}`,
      { method: 'POST' },
    );
    return mapInitTask(await this.readJson(response));
  }

  pauseInitTask(token: string, taskId: string): Promise<JkgInitTask> {
    return this.postInitTaskAction(token, taskId, 'pause');
  }

  resumeInitTask(token: string, taskId: string): Promise<JkgInitTask> {
    return this.postInitTaskAction(token, taskId, 'resume');
  }

  cancelInitTask(token: string, taskId: string): Promise<JkgInitTask> {
    return this.postInitTaskAction(token, taskId, 'cancel');
  }

  retryInitTask(token: string, taskId: string): Promise<JkgInitTask> {
    return this.postInitTaskAction(token, taskId, 'retry');
  }

  /** 为失败项新建一个重试任务（服务端返回 201）。 */
  retryFailedInitTask(token: string, taskId: string): Promise<JkgInitTask> {
    return this.postInitTaskAction(token, taskId, 'retry-failed');
  }

  async getInitFailures(
    token: string,
    taskId: string,
    params: JkgInitFailureParams = {},
  ): Promise<JkgInitFailurePage> {
    const id = requireResourceId(taskId, '建图任务');
    const query: [string, string][] = [
      ['limit', String(clampInt(params.limit, 1, 100, 100))],
      ['offset', String(clampInt(params.offset, 0, Number.MAX_SAFE_INTEGER, 0))],
    ];
    const response = await this.request(
      token,
      `${initTaskPath(id)}/failures${buildQuery(query)}`,
    );
    return mapInitFailurePage(await this.readJson(response));
  }

  private async postInitTaskAction(
    token: string,
    taskId: string,
    action: 'pause' | 'resume' | 'cancel' | 'retry' | 'retry-failed',
  ): Promise<JkgInitTask> {
    const id = requireResourceId(taskId, '建图任务');
    const response = await this.request(token, `${initTaskPath(id)}/${action}`, {
      method: 'POST',
    });
    return mapInitTask(await this.readJson(response));
  }

  /**
   * 统一请求。Token 只在发送瞬间进入请求头；错误路径不引用 headers，
   * 因此 token 不可能出现在错误信息里。
   */
  private async request(
    token: string,
    path: string,
    options: JkgRequestOptions = {},
  ): Promise<Response> {
    const validToken = requireToken(token);
    const url = `${this.baseUrl}${path}`;
    const controller = new AbortController();
    let timedOut = false;
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, this.timeoutMs);
    try {
      const headers: Record<string, string> = {
        Accept: 'application/json',
      };
      if (options.authScheme === 'bearer') {
        headers.Authorization = `Bearer ${validToken}`;
      } else {
        headers['X-API-Token'] = validToken;
      }
      if (options.body !== undefined) {
        headers['Content-Type'] = 'application/json';
      }
      const response = await this.fetchImpl(url, {
        method: options.method ?? 'GET',
        headers,
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: controller.signal,
      });
      if (!response.ok) {
        const bodyText = await response.text().catch(() => '');
        throw statusToError(response.status, bodyText, validToken);
      }
      return response;
    } catch (error) {
      if (error instanceof JkgClientError) {
        throw error;
      }
      if (timedOut || (error instanceof Error && error.name === 'TimeoutError')) {
        throw new JkgClientError(`JKG 请求超时（${this.timeoutMs}ms）。`, 'timeout');
      }
      if (error instanceof Error && error.name === 'AbortError') {
        throw new JkgClientError('JKG 请求已取消。', 'network');
      }
      const message = error instanceof Error ? error.message : '网络请求失败。';
      throw new JkgClientError(redact(message).slice(0, 300), 'network');
    } finally {
      clearTimeout(timer);
    }
  }

  private async readJson(response: Response): Promise<Record<string, unknown>> {
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      throw new JkgClientError(
        'JKG 返回了无法解析的响应。',
        'validation',
        response.status,
      );
    }
    const record = recordOrNull(payload);
    if (record === null) {
      throw new JkgClientError(
        'JKG 返回了非对象响应。',
        'validation',
        response.status,
      );
    }
    return record;
  }
}

/** 把数值钳制到 [min, max]；缺失或非有限数用 fallback。 */
function clampInt(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value)) {
    return fallback;
  }
  return Math.max(min, Math.min(max, Math.trunc(value)));
}

function initTaskPath(id: string): string {
  return `/api/v1/jkg/init/tasks/${encodeURIComponent(id)}`;
}

/** 进度计数：缺失或非法一律按 0，脏数据不应让进度界面崩溃。 */
function readCountOrZero(value: unknown): number {
  const number = readNumber(value);
  return number === null || number < 0 ? 0 : Math.trunc(number);
}

function readEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
  label: string,
): T {
  if (typeof value === 'string' && (allowed as readonly string[]).includes(value)) {
    return value as T;
  }
  throw new JkgClientError(`JKG 返回了未知的${label}。`, 'validation');
}

function readOptionalEnum<T extends string>(
  value: unknown,
  allowed: readonly T[],
): T | null {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T)
    : null;
}

function mapInitPreview(payload: Record<string, unknown>): JkgInitPreview {
  const graph = recordOrNull(payload.graph);
  if (graph === null) {
    throw new JkgClientError('JKG 建图预览缺少 graph。', 'validation');
  }
  return {
    eligibleMemories: readCount(payload.eligible_memories, 'eligible_memories'),
    snapshotAt: readString(payload.snapshot_at) ?? '',
    graph: {
      nodes: readCount(graph.nodes, 'graph.nodes'),
      edges: readCount(graph.edges, 'graph.edges'),
      sources: readCount(graph.sources, 'graph.sources'),
    },
    rulesVersion: readString(payload.rules_version) ?? '',
    supportedEntityTypes: readStringArray(payload.supported_entity_types),
    supportedRelations: readStringArray(payload.supported_relations),
    attributesSupported: readBoolean(payload.attributes_supported),
    p1Available: readBoolean(payload.p1_available),
    notes: readStringArray(payload.notes),
  };
}

function mapInitProgress(value: unknown): JkgInitProgress {
  const row: Record<string, unknown> = recordOrNull(value) ?? {};
  return {
    total: readCountOrZero(row.total),
    scanned: readCountOrZero(row.scanned),
    processed: readCountOrZero(row.processed),
    skipped: readCountOrZero(row.skipped),
    governanceRejected: readCountOrZero(row.governance_rejected),
    failed: readCountOrZero(row.failed),
    nodesAdded: readCountOrZero(row.nodes_added),
    edgesAdded: readCountOrZero(row.edges_added),
    sourcesAdded: readCountOrZero(row.sources_added),
    nodesMatched: readCountOrZero(row.nodes_matched),
    percent: Math.min(100, readCountOrZero(row.percent)),
    phase: readOptionalEnum(row.phase, INIT_PHASES),
  };
}

function mapInitFailure(row: Record<string, unknown>): JkgInitFailure {
  return {
    memoryId: readString(row.memory_id) ?? '',
    errorType: readString(row.error_type) ?? '',
    errorCode: readString(row.error_code) ?? '',
  };
}

function mapInitTask(value: unknown): JkgInitTask {
  const row = recordOrNull(value);
  if (row === null) {
    throw new JkgClientError('JKG 建图任务响应非法。', 'validation');
  }
  return {
    taskId: readRequiredString(row, 'task_id', 'task_id'),
    taskType: readString(row.task_type) ?? '',
    status: readEnum(row.status, INIT_TASK_STATUSES, '建图任务状态'),
    createdAt: readString(row.created_at),
    updatedAt: readString(row.updated_at),
    startedAt: readString(row.started_at),
    finishedAt: readString(row.finished_at),
    mode: readEnum(row.mode, INIT_TASK_MODES, '建图模式'),
    batchSize: Math.max(1, readCountOrZero(row.batch_size)),
    progress: mapInitProgress(row.progress),
    failures: readRecordArray(row.failures).map(mapInitFailure),
    failedTotal: readCountOrZero(row.failed_total),
    retryCount: readCountOrZero(row.retry_count),
    sourceTaskId: readString(row.source_task_id) ?? '',
    errorCode: readString(row.error_code) ?? '',
  };
}

function mapInitTaskPage(payload: Record<string, unknown>): JkgInitTaskPage {
  const data = payload.data;
  if (!Array.isArray(data)) {
    throw new JkgClientError('JKG 建图任务列表缺少 data。', 'validation');
  }
  return {
    data: data.map((item) => mapInitTask(item)),
    total: readCount(payload.total, 'total'),
    limit: readCount(payload.limit, 'limit'),
    offset: readCount(payload.offset, 'offset'),
  };
}

function mapInitFailurePage(payload: Record<string, unknown>): JkgInitFailurePage {
  return {
    taskId: readRequiredString(payload, 'task_id', 'task_id'),
    failedTotal: readCount(payload.failed_total, 'failed_total'),
    failures: readRecordArray(payload.failures).map(mapInitFailure),
    limit: readCount(payload.limit, 'limit'),
    offset: readCount(payload.offset, 'offset'),
  };
}

function clampPageSize(pageSize: number | undefined): number {
  const value = pageSize ?? 20;
  return Math.max(1, Math.min(100, Math.trunc(value)));
}

function requirePredicate(predicate: JkgPredicate): string {
  if (!PREDICATES.includes(predicate)) {
    throw new JkgClientError('JKG 关系类型取值非法。', 'validation');
  }
  return predicate;
}

function requireResourceId(id: string, label: string): string {
  const trimmed = id.trim();
  if (trimmed.length === 0) {
    throw new JkgClientError(`缺少要查询的${label} ID。`, 'validation');
  }
  return trimmed;
}
