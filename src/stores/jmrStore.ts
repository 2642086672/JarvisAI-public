import { create } from 'zustand';
import type {
  JmrControlResponse,
  JmrProposal,
  JmrProposalDetail,
  JmrProposalStatus,
  JmrReviewDecision,
  JmrReviewResponse,
  JmrRun,
  JmrRunAction,
  JmrStatus,
} from '@/types/jmr';
import { JmrClient, JmrClientError } from '@/services/jmr/jmrClient';
import { initializeJmeRuntime } from '@/services/jme/jmeProvider';
import { logger } from '@/utils/logger';

/**
 * JMR 提案 / 运行态的 UI 数据源（JMR-UI-01）。
 *
 * - 所有读取与审核都调用真实后端；失败时保留错误态，绝不伪造成功；
 * - 审核只提交用户明确选择 approve/reject，actor 是固定的共享身份声明
 *   `JarvisAI-iOS`，不是已验证的人类身份；
 * - 审核成功后重新读取服务端列表/详情/待审核数，不在前端抢先改状态；
 * - Token 每次从 SecureStore 读取，不进入本 store 状态。
 */

export const JMR_REVIEW_ACTOR = 'JarvisAI-iOS';

export type JmrPhase =
  | 'idle'
  | 'loading'
  | 'ready'
  | 'disabled'
  | 'missing_token'
  | 'unauthorized'
  | 'forbidden'
  | 'unavailable'
  | 'timeout'
  | 'not_found'
  | 'conflict'
  | 'validation'
  | 'failed';

export type JmrStatusFilter = JmrProposalStatus | 'ALL';

export type JmrReviewPhase = 'idle' | 'submitting' | 'success' | 'error';

export type JmrControlPhase = 'idle' | 'submitting' | 'success' | 'error';

export interface LoadProposalsOptions {
  status?: JmrStatusFilter;
  page?: number;
  pageSize?: number;
}

type JmrState = {
  statusInfo: JmrStatus | null;
  statusPhase: JmrPhase;
  statusError: string | null;
  pendingTotal: number | null;
  pendingError: string | null;

  proposals: readonly JmrProposal[];
  proposalsTotal: number;
  proposalsPage: number;
  proposalsPageSize: number;
  proposalsStatusFilter: JmrStatusFilter;
  proposalsPhase: JmrPhase;
  proposalsError: string | null;

  selectedProposalId: string | null;
  detail: JmrProposalDetail | null;
  detailPhase: JmrPhase;
  detailError: string | null;

  runs: readonly JmrRun[];
  runsPhase: JmrPhase;
  runsError: string | null;

  /** 已结束的提案，仅用于“整理历史”。 */
  historyProposals: readonly JmrProposal[];
  historyPhase: JmrPhase;
  historyError: string | null;

  reviewPhase: JmrReviewPhase;
  reviewError: string | null;
  reviewReceipt: JmrReviewResponse | null;
  reviewProposalId: string | null;

  controlPhase: JmrControlPhase;
  controlTaskId: string | null;
  controlAction: JmrRunAction | null;
  controlError: string | null;
  controlMessage: string | null;

  loadStatus: () => Promise<void>;
  loadProposals: (options?: LoadProposalsOptions) => Promise<void>;
  setProposalsStatusFilter: (filter: JmrStatusFilter) => Promise<void>;
  loadDetail: (proposalId: string) => Promise<void>;
  clearDetail: () => void;
  loadRuns: (taskIds?: readonly string[]) => Promise<void>;
  loadHistoryProposals: () => Promise<void>;
  review: (
    proposalId: string,
    decision: JmrReviewDecision,
    reason?: string,
  ) => Promise<JmrReviewResponse | null>;
  controlRun: (
    taskId: string,
    action: JmrRunAction,
    reason?: string,
  ) => Promise<boolean>;
  refresh: () => Promise<void>;
  reset: () => void;
};

class JmrRuntimeConfigError extends Error {
  constructor(
    readonly phase: 'disabled' | 'missing_token',
    message: string,
  ) {
    super(message);
    this.name = 'JmrRuntimeConfigError';
  }
}

