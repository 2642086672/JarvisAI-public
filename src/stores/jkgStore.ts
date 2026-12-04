import { create } from 'zustand';
import type {
  JkgEdge,
  JkgEdgeListParams,
  JkgEntityType,
  JkgInitFailure,
  JkgInitPreview,
  JkgInitTask,
  JkgNode,
  JkgNodeDetail,
  JkgNodeStatus,
  JkgOverview,
  JkgPageMeta,
  JkgStatus,
} from '@/types/jkg';
import {
  JkgClient,
  JkgClientError,
  type JkgDesktopOverview,
} from '@/services/jkg/jkgClient';
import { initializeJmeRuntime } from '@/services/jme/jmeProvider';
import { getDesktopLinkStore } from '@/services/security/apiKeyStore';
import { logger } from '@/utils/logger';

/**
 * JKG 只读面板的数据源（JKG-INT-03）。
 *
 * 三条硬规则：
 *
 * 1. **可用性优先。** `refreshStatus()` 先读 `/status`。只要 `state` 不是
 *    `ready`，就不再发任何数据请求，并把 `overview` / `nodes` / `edges` 清空。
 *    否则「功能已关闭」的界面上会残留上一次的统计，用户会当成当前事实。
 * 2. **`total` 可以是 null。** 有效边扫描被截断时服务端返回 `total: null`。
 *    store 原样保留成 `nodeTotal` / `edgeTotal` 的 `null`，由 UI 决定怎么显示
 *    「未知」，绝不在这里用 `items.length` 补齐。
 * 3. **并发只认最新的。** 每个 action 有一个递增的请求号；响应回来时若请求号
 *    已过期就整份丢弃。快速切页 / 改搜索词时，先发的慢响应不会覆盖后发的快响应。
 */

export type JkgPhase = 'idle' | 'disabled' | 'schema_not_ready' | 'ready' | 'error';

export interface JkgLoadNodesOptions {
  page?: number;
  pageSize?: number;
  entityType?: JkgEntityType;
  q?: string;
  /**
   * STAGE2-P1-CLOSURE-01 (P1-03)：默认只取 ACTIVE。后端 `/nodes` 保留
   * 「节点永不隐藏」契约（不传 status 即返回全部），因此面板必须显式
   * 要求 ACTIVE，软失效的陈旧 v1 节点才不会出现在用户视野里。
   * 显式传 'INVALID' 仍可查看已失效节点。
   */
  status?: JkgNodeStatus;
}

export interface JkgLoadEdgesOptions {
  page?: number;
  pageSize?: number;
  nodeId?: string;
}

/**
 * 概览页用的只读汇总（UI-POLISH-02）。全部来自服务端 ACTIVE 过滤后的 meta.total；
 * 服务端截断时为 null，绝不当作 0。
 */
export interface JkgGraphSummary {
  activeNodes: number | null;
  activeEdges: number | null;
  entityCounts: Record<'PERSON' | 'PROJECT' | 'EVENT', number | null>;
}

