/**
 * Types for the read-only JKG surface (`/api/v1/jkg/*`).
 *
 * Two conventions matter and are easy to get wrong:
 *
 * 1. `total` is nullable. A valid-only edge scan is bounded server-side, and when
 *    it stops early the real total is *unknown*. `null` means "we stopped
 *    looking"; `0` means "there is nothing". Rendering `null` as `0`, or
 *    substituting `items.length`, would turn a partial answer into a false
 *    claim, so every paging type here keeps the distinction.
 * 2. `state` is the only trustworthy signal about availability. A 503 from a
 *    data endpoint is reported by the client as `disabled` /
 *    `schema_not_ready`, and the UI must show that — never "暂无数据".
 */

/** Availability of the graph, as reported by `GET /status`. */
export type JkgState = 'disabled' | 'schema_not_ready' | 'ready';

/** How a node or edge graded at the API exit. */
export type JkgSensitivity = 'PUBLIC' | 'SENSITIVE' | 'CREDENTIAL';

export type JkgEntityType = 'PERSON' | 'PROJECT' | 'EVENT';

/**
 * Node lifecycle status. `INVALID` covers both forgotten-source invalidation
 * and rule-evolution soft invalidation; the rows are kept, never deleted.
 */
export type JkgNodeStatus = 'ACTIVE' | 'INVALID';

export type JkgPredicate = 'WORKS_ON' | 'ATTENDS' | 'BELONGS_TO' | 'KNOWS';

export type JkgDirection = 'outgoing' | 'incoming' | 'both';

/** `GET /status` — the panel's single source of truth for availability. */
export interface JkgStatus {
  enabled: boolean;
  enabledSource: string;
  state: JkgState;
  usable: boolean;
  schemaReady: boolean;
  missingTables: string[];
  presentTables: string[];
  schemaVersionExpected: number;
  pageSize: number;
  maxPageSize: number;
  maxScan: number;
}

/** Exact `COUNT(*)` values plus a windowed validity scan. */
export interface JkgOverview {
  counts: {
    nodes: number;
    edges: number;
    sources: number;
    invalidatedSources: number;
  };
  /** Edges actually read for the validity split. */
  scannedEdges: number;
  /** Valid edges **within** `scannedEdges`, not over the whole table. */
  validEdges: number;
  /** Invalid edges **within** `scannedEdges`. */
  invalidEdges: number;
  /** True when the scan window did not cover the table. */
  truncated: boolean;
  orphanEdges: JkgOrphanEdge[];
}

export interface JkgOrphanEdge {
  nodeId: string;
  predicate: string;
  subjectId: string;
  objectId: string;
  sourceCount: number;
}

/**
 * One provenance row. Deliberately has no `content` field: the API never
 * returns memory body text, and encoding that here keeps a future caller from
 * expecting it.
 */
export interface JkgSource {
  sourceId: string;
  edgeId: string;
  memoryId: string;
  memoryStatus: string | null;
  createdAt: string | null;
  invalidatedAt: string | null;
  invalidationReason: string | null;
  isValid: boolean;
}

export interface JkgNode {
  nodeId: string;
  entityType: string;
  name: string;
  displayName: string;
  canonicalName: string;
  normalizedKey: string;
  sourceMemoryId: string;
  status: string;
  generation: number;
  metadata: Record<string, unknown> | null;
  createdAt: string | null;
  updatedAt: string | null;
  /** Current state of the memory that established this node. */
  sourceMemoryStatus: string | null;
  /** False when that memory was forgotten or is missing. */
  sourceMemoryValid: boolean;
  sensitivity: JkgSensitivity;
  nameRedacted: boolean;
  metadataRedacted: boolean;
}

export interface JkgEdge {
  edgeId: string;
  predicate: string;
  relationType: string;
  subjectId: string;
  objectId: string;
  status: string;
  generation: number;
  confidence: number;
  metadata: Record<string, unknown> | null;
  recordedAt: string | null;
  updatedAt: string | null;
  sourceCount: number;
  validSourceCount: number;
  /** False when no source is still valid — the fact lost its provenance. */
  isValid: boolean;
  sensitivity: JkgSensitivity;
  metadataRedacted: boolean;
  sources: JkgSource[];
}

/** The establishing memory of a node, reduced to non-content fields. */
export interface JkgNodeSource {
  memoryId: string;
  memoryStatus: string | null;
  isValid: boolean;
}