const INITIAL_DATA = {
  statusInfo: null,
  statusPhase: 'idle' as JmrPhase,
  statusError: null,
  pendingTotal: null,
  pendingError: null,
  proposals: [] as readonly JmrProposal[],
  proposalsTotal: 0,
  proposalsPage: 1,
  proposalsPageSize: 20,
  proposalsStatusFilter: 'PENDING' as JmrStatusFilter,
  proposalsPhase: 'idle' as JmrPhase,
  proposalsError: null,
  selectedProposalId: null,
  detail: null,
  detailPhase: 'idle' as JmrPhase,
  detailError: null,
  runs: [] as readonly JmrRun[],
  runsPhase: 'idle' as JmrPhase,
  runsError: null,
  historyProposals: [] as readonly JmrProposal[],
  historyPhase: 'idle' as JmrPhase,
  historyError: null,
  reviewPhase: 'idle' as JmrReviewPhase,
  reviewError: null,
  reviewReceipt: null,
  reviewProposalId: null,
  controlPhase: 'idle' as JmrControlPhase,
  controlTaskId: null,
  controlAction: null,
  controlError: null,
  controlMessage: null,
};

function phaseForError(error: unknown): JmrPhase {
  if (error instanceof JmrRuntimeConfigError) {
    return error.phase;
  }
  if (error instanceof JmrClientError) {
    switch (error.code) {
      case 'unauthorized':
        return 'unauthorized';
      case 'forbidden':
        return 'forbidden';
      case 'not_found':
        return 'not_found';
      case 'conflict':
        return 'conflict';
      case 'validation':
        return 'validation';
      case 'timeout':
        return 'timeout';
      case 'network':
      case 'invalid_url':
        return 'unavailable';
      case 'missing_token':
        return 'missing_token';
      case 'server':
        return 'failed';
      default:
        return 'failed';
    }
  }
  return 'failed';
}

function conflictMessage(error: JmrClientError): string {
  const suffix =
    error.serverCode === null ? '' : `（${error.serverCode}）`;
  switch (error.serverCode) {
    case 'jmr_source_stale':
    case 'source_changed':
    case 'source_missing':
      return `来源记忆在提案生成后已变化，提案可能已被置为 VOID，不能审核${suffix}。`;
    case 'jmr_proposal_expired':
    case 'ttl_expired':
      return `提案已过期并被置为 VOID，不能审核${suffix}。`;
    case 'proposal_not_pending':
      return `提案已不在 PENDING 状态，不能重复审核${suffix}。`;
    case 'p1_schema_missing':
      return `JMR 后端缺少 P1 任务表，读取与审核不可用${suffix}。`;
    case 'missing_source_evidence':
    case 'missing_source_ids':
    case 'source_evidence_mismatch':
      return `提案来源证据不完整，服务端拒绝审核${suffix}。`;
    default:
      return `JMR 拒绝了本次操作${suffix}。`;
  }
}

function describeError(
  error: unknown,
  fallback: string,
): { phase: JmrPhase; message: string } {
  const phase = phaseForError(error);
  if (error instanceof JmrRuntimeConfigError) {
    return { phase, message: error.message };
  }
  if (error instanceof JmrClientError) {
    switch (error.code) {
      case 'unauthorized':
        return {
          phase,
          message: 'JMR 鉴权失败，请在设置中检查 JME API Token。',
        };
      case 'forbidden':
        return {
          phase,
          message: 'JMR 后端拒绝访问：审核需要明确的人类操作声明。',
        };
      case 'not_found':
        return {
          phase,
          message: '目标资源不存在，可能已被移除。',
        };
      case 'conflict':
        return { phase, message: conflictMessage(error) };
      case 'validation':
        return {
          phase,
          message: 'JMR 请求参数或服务端响应格式不合法。',
        };
      case 'timeout':
        return {
          phase,
          message: 'JMR 请求超时，请稍后重试。',
        };
      case 'network':
        return {
          phase,
          message: '无法连接 JMR 后端，请检查 JME 服务地址或网络。',
        };
      case 'missing_token':
        return {
          phase,
          message: '缺少 JME API Token，请先在设置中填写。',
        };
      case 'invalid_url':
        return {
          phase,
          message: 'JME 服务地址无效，请在设置中检查。',
        };
      case 'server':
        return {
          phase,
          message:
            error.status === null
              ? 'JMR 后端返回错误，请稍后重试。'
              : `JMR 后端返回错误（HTTP ${error.status}），请稍后重试。`,
        };
      default:
        return { phase, message: fallback };
    }
  }
  return { phase, message: fallback };
}