type JkgStore = {
  status: JkgStatus | null;
  overview: JkgOverview | null;
  desktopOverview: JkgDesktopOverview | null;
  desktopBaseUrl: string | null;
  offline: boolean;
  nodes: readonly JkgNode[];
  nodeTotal: number | null;
  nodeMeta: JkgPageMeta | null;
  edges: readonly JkgEdge[];
  edgeTotal: number | null;
  edgeMeta: JkgPageMeta | null;
  selectedNode: JkgNodeDetail | null;

  loading: boolean;
  detailLoading: boolean;
  error: string | null;
  phase: JkgPhase;

  /** 当前节点列表的查询条件，供「重试」复现同一次请求。 */
  nodeQuery: Required<Pick<JkgLoadNodesOptions, 'page' | 'pageSize' | 'status'>> &
    Pick<JkgLoadNodesOptions, 'entityType' | 'q'>;
  /** 当前关系列表的查询条件。 */
  edgeQuery: Required<Pick<JkgLoadEdgesOptions, 'page' | 'pageSize'>> &
    Pick<JkgLoadEdgesOptions, 'nodeId'>;

  /* 历史建图（JKG-INT-05）。与图谱数据互不影响：建图失败只写 initError。 */
  initPreview: JkgInitPreview | null;
  initTasks: readonly JkgInitTask[];
  /** 当前（或最近一次）建图任务。 */
  initTask: JkgInitTask | null;
  initFailures: readonly JkgInitFailure[];
  /** 预览或任务列表读取中。 */
  initLoading: boolean;
  /** 任务处于 RUNNING：由最近一次 run / 操作的响应决定。 */
  initRunning: boolean;
  initError: string | null;

  summary: JkgGraphSummary | null;
  summaryLoading: boolean;
  summaryError: string | null;

  refreshStatus: () => Promise<void>;
  loadOverview: () => Promise<void>;
  loadSummary: () => Promise<void>;
  loadNodes: (options?: JkgLoadNodesOptions) => Promise<void>;
  loadEdges: (options?: JkgLoadEdgesOptions) => Promise<void>;
  selectNode: (nodeId: string) => Promise<void>;
  loadInitPreview: () => Promise<void>;
  loadInitTasks: (options?: { limit?: number }) => Promise<void>;
  createInitTask: (batchSize?: number) => Promise<JkgInitTask | null>;
  runInitTask: (taskId: string) => Promise<JkgInitTask | null>;
  pauseInitTask: (taskId: string) => Promise<JkgInitTask | null>;
  resumeInitTask: (taskId: string) => Promise<JkgInitTask | null>;
  cancelInitTask: (taskId: string) => Promise<JkgInitTask | null>;
  retryInitTask: (taskId: string) => Promise<JkgInitTask | null>;
  retryFailedInitTask: (taskId: string) => Promise<JkgInitTask | null>;
  loadInitFailures: (taskId: string) => Promise<void>;
  clearError: () => void;
  reset: () => void;
};

const INITIAL_QUERY = {
  nodeQuery: { page: 1, pageSize: 20, status: 'ACTIVE' } as const,
  edgeQuery: { page: 1, pageSize: 20 } as const,
};

const INITIAL_DATA = {
  status: null as JkgStatus | null,
  overview: null as JkgOverview | null,
  desktopOverview: null as JkgDesktopOverview | null,
  desktopBaseUrl: null as string | null,
  offline: false,
  nodes: [] as readonly JkgNode[],
  nodeTotal: null as number | null,
  nodeMeta: null as JkgPageMeta | null,
  edges: [] as readonly JkgEdge[],
  edgeTotal: null as number | null,
  edgeMeta: null as JkgPageMeta | null,
  selectedNode: null as JkgNodeDetail | null,
  loading: false,
  detailLoading: false,
  error: null as string | null,
  phase: 'idle' as JkgPhase,
  nodeQuery: { ...INITIAL_QUERY.nodeQuery },
  edgeQuery: { ...INITIAL_QUERY.edgeQuery },
  initPreview: null as JkgInitPreview | null,
  initTasks: [] as readonly JkgInitTask[],
  initTask: null as JkgInitTask | null,
  initFailures: [] as readonly JkgInitFailure[],
  initLoading: false,
  initRunning: false,
  initError: null as string | null,
  summary: null as JkgGraphSummary | null,
  summaryLoading: false,
  summaryError: null as string | null,
};

/**
 * 历史建图的请求纪元（JKG-INT-05）。`reset()` 递增它，使在途的建图响应失效，
 * 避免重置后又冒出旧任务。它独立于上面的数据请求号：建图动作之间互不丢弃。
 */
let initEpoch = 0;

type InitOutcome<T> = { ok: true; value: T } | { ok: false; error: string };

/**
 * 建图请求的统一入口：只负责连接与翻译错误，不改 store。
 *
 * 失败只返回文案，由调用方写入 `initError`。绝不设置 `phase = 'error'`：
 * 一次建图失败不能把整个图谱面板替换成错误页。
 */
async function callInit<T>(
  request: (client: JkgClient, token: string) => Promise<T>,
): Promise<InitOutcome<T>> {
  try {
    const { client, token } = await connect();
    return { ok: true, value: await request(client, token) };
  } catch (error) {
    logger.warn('JKG init request failed');
    return { ok: false, error: describeInitError(error) };
  }
}

/** 建图专属的服务端错误码优先，其余交给通用翻译。 */
function describeInitError(error: unknown): string {
  if (error instanceof JkgClientError) {
    switch (error.serverCode) {
      case 'p1_schema_missing':
        return 'P1 任务表未安装，暂不能建图。';
      case 'jkg_init_task_not_found':
        return '建图任务不存在，可能已被清理。';
      case 'jkg_init_invalid_state':
        return '建图任务当前状态不允许该操作，请刷新后重试。';
      case 'jkg_init_conflict':
        return '建图任务冲突，可能已有任务在运行，请刷新后重试。';
    }
  }
  return describeError(error);
}