export interface JkgNodeDetail {
  node: JkgNode;
  outgoingEdges: JkgEdge[];
  incomingEdges: JkgEdge[];
  sources: JkgNodeSource[];
  /** `null` when the incident-edge fetch was truncated. */
  edgeTotal: number | null;
  edgesTruncated: boolean;
}

export interface JkgNeighbor {
  node: JkgNode;
  edge: JkgEdge;
  direction: 'outgoing' | 'incoming';
}

/** Paging metadata that can honestly say "unknown". */
export interface JkgPageMeta {
  page: number;
  pageSize: number;
  /** `null` when the server's scan was truncated — do not read as 0. */
  total: number | null;
  totalPages: number | null;
  truncated: boolean;
  scanned: number | null;
  candidateTotal: number | null;
}

export interface JkgPage<T> {
  data: T[];
  meta: JkgPageMeta;
}

export interface JkgNodeListParams {
  page?: number;
  pageSize?: number;
  entityType?: JkgEntityType;
  q?: string;
  /**
   * Omitted means the backend's unchanged "nodes are never hidden" contract
   * (all statuses). The panel passes `ACTIVE` explicitly so soft-invalidated
   * stale nodes stay out of the default user view.
   */
  status?: JkgNodeStatus;
}

export interface JkgEdgeListParams {
  nodeId?: string;
  predicate?: JkgPredicate;
  direction?: JkgDirection;
  validOnly?: boolean;
  page?: number;
  pageSize?: number;
}

export interface JkgNeighborParams {
  direction?: JkgDirection;
  predicate?: JkgPredicate;
  validOnly?: boolean;
  page?: number;
  pageSize?: number;
}

/* ---------------------------------------------------------------------------
 * 历史建图（JKG-INT-05，`/api/v1/jkg/init/*`）。
 *
 * 扫描与写入都在服务端完成，这里只描述客户端读取的形状。失败记录只含
 * memory_id 与错误码，永远没有记忆正文。
 * ------------------------------------------------------------------------- */

export type JkgInitTaskStatus =
  | 'PENDING'
  | 'RUNNING'
  | 'PAUSED'
  | 'COMPLETED'
  | 'FAILED'
  | 'CANCELLED';

export type JkgInitMode = 'full' | 'retry';

export type JkgInitPhase = 'scanning' | 'finalizing' | 'retrying' | 'completed';

export interface JkgInitGraphCounts {
  nodes: number;
  edges: number;
  sources: number;
}

/** `GET /init/preview`：只读预览，不写任何数据。 */
export interface JkgInitPreview {
  eligibleMemories: number;
  snapshotAt: string;
  graph: JkgInitGraphCounts;
  rulesVersion: string;
  supportedEntityTypes: string[];
  supportedRelations: string[];
  /** 为 false 时只建立实体与关系，不写入属性。 */
  attributesSupported: boolean;
  /** P1 任务表是否已安装；为 false 时创建与运行任务都不可用。 */
  p1Available: boolean;
  notes: string[];
}

export interface JkgInitProgress {
  total: number;
  scanned: number;
  processed: number;
  skipped: number;
  governanceRejected: number;
  failed: number;
  nodesAdded: number;
  edgesAdded: number;
  sourcesAdded: number;
  nodesMatched: number;
  /** 0–100，服务端已封顶。 */
  percent: number;
  phase: JkgInitPhase | null;
}

export interface JkgInitFailure {
  memoryId: string;
  errorType: string;
  errorCode: string;
}

export interface JkgInitTask {
  taskId: string;
  taskType: string;
  status: JkgInitTaskStatus;
  createdAt: string | null;
  updatedAt: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  mode: JkgInitMode;
  batchSize: number;
  progress: JkgInitProgress;
  /** 服务端最多保留 100 条；真实数量看 `failedTotal`。 */
  failures: JkgInitFailure[];
  failedTotal: number;
  retryCount: number;
  sourceTaskId: string;
  errorCode: string;
}

export interface JkgInitTaskPage {
  data: JkgInitTask[];
  total: number;
  limit: number;
  offset: number;
}

export interface JkgInitFailurePage {
  taskId: string;
  failedTotal: number;
  failures: JkgInitFailure[];
  limit: number;
  offset: number;
}

export interface JkgInitCreateParams {
  batchSize?: number;
}

export interface JkgInitTaskListParams {
  status?: JkgInitTaskStatus;
  limit?: number;
  offset?: number;
}

export interface JkgInitRunParams {
  maxBatches?: number;
}

export interface JkgInitFailureParams {
  limit?: number;
  offset?: number;
}