async function connect(): Promise<{ client: JmrClient; token: string }> {
  const runtime = await initializeJmeRuntime();
  const settings = await runtime.getSettings();
  if (!settings.enabled) {
    throw new JmrRuntimeConfigError(
      'disabled',
      'JME 未启用，请在设置中开启后再使用 JMR 提案。',
    );
  }
  const token = await runtime.tokenStore.readJmeToken();
  if (token === null) {
    throw new JmrRuntimeConfigError(
      'missing_token',
      '缺少 JME API Token，请先在设置中填写。',
    );
  }
  return {
    client: new JmrClient({
      baseUrl: settings.baseUrl,
      timeoutMs: settings.timeoutMs,
    }),
    token,
  };
}

function timestamp(value: string | null): number {
  if (value === null) {
    return Number.NEGATIVE_INFINITY;
  }
  const parsed = Date.parse(value);
  return Number.isNaN(parsed) ? Number.NEGATIVE_INFINITY : parsed;
}

/** 后端没有任务列表接口：从提案里按时间倒序提取 task_id，最多 5 个。 */
function deriveTaskIds(
  proposals: readonly JmrProposal[],
  detail: JmrProposalDetail | null,
): string[] {
  const ids: string[] = [];
  if (detail?.task_id !== null && detail?.task_id !== undefined) {
    ids.push(detail.task_id);
  }
  const sorted = [...proposals].sort(
    (left, right) => timestamp(right.created_at) - timestamp(left.created_at),
  );
  for (const proposal of sorted) {
    if (
      proposal.task_id !== null &&
      proposal.task_id.length > 0 &&
      !ids.includes(proposal.task_id)
    ) {
      ids.push(proposal.task_id);
    }
  }
  return ids.slice(0, 5);
}

function normalizeTaskIds(taskIds: readonly string[]): string[] {
  const ids: string[] = [];
  for (const taskId of taskIds) {
    const trimmed = taskId.trim();
    if (trimmed.length > 0 && !ids.includes(trimmed)) {
      ids.push(trimmed);
    }
  }
  return ids.slice(0, 5);
}

let statusRequest = 0;
let proposalsRequest = 0;
let detailRequest = 0;
let runsRequest = 0;
let historyRequest = 0;