/** 写操作：成功则以服务端返回的任务为准更新 `initTask`。 */
async function mutateInitTask(
  set: (partial: Partial<JkgStore>) => void,
  request: (client: JkgClient, token: string) => Promise<JkgInitTask>,
): Promise<JkgInitTask | null> {
  const epoch = initEpoch;
  const outcome = await callInit(request);
  if (epoch !== initEpoch) {
    return null;
  }
  if (!outcome.ok) {
    set({ initError: outcome.error });
    return null;
  }
  set({
    initTask: outcome.value,
    initRunning: outcome.value.status === 'RUNNING',
    initError: null,
  });
  return outcome.value;
}

class JkgRuntimeConfigError extends Error {
  constructor(
    readonly phase: 'disabled',
    message: string,
  ) {
    super(message);
    this.name = 'JkgRuntimeConfigError';
  }
}

/**
 * 请求序号。放在模块作用域而不是 store 里：它们是实现细节，不该出现在
 * 组件订阅的状态中，也不该被 `set` 覆盖。
 */
let statusRequest = 0;
let overviewRequest = 0;
let nodesRequest = 0;
let edgesRequest = 0;
let detailRequest = 0;
let summaryRequest = 0;

async function connect(): Promise<{ client: JkgClient; token: string }> {
  const runtime = await initializeJmeRuntime();
  const settings = await runtime.getSettings();
  if (!settings.enabled) {
    // JME 本身没启用：JKG 是它的子模块，不可能可用。
    throw new JkgRuntimeConfigError(
      'disabled',
      'JME 未启用，请在设置中开启后再查看知识图谱。',
    );
  }
  const token = await runtime.tokenStore.readJmeToken();
  if (token === null) {
    throw new JkgClientError('缺少 JME API Token，请先在设置中填写。', 'missing_token');
  }
  return {
    client: new JkgClient({
      baseUrl: settings.baseUrl,
      timeoutMs: settings.timeoutMs,
    }),
    token,
  };
}

/** 把任意异常翻译成用户能读懂的中文文案，绝不透出堆栈或 token。 */
function describeError(error: unknown): string {
  if (error instanceof JkgRuntimeConfigError) {
    return error.message;
  }
  if (error instanceof JkgClientError) {
    switch (error.code) {
      case 'disabled':
        return '知识图谱未启用：需要运维在服务端开启后再查看。';
      case 'schema_not_ready':
        return '知识图谱表结构尚未安装：需要使用独立安装器完成安装。';
      case 'unauthorized':
        return 'JKG 鉴权失败，请在设置中检查 JME API Token。';
      case 'forbidden':
        return 'JKG 后端拒绝访问。';
      case 'not_found':
        return '目标节点或关系不存在，可能已被移除。';
      case 'conflict':
        return 'JKG 状态冲突，请刷新后重试。';
      case 'validation':
        return 'JKG 请求参数或服务端响应格式不合法。';
      case 'timeout':
        return 'JKG 请求超时，请稍后重试。';
      case 'network':
        return '桌面端暂不可达，请确认电脑端服务运行中。';
      case 'missing_token':
        return '缺少 JME API Token，请先在设置中填写。';
      case 'invalid_url':
        return 'JME 服务地址无效，请在设置中检查。';
      case 'server':
        return error.status === null
          ? 'JKG 后端返回错误，请稍后重试。'
          : `JKG 后端返回错误（HTTP ${error.status}），请稍后重试。`;
      default:
        return '读取知识图谱失败，请稍后重试。';
    }
  }
  return '读取知识图谱失败，请稍后重试。';
}

/**
 * 关闭 / 未装表时把数据清空。
 *
 * 不用 `...INITIAL_DATA`：那会连查询条件一起重置，用户回来时看到的页码
 * 与自己刚才选的不一致。只清「会冒充当前事实」的那部分。
 */
function clearedData(): Partial<JkgStore> {
  return {
    overview: null,
    desktopOverview: null,
    nodes: [],
    nodeTotal: null,
    nodeMeta: null,
    edges: [],
    edgeTotal: null,
    edgeMeta: null,
    selectedNode: null,
    detailLoading: false,
    summary: null,
    summaryError: null,
  };
}