export const useJmrStore = create<JmrState>((set, get) => ({
  ...INITIAL_DATA,

  loadStatus: async () => {
    const requestId = ++statusRequest;
    set({ statusPhase: 'loading', statusError: null });
    try {
      const { client, token } = await connect();
      // 待审核数量来自同一后端的真实分页 total；失败时显示“—”，不猜数字。
      const pendingPromise = client
        .listProposals(token, { status: 'PENDING', page: 1, pageSize: 1 })
        .then((page) => page.total)
        .catch(() => null);
      const statusInfo = await client.getStatus(token);
      if (requestId !== statusRequest) {
        return;
      }
      set({ statusInfo, statusPhase: 'ready', statusError: null });
      const pendingTotal = await pendingPromise;
      if (requestId !== statusRequest) {
        return;
      }
      set({
        pendingTotal,
        pendingError:
          pendingTotal === null ? '待审核数量读取失败。' : null,
      });
    } catch (error) {
      if (requestId !== statusRequest) {
        return;
      }
      const described = describeError(error, '读取 JMR 状态失败，请稍后重试。');
      logger.warn('JMR status load failed', { phase: described.phase });
      set({
        statusInfo: null,
        statusPhase: described.phase,
        statusError: described.message,
        pendingTotal: null,
        pendingError: null,
      });
    }
  },

  loadProposals: async (options = {}) => {
    const current = get();
    const filter = options.status ?? current.proposalsStatusFilter;
    const page = Math.max(
      1,
      options.page ?? (options.status === undefined ? current.proposalsPage : 1),
    );
    const pageSize = Math.max(
      1,
      Math.min(100, options.pageSize ?? current.proposalsPageSize),
    );
    const requestId = ++proposalsRequest;
    const switchingView =
      filter !== current.proposalsStatusFilter ||
      page !== current.proposalsPage ||
      pageSize !== current.proposalsPageSize;
    set({
      proposalsStatusFilter: filter,
      proposalsPage: page,
      proposalsPageSize: pageSize,
      proposalsPhase: 'loading',
      proposalsError: null,
      ...(switchingView ? { proposals: [] } : {}),
    });
    try {
      const { client, token } = await connect();
      // 后端公开契约把生命周期 RESOLVED 归一化为 APPROVED，
      // 因此 RESOLVED 筛选用 APPROVED 读取，避免发送后端不接受的查询值。
      const apiStatus: JmrProposalStatus | null =
        filter === 'ALL'
          ? null
          : filter === 'RESOLVED'
            ? 'APPROVED'
            : filter;
      const result = await client.listProposals(token, {
        status: apiStatus,
        page,
        pageSize,
      });
      if (requestId !== proposalsRequest) {
        return;
      }
      set({
        proposals: result.items,
        proposalsTotal: result.total,
        proposalsPage: result.page,
        proposalsPageSize: result.page_size,
        proposalsPhase: 'ready',
        proposalsError: null,
        ...(filter === 'PENDING'
          ? { pendingTotal: result.total, pendingError: null }
          : {}),
      });
    } catch (error) {
      if (requestId !== proposalsRequest) {
        return;
      }
      const described = describeError(error, '读取 JMR 提案失败，请稍后重试。');
      logger.warn('JMR proposals load failed', { phase: described.phase });
      set({
        proposals: [],
        proposalsTotal: 0,
        proposalsPhase: described.phase,
        proposalsError: described.message,
      });
    }
  },

  setProposalsStatusFilter: async (filter) => {
    set({ proposalsStatusFilter: filter, proposalsPage: 1 });
    await get().loadProposals({ status: filter, page: 1 });
  },

  loadDetail: async (proposalId) => {
    const requestId = ++detailRequest;
    set({
      selectedProposalId: proposalId,
      detail: null,
      detailPhase: 'loading',
      detailError: null,
    });
    try {
      const { client, token } = await connect();
      const detail = await client.getProposal(token, proposalId);
      if (requestId !== detailRequest) {
        return;
      }
      set({ detail, detailPhase: 'ready', detailError: null });
    } catch (error) {
      if (requestId !== detailRequest) {
        return;
      }
      const described = describeError(error, '读取提案详情失败，请稍后重试。');
      logger.warn('JMR detail load failed', { phase: described.phase });
      set({
        detail: null,
        detailPhase: described.phase,
        detailError: described.message,
      });
    }
  },

  clearDetail: () => {
    detailRequest += 1;
    set({
      selectedProposalId: null,
      detail: null,
      detailPhase: 'idle',
      detailError: null,
    });
  },

  loadRuns: async (taskIds) => {
    const requestId = ++runsRequest;
    const ids =
      taskIds === undefined
        ? deriveTaskIds(get().proposals, get().detail)
        : normalizeTaskIds(taskIds);
    if (ids.length === 0) {
      set({ runs: [], runsPhase: 'ready', runsError: null });
      return;
    }
    set({ runsPhase: 'loading', runsError: null });
    try {
      const { client, token } = await connect();
      const results = await Promise.allSettled(
        ids.map((taskId) => client.getRun(token, taskId)),
      );
      if (requestId !== runsRequest) {
        return;
      }
      const runs: JmrRun[] = [];
      const failures: unknown[] = [];
      for (const result of results) {
        if (result.status === 'fulfilled') {
          runs.push(result.value);
        } else {
          failures.push(result.reason);
        }
      }
      if (runs.length === 0) {
        const described = describeError(
          failures[0],
          '读取 JMR 运行记录失败，请稍后重试。',
        );
        logger.warn('JMR runs load failed', { phase: described.phase });
        set({
          runs: [],
          runsPhase: described.phase,
          runsError: described.message,
        });
        return;
      }
      set({
        runs,
        runsPhase: 'ready',
        runsError:
          failures.length > 0
            ? `${failures.length} 个运行记录读取失败。`
            : null,
      });
    } catch (error) {
      if (requestId !== runsRequest) {
        return;
      }
      const described = describeError(error, '读取 JMR 运行记录失败，请稍后重试。');
      logger.warn('JMR runs load failed', { phase: described.phase });
      set({
        runs: [],
        runsPhase: described.phase,
        runsError: described.message,
      });
    }
  },

  loadHistoryProposals: async () => {
    const requestId = ++historyRequest;
    set({ historyPhase: 'loading', historyError: null });
    try {
      const { client, token } = await connect();
      const statuses: JmrProposalStatus[] = ['APPROVED', 'REJECTED', 'VOID'];
      const results = await Promise.allSettled(
        statuses.map((status) =>
          client.listProposals(token, { status, page: 1, pageSize: 20 }),
        ),
      );
      if (requestId !== historyRequest) {
        return;
      }
      const items: JmrProposal[] = [];
      let failures = 0;
      for (const result of results) {
        if (result.status === 'fulfilled') {
          items.push(...result.value.items);
        } else {
          failures += 1;
        }
      }
      if (items.length === 0 && failures > 0) {
        const described = describeError(
          (results.find((result) => result.status === 'rejected') as
            | PromiseRejectedResult
            | undefined)?.reason,
          '读取整理历史失败，请稍后重试。',
        );
        set({
          historyProposals: [],
          historyPhase: described.phase,
          historyError: described.message,
        });
        return;
      }
      const seen = new Set<string>();
      const unique = items.filter((item) => {
        if (seen.has(item.proposal_id)) {
          return false;
        }
        seen.add(item.proposal_id);
        return true;
      });
      set({
        historyProposals: unique,
        historyPhase: 'ready',
        historyError:
          failures > 0 ? `${failures} 类历史状态读取失败。` : null,
      });
    } catch (error) {
      if (requestId !== historyRequest) {
        return;
      }
      const described = describeError(error, '读取整理历史失败，请稍后重试。');
      set({
        historyProposals: [],
        historyPhase: described.phase,
        historyError: described.message,
      });
    }
  },

  review: async (proposalId, decision, reason) => {    if (get().reviewPhase === 'submitting') {
      return null;
    }
    const trimmedReason =
      reason === undefined || reason.trim().length === 0
        ? null
        : reason.trim();
    set({
      reviewPhase: 'submitting',
      reviewError: null,
      reviewReceipt: null,
      reviewProposalId: proposalId,
    });
    try {
      const { client, token } = await connect();
      const receipt = await client.reviewProposal(token, proposalId, {
        decision,
        actor: JMR_REVIEW_ACTOR,
        reason: trimmedReason,
      });
      // 先重新读取服务端列表/详情/待审核数，再发布成功回执；
      // 期间保持 submitting，避免确认弹窗被重复点击。
      const current = get();
      await Promise.allSettled([
        current.loadStatus(),
        current.loadProposals({
          status: current.proposalsStatusFilter,
          page: current.proposalsPage,
        }),
        current.loadHistoryProposals(),
        current.selectedProposalId === proposalId
          ? current.loadDetail(proposalId)
          : Promise.resolve(),
      ]);
      // 只把服务端返回作为回执；前端不自行改状态。
      set({ reviewPhase: 'success', reviewReceipt: receipt, reviewError: null });
      return receipt;
    } catch (error) {
      const described = describeError(error, '提交 JMR 审核失败，请稍后重试。');
      logger.warn('JMR review failed', { phase: described.phase });
      set({
        reviewPhase: 'error',
        reviewError: described.message,
        reviewReceipt: null,
      });
      return null;
    }
  },

  controlRun: async (taskId, action, reason) => {
    if (get().controlPhase === 'submitting') {
      return false;
    }
    set({
      controlPhase: 'submitting',
      controlTaskId: taskId,
      controlAction: action,
      controlError: null,
      controlMessage: null,
    });
    try {
      const { client, token } = await connect();
      let result: JmrControlResponse;
      let label: string;
      if (action === 'pause') {
        result = await client.pauseRun(token, taskId, reason);
        label = '暂停';
      } else if (action === 'resume') {
        result = await client.resumeRun(token, taskId);
        label = '恢复';
      } else {
        result = await client.cancelRun(token, taskId, reason);
        label = '取消';
      }
      const message = result.noop
        ? `后端返回 noop：任务已处于 ${result.status}（${label}未产生新事件）。`
        : `${label}请求已被后端接受，当前状态 ${result.status}。`;
      await get().loadRuns([taskId]);
      set({
        controlPhase: 'success',
        controlError: null,
        controlMessage: message,
      });
      return true;
    } catch (error) {
      const described = describeError(error, '运行控制失败，请稍后重试。');
      logger.warn('JMR run control failed', { phase: described.phase });
      set({
        controlPhase: 'error',
        controlError: described.message,
        controlMessage: null,
      });
      return false;
    }
  },

  refresh: async () => {
    const filter = get().proposalsStatusFilter;
    await Promise.allSettled([
      get().loadStatus(),
      get().loadProposals({ status: filter, page: 1 }),
      get().loadHistoryProposals(),
    ]);
    await get().loadRuns();
  },

  reset: () => {
    statusRequest += 1;
    proposalsRequest += 1;
    detailRequest += 1;
    runsRequest += 1;
    historyRequest += 1;
    set({ ...INITIAL_DATA });
  },
}));