export const useJkgStore = create<JkgStore>((set, get) => ({
  ...INITIAL_DATA,

  refreshStatus: async () => {
    const requestId = ++statusRequest;
    // 状态刷新也使一切在途的数据请求过期：读到新的 state 之前，
    // 任何基于旧状态的响应都不该再落地。
    overviewRequest += 1;
    nodesRequest += 1;
    edgesRequest += 1;
    detailRequest += 1;
    set({ loading: true, error: null, offline: false });
    try {
      const link = await getDesktopLinkStore()
        .then((store) => store.readLink())
        .catch(() => null);
      if (requestId !== statusRequest) {
        return;
      }
      if (link === null) {
        set({
          status: null,
          desktopBaseUrl: null,
          offline: true,
          phase: 'idle',
          loading: false,
          error: null,
          ...clearedData(),
        });
        return;
      }
      const client = new JkgClient({
        baseUrl: link.baseUrl,
        timeoutMs: 8000,
      });
      const desktopOverview = await client.getDesktopOverview(link.deviceToken);
      if (requestId !== statusRequest) {
        return;
      }
      if (!desktopOverview.enabled || desktopOverview.state !== 'ready') {
        const nextPhase: JkgPhase =
          desktopOverview.state === 'schema_not_ready'
            ? 'schema_not_ready'
            : 'disabled';
        set({
          status: {
            enabled: desktopOverview.enabled,
            enabledSource: 'desktop_embedded',
            usable: false,
            schemaReady: desktopOverview.state !== 'schema_not_ready',
            missingTables: [],
            presentTables: [],
            schemaVersionExpected: 1,
            pageSize: 20,
            maxPageSize: 100,
            maxScan: 1000,
            state: desktopOverview.state,
          },
          desktopBaseUrl: link.baseUrl,
          offline: false,
          phase: nextPhase,
          loading: false,
          error: null,
          ...clearedData(),
        });
        return;
      }
      set({
        status: {
          enabled: true,
          enabledSource: 'desktop_embedded',
          usable: true,
          schemaReady: true,
          missingTables: [],
          presentTables: [],
          schemaVersionExpected: 1,
          pageSize: 20,
          maxPageSize: 100,
          maxScan: 1000,
          state: 'ready',
        },
        desktopOverview,
        desktopBaseUrl: link.baseUrl,
        offline: false,
        overview: {
          counts: {
            nodes: desktopOverview.nodeCount,
            edges: desktopOverview.edgeCount,
            sources: desktopOverview.sourceCount,
            invalidatedSources: 0,
          },
          validEdges: desktopOverview.edgeCount,
          invalidEdges: 0,
          scannedEdges: desktopOverview.edgeCount,
          truncated: false,
          orphanEdges: [],
        },
        summary: {
          activeNodes: desktopOverview.nodeCount,
          activeEdges: desktopOverview.edgeCount,
          entityCounts: desktopOverview.entityCounts,
        },
        phase: 'ready',
        loading: false,
        error: null,
      });
    } catch (error) {
      if (requestId !== statusRequest) {
        return;
      }
      logger.warn('JKG desktop overview load failed');
      if (
        error instanceof JkgClientError &&
        (error.code === 'network' || error.code === 'timeout')
      ) {
        set({
          status: null,
          offline: true,
          phase: 'idle',
          loading: false,
          error: null,
          ...clearedData(),
        });
        return;
      }
      const message =
        error instanceof JkgClientError &&
        (error.code === 'unauthorized' || error.code === 'forbidden')
          ? '桌面端设备令牌失效，请在设置中重新配对电脑。'
          : describeError(error);
      set({
        status: null,
        offline: false,
        phase: 'error',
        loading: false,
        error: message,
        ...clearedData(),
      });
    }
  },

  loadSummary: async () => {
    if (get().phase !== 'ready') {
      return;
    }
    const requestId = ++summaryRequest;
    set({ summaryLoading: true, summaryError: null });
    try {
      const { client, token } = await connect();
      const [nodes, edges, person, project, event] = await Promise.all([
        client.listNodes(token, { page: 1, pageSize: 1, status: 'ACTIVE' }),
        client.listEdges(token, { page: 1, pageSize: 1, validOnly: true }),
        client.listNodes(token, {
          page: 1,
          pageSize: 1,
          status: 'ACTIVE',
          entityType: 'PERSON',
        }),
        client.listNodes(token, {
          page: 1,
          pageSize: 1,
          status: 'ACTIVE',
          entityType: 'PROJECT',
        }),
        client.listNodes(token, {
          page: 1,
          pageSize: 1,
          status: 'ACTIVE',
          entityType: 'EVENT',
        }),
      ]);
      if (requestId !== summaryRequest) {
        return;
      }
      set({
        summary: {
          activeNodes: nodes.meta.total,
          activeEdges: edges.meta.total,
          entityCounts: {
            PERSON: person.meta.total,
            PROJECT: project.meta.total,
            EVENT: event.meta.total,
          },
        },
        summaryLoading: false,
      });
    } catch (error) {
      if (requestId !== summaryRequest) {
        return;
      }
      set({
        summary: null,
        summaryLoading: false,
        summaryError: describeError(error),
      });
    }
  },

  loadOverview: async () => {
    if (get().phase !== 'ready') {
      // 不在 ready 态时请求一律不发：调用方可能是「重试」按钮，
      // 真正的修复动作是 refreshStatus()。
      return;
    }
    const requestId = ++overviewRequest;
    try {
      const { client, token } = await connect();
      const overview = await client.getOverview(token);
      if (requestId !== overviewRequest) {
        return;
      }
      set({ overview, error: null });
    } catch (error) {
      if (requestId !== overviewRequest) {
        return;
      }
      logger.warn('JKG overview load failed');
      set({ overview: null, phase: 'error', error: describeError(error) });
    }
  },

  loadNodes: async (options = {}) => {
    const current = get();
    const page = Math.max(1, options.page ?? current.nodeQuery.page);
    const pageSize = Math.max(
      1,
      Math.min(100, options.pageSize ?? current.nodeQuery.pageSize),
    );
    const entityType =
      options.entityType ?? current.nodeQuery.entityType;
    const q = options.q ?? current.nodeQuery.q;
    const status = options.status ?? current.nodeQuery.status;
    const requestId = ++nodesRequest;
    set({
      nodeQuery: { page, pageSize, entityType, q, status },
      loading: true,
      error: null,
      nodes: [],
      nodeTotal: null,
      nodeMeta: null,
    });
    if (get().phase !== 'ready') {
      set({ loading: false });
      return;
    }
    try {
      const { client, token } = await connect();
      const page_ = await client.listNodes(token, { page, pageSize, entityType, q, status });
      if (requestId !== nodesRequest) {
        return;
      }
      set({
        nodes: page_.data,
        // 原样保留 null：截断时真实总数未知，不能用 data.length 冒充。
        nodeTotal: page_.meta.total,
        nodeMeta: page_.meta,
        loading: false,
        error: null,
      });
    } catch (error) {
      if (requestId !== nodesRequest) {
        return;
      }
      logger.warn('JKG node list load failed');
      set({
        nodes: [],
        nodeTotal: null,
        nodeMeta: null,
        loading: false,
        phase: 'error',
        error: describeError(error),
      });
    }
  },

  loadEdges: async (options = {}) => {
    const current = get();
    const page = Math.max(1, options.page ?? current.edgeQuery.page);
    const pageSize = Math.max(
      1,
      Math.min(100, options.pageSize ?? current.edgeQuery.pageSize),
    );
    const nodeId = options.nodeId ?? current.edgeQuery.nodeId;
    const requestId = ++edgesRequest;
    set({
      edgeQuery: { page, pageSize, nodeId },
      error: null,
      edges: [],
      edgeTotal: null,
      edgeMeta: null,
    });
    if (get().phase !== 'ready') {
      return;
    }
    try {
      const { client, token } = await connect();
      const params: JkgEdgeListParams = { page, pageSize };
      if (nodeId !== undefined) {
        params.nodeId = nodeId;
      }
      const result = await client.listEdges(token, params);
      if (requestId !== edgesRequest) {
        return;
      }
      set({
        edges: result.data,
        edgeTotal: result.meta.total,
        edgeMeta: result.meta,
        error: null,
      });
    } catch (error) {
      if (requestId !== edgesRequest) {
        return;
      }
      logger.warn('JKG edge list load failed');
      set({
        edges: [],
        edgeTotal: null,
        edgeMeta: null,
        phase: 'error',
        error: describeError(error),
      });
    }
  },

  selectNode: async (nodeId) => {
    const requestId = ++detailRequest;
    set({ detailLoading: true, error: null });
    if (get().phase !== 'ready') {
      set({ detailLoading: false });
      return;
    }
    try {
      const { client, token } = await connect();
      const detail = await client.getNode(token, nodeId);
      if (requestId !== detailRequest) {
        return;
      }
      set({ selectedNode: detail, detailLoading: false, error: null });
    } catch (error) {
      if (requestId !== detailRequest) {
        return;
      }
      logger.warn('JKG node detail load failed');
      set({
        selectedNode: null,
        detailLoading: false,
        phase: 'error',
        error: describeError(error),
      });
    }
  },

  loadInitPreview: async () => {
    const epoch = initEpoch;
    set({ initLoading: true });
    const outcome = await callInit((client, token) => client.getInitPreview(token));
    if (epoch !== initEpoch) {
      return;
    }
    set(
      outcome.ok
        ? { initPreview: outcome.value, initLoading: false, initError: null }
        : { initLoading: false, initError: outcome.error },
    );
  },

  loadInitTasks: async (options = {}) => {
    const epoch = initEpoch;
    set({ initLoading: true });
    const outcome = await callInit((client, token) =>
      client.listInitTasks(token, { limit: options.limit ?? 20 }),
    );
    if (epoch !== initEpoch) {
      return;
    }
    if (!outcome.ok) {
      set({ initLoading: false, initError: outcome.error });
      return;
    }
    // 当前任务若仍在列表里，用列表中的新版本刷新；否则保留当前任务。
    // 没有当前任务时取最新的一条（服务端按新到旧排序）。
    const current = get().initTask;
    const refreshed =
      current === null
        ? undefined
        : outcome.value.data.find((task) => task.taskId === current.taskId);
    set({
      initTasks: outcome.value.data,
      initTask: refreshed ?? current ?? outcome.value.data[0] ?? null,
      initLoading: false,
      initError: null,
    });
  },

  createInitTask: async (batchSize) => {
    const task = await mutateInitTask(set, (client, token) =>
      client.createInitTask(token, { batchSize }),
    );
    if (task !== null) {
      set({ initFailures: [] });
    }
    return task;
  },

  runInitTask: async (taskId) => {
    // 只调用一次 API（max_batches=1）。循环由调用方负责，store 不自己轮询。
    const epoch = initEpoch;
    set({ initRunning: true, initError: null });
    const outcome = await callInit((client, token) =>
      client.runInitTask(token, taskId, { maxBatches: 1 }),
    );
    if (epoch !== initEpoch) {
      return null;
    }
    if (!outcome.ok) {
      set({ initRunning: false, initError: outcome.error });
      return null;
    }
    set({
      initTask: outcome.value,
      initRunning: outcome.value.status === 'RUNNING',
      initError: null,
    });
    return outcome.value;
  },

  pauseInitTask: (taskId) =>
    mutateInitTask(set, (client, token) => client.pauseInitTask(token, taskId)),

  resumeInitTask: (taskId) =>
    mutateInitTask(set, (client, token) => client.resumeInitTask(token, taskId)),

  cancelInitTask: (taskId) =>
    mutateInitTask(set, (client, token) => client.cancelInitTask(token, taskId)),

  retryInitTask: (taskId) =>
    mutateInitTask(set, (client, token) => client.retryInitTask(token, taskId)),

  retryFailedInitTask: async (taskId) => {
    const task = await mutateInitTask(set, (client, token) =>
      client.retryFailedInitTask(token, taskId),
    );
    if (task !== null) {
      set({ initFailures: [] });
    }
    return task;
  },

  loadInitFailures: async (taskId) => {
    const epoch = initEpoch;
    const outcome = await callInit((client, token) =>
      client.getInitFailures(token, taskId, { limit: 100, offset: 0 }),
    );
    if (epoch !== initEpoch) {
      return;
    }
    // 任务已切换则丢弃：避免旧任务的失败列表冒充当前任务。
    if (get().initTask?.taskId !== taskId) {
      return;
    }
    if (!outcome.ok) {
      set({ initError: outcome.error });
      return;
    }
    set({ initFailures: outcome.value.failures });
  },

  clearError: () => {
    set({ error: null });
  },

  reset: () => {
    // 递增全部请求号，让在途响应失效，避免 reset 后又冒出旧数据。
    statusRequest += 1;
    overviewRequest += 1;
    nodesRequest += 1;
    edgesRequest += 1;
    detailRequest += 1;
    initEpoch += 1;
    set({ ...INITIAL_DATA, nodeQuery: { ...INITIAL_QUERY.nodeQuery }, edgeQuery: { ...INITIAL_QUERY.edgeQuery } });
  },
}));
