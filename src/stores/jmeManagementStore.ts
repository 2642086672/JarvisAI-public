import { create } from 'zustand';
import type {
  JmeCandidate,
  JmeCandidateStatus,
  JmeGovernanceSummary,
  JmeMemoryType,
  JmeSettings,
} from '@/types/jme';
import { DEFAULT_JME_SETTINGS } from '@/types/jme';
import type { JmeOverview } from '@/types/jmeOverview';
import { getJmeRuntime } from '@/services/jme/jmeProvider';
import {
  applyLocalSummary,
  isDueForAutoOrganize,
  isSummaryCurrent,
  parseLocalOverviewState,
  serializeLocalOverviewState,
  type LocalOverviewState,
} from '@/services/ai/localOverviewCache';
import { logger } from '@/utils/logger';

/**
 * R2/B-7：整理流程的同步互斥标志。
 *
 * Zustand 的 `memoryOverviewOrganizing` 是状态读后写，两个并发调用可能同时
 * 通过检查。这个模块级布尔值是同步的，能真正阻止第二次进入；
 * 所有退出路径（含异常和提前 return）都会释放它。
 */
let organizeInFlight = false;

/**
 * JME 记忆管理状态（JME-6）。
 *
 * 只通过 JME HTTP API 读写；不直接触碰 JME 数据库或向量库。
 * Token 每次从 SecureStore 读取，不缓存在本状态中。
 */

export interface JmeMemorySummary {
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
}

export type CandidateStatusFilter = JmeCandidateStatus | 'all';
export type MemoryStatusFilter = 'ACTIVE' | 'ARCHIVED' | 'DELETED' | 'all';

/**
 * 两步遗忘的前端状态机（JW-01）。
 *
 * - idle       未发起任何遗忘动作
 * - submitting 已发出申请请求，等待服务端返回一次性令牌
 * - approving  已发出批准请求，等待执行结果
 * - forgotten  执行确认完成，记忆真的变为 DELETED
 * - pending    申请已受理但未执行（需要用户再次确认 / 服务端未执行）
 * - unknown    网络中断，结果未知：不得重试执行，必须刷新对账
 * - failed     明确失败，记忆保持不变
 */
export type ForgetPhase =
  | 'idle'
  | 'submitting'
  | 'approving'
  | 'forgotten'
  | 'pending'
  | 'unknown'
  | 'failed';

export type JmeManagementState = {
  candidates: readonly JmeCandidate[];
  candidateTotal: number;
  candidateStatus: CandidateStatusFilter;
  memories: readonly JmeMemorySummary[];
  memoryTotal: number;
  memoryStatus: MemoryStatusFilter;
  overview: {
    activeMemories: number;
    autoMemories: number;
    sensitivePending: number;
    lastUpdatedAt: string | null;
  };
  /** JME-AUTO-GOVERNANCE-01: real server counts; null until first load. */
  governance: JmeGovernanceSummary | null;
  /**
   * JME-MEMORY-OVERVIEW-01: 记忆汇总。null 表示尚未加载；失败时保留上一次
   * 成功结果（如果有），避免一次网络抖动把已展示内容清空。
   */
  memoryOverview: JmeOverview | null;
  memoryOverviewLoading: boolean;
  memoryOverviewError: string | null;
  memoryOverviewRefreshing: boolean;
  /** AI 整理是否正在进行（与网络加载分开，避免两个加载态互相覆盖）。 */
  memoryOverviewOrganizing: boolean;
  /** AI 整理的结果说明：成功、跳过原因或失败原因。null 表示还没试过。 */
  memoryOverviewOrganizeNote: string | null;
  governanceBusy: boolean;
  governanceMessage: string | null;
  loading: boolean;
  error: string | null;

  /** 遗忘相关状态：与普通 load 状态分开，避免列表刷新覆盖提示。 */
  forgetPhase: ForgetPhase;
  forgetMessage: string | null;
  /** 两次点击之间暂存的一次性令牌与申请 id，不进入持久化存储。 */
  pendingForget: { requestId: string; token: string; memoryId: string } | null;

  setCandidateStatus: (status: CandidateStatusFilter) => Promise<void>;
  loadCandidates: () => Promise<void>;
  loadOverview: () => Promise<void>;
  /**
   * JME-MEMORY-OVERVIEW-01: 读取记忆汇总。
   *
   * 只调用只读接口 `GET /api/v1/memories/overview`；不写入任何数据。
   * `quiet` 用于后台静默刷新（版本变化时），不显示整块加载态。
   */
  loadMemoryOverview: (options?: { quiet?: boolean }) => Promise<void>;
  /**
   * JME-MEMORY-OVERVIEW-01: 用默认模型整理当前汇总。
   *
   * 只读取已有的确定性摘要并生成说明文字；不会修改任何记忆。
   * 无模型 / 无密钥 / 预算不足 / 输出不合规时，保留确定性摘要并给出说明。
   */
  organizeMemoryOverview: () => Promise<void>;
  /** 到期时在后台静默整理；记忆未变或未开启时不做事。 */
  autoOrganizeMemoryOverview: () => Promise<void>;
  runLocalOrganize: (input: { source: 'manual' | 'auto' }) => Promise<void>;
  readJmeSettings: () => Promise<JmeSettings>;
  readLocalOverviewState: () => Promise<LocalOverviewState>;
  writeLocalOverviewState: (state: LocalOverviewState) => Promise<void>;
  /** JME-AUTO-GOVERNANCE-01: preview a pass (dry run) without writing. */
  previewGovernance: (kind: 'merge' | 'expire') => Promise<string | null>;
  /** JME-AUTO-GOVERNANCE-01: run a governed consolidation/expiry pass. */
  runGovernance: (kind: 'merge' | 'expire') => Promise<boolean>;
  reviewCandidate: (id: string, decision: 'approve' | 'reject') => Promise<void>;

  setMemoryStatus: (status: MemoryStatusFilter) => Promise<void>;
  loadMemories: () => Promise<void>;
  updateMemory: (id: string, content: string, summary?: string | null) => Promise<boolean>;
  archiveMemory: (id: string) => Promise<void>;
  restoreMemory: (id: string) => Promise<void>;
  /**
   * 第一步：提交遗忘申请。**不删除任何东西**，只拿到申请 id 与一次性令牌。
   * 返回 true 表示"申请已受理"，不代表记忆已遗忘。
   */
  requestForget: (id: string, reason?: string) => Promise<boolean>;
  /**
   * 第二步：用户确认遗忘，携带一次性令牌批准并执行。
   * 返回 true 仅当服务端返回 memory_forgotten=true。
   */
  confirmForget: (id: string) => Promise<boolean>;
  /** 用户在确认框点取消：丢弃暂存令牌，零网络请求。 */
  cancelForget: () => void;
  /** 网络中断后用申请 id 查询真实结果。 */
  reconcileForget: () => Promise<void>;

  reset: () => void;
};

export const useJmeManagementStore = create<JmeManagementState>((set, get) => {
  /**
   * 统一执行：读取 Token → 调用 JME → 记录脱敏错误。
   * Token 只在本函数作用域内存在，不写入 state。
   */
  const run = async (
    operation: (
      client: NonNullable<ReturnType<typeof getJmeRuntime>>['client'],
      token: string,
    ) => Promise<void>,
  ): Promise<boolean> => {
    const runtime = getJmeRuntime();
    if (runtime === null) {
      set({ error: 'JME 未启用或未配置。' });
      return false;
    }
    const token = await runtime.tokenStore.readJmeToken();
    if (token === null) {
      set({ error: '缺少 JME API Token，请先在设置中填写。' });
      return false;
    }
    try {
      await operation(runtime.client, token);
      set({ error: null });
      return true;
    } catch (error) {
      logger.warn('JME management operation failed', {
        code: error instanceof Error ? error.name : 'unknown',
      });
      set({ error: error instanceof Error ? error.message : '操作失败。' });
      return false;
    }
  };

  return {
    candidates: [],
    candidateTotal: 0,
    candidateStatus: 'all',
    memories: [],
    memoryTotal: 0,
    memoryStatus: 'ACTIVE',
    overview: {
      activeMemories: 0,
      autoMemories: 0,
      sensitivePending: 0,
      lastUpdatedAt: null,
    },
    governance: null,
    governanceBusy: false,
    governanceMessage: null,
    memoryOverview: null,
    memoryOverviewLoading: false,
    memoryOverviewError: null,
    memoryOverviewRefreshing: false,
    memoryOverviewOrganizing: false,
    memoryOverviewOrganizeNote: null,
    loading: false,
    error: null,
    forgetPhase: 'idle',
    forgetMessage: null,
    pendingForget: null,

    setCandidateStatus: async (status) => {
      set({ candidateStatus: status });
      await get().loadCandidates();
    },

    loadCandidates: async () => {
      set({ loading: true });
      const status = get().candidateStatus;
      await run(async (client, token) => {
        const result = await client.listCandidates(token, {
          status: status === 'all' ? undefined : status,
          pageSize: 100,
        });
        set({ candidates: result.data, candidateTotal: result.total });
      });
      set({ loading: false });
    },

    loadOverview: async () => {
      await run(async (client, token) => {
        const [memories, candidates] = await Promise.all([
          (async () => {
            const first = await client.listMemories(token, {
              status: 'ACTIVE',
              page: 1,
              pageSize: 100,
            });
            const all = [...first.data];
            let page = 2;
            while (all.length < first.total && page <= 20) {
              const next = await client.listMemories(token, {
                status: 'ACTIVE',
                page,
                pageSize: 100,
              });
              if (next.data.length === 0) {
                break;
              }
              all.push(...next.data);
              page += 1;
            }
            return { data: all, total: first.total };
          })(),
          (async () => {
            const first = await client.listCandidates(token, {
              page: 1,
              pageSize: 100,
            });
            const all = [...first.data];
            let page = 2;
            while (all.length < first.total && page <= 20) {
              const next = await client.listCandidates(token, {
                page,
                pageSize: 100,
              });
              if (next.data.length === 0) {
                break;
              }
              all.push(...next.data);
              page += 1;
            }
            return { data: all, total: first.total };
          })(),
        ]);
        const autoMemories = memories.data.filter((item) => {
          const meta = item.metadata;
          return (
            meta !== null &&
            typeof meta === 'object' &&
            meta.engine === 'auto-memory'
          );
        }).length;
        const sensitivePending = candidates.data.filter(
          (item) => item.status === 'PENDING_AUTHORIZATION',
        ).length;
        const lastUpdatedAt = memories.data
          .map((item) => item.updated_at ?? item.created_at)
          .filter((value) => value.length > 0)
          .sort()
          .at(-1) ?? null;
        let governance = get().governance;
        try {
          governance = await client.getGovernanceSummary(token);
        } catch {
          // Summary is an enhancement; a failure must not blank the memory list.
          governance = get().governance;
        }
        set({
          overview: {
            activeMemories: memories.total,
            autoMemories,
            sensitivePending,
            lastUpdatedAt,
          },
          governance,
        });
      });
    },

    loadMemoryOverview: async (options) => {
      const quiet = options?.quiet === true;
      set(
        quiet
          ? { memoryOverviewRefreshing: true }
          : { memoryOverviewLoading: true, memoryOverviewError: null },
      );
      const runtime = getJmeRuntime();
      if (runtime === null) {
        set({
          memoryOverviewLoading: false,
          memoryOverviewRefreshing: false,
          memoryOverviewError: 'JME 未启用或未配置。',
        });
        return;
      }
      const token = await runtime.tokenStore.readJmeToken();
      if (token === null) {
        set({
          memoryOverviewLoading: false,
          memoryOverviewRefreshing: false,
          memoryOverviewError: '缺少 JME API Token，请先在设置中填写。',
        });
        return;
      }
      try {
        const fresh = await runtime.client.getMemoryOverview(token);
        // 本地缓存的摘要只用于已经在 App 里整理过的版本。
        const localState = await get().readLocalOverviewState();
        const overview = applyLocalSummary(
          fresh,
          isSummaryCurrent(localState.summary, fresh.source_version)
            ? localState.summary
            : null,
        );
        // 保留上一次成功结果：只有在拿到新结果时才替换。
        set({ memoryOverview: overview, memoryOverviewError: null });
        // 自动整理：到期且记忆已变时，在后台静默整理一次。
        void get().autoOrganizeMemoryOverview();
      } catch (error) {
        logger.warn('JME memory overview failed', {
          code: error instanceof Error ? error.name : 'unknown',
        });
        set({
          memoryOverviewError:
            error instanceof Error ? error.message : '记忆汇总加载失败。',
        });
      } finally {
        set({ memoryOverviewLoading: false, memoryOverviewRefreshing: false });
      }
    },

    organizeMemoryOverview: async () => {
      await get().runLocalOrganize({ source: 'manual' });
    },

    autoOrganizeMemoryOverview: async () => {
      const settings = await get().readJmeSettings();
      if (!settings.overviewAiEnabled) {
        return;
      }
      const state = await get().readLocalOverviewState();
      const current = get().memoryOverview;
      if (current === null) {
        return;
      }
      // 记忆没变就不重算：自动整理只在必要时花钱。
      if (isSummaryCurrent(state.summary, current.source_version)) {
        return;
      }
      if (!isDueForAutoOrganize(state.lastAttemptAt, settings.overviewAiIntervalHours)) {
        return;
      }
      await get().runLocalOrganize({ source: 'auto' });
    },

    runLocalOrganize: async ({ source }) => {
      const current = get().memoryOverview;
      if (current === null) {
        set({ memoryOverviewOrganizeNote: '还没有可整理的汇总，请先加载。' });
        return;
      }
      // R2/B-7：`memoryOverviewOrganizing` 是读后写，两个并发调用可能同时通过。
      // 用一个模块级同步标志做真正的互斥，且在 finally 中释放，
      // 保证异常路径也能解锁。
      if (organizeInFlight) {
        return;
      }
      organizeInFlight = true;
      const settings = await get().readJmeSettings();
      if (!settings.overviewAiEnabled) {
        organizeInFlight = false;
        set({
          memoryOverviewOrganizeNote:
            '本地 AI 整理未开启。请在设置中启用「用本地模型整理记忆汇总」。',
        });
        return;
      }

      const auto = source === 'auto';
      set({
        memoryOverviewOrganizing: true,
        memoryOverviewOrganizeNote: auto ? get().memoryOverviewOrganizeNote : null,
      });
      const markAttempt = async () => {
        const state = await get().readLocalOverviewState();
        await get().writeLocalOverviewState({
          ...state,
          lastAttemptAt: new Date().toISOString(),
        });
      };

      try {
        const [
          { getProviderRepository, initializeProviderRepository },
          { getSecureKeyStore },
          { getBudgetGuard, initializeBudgetGuard },
          { OpenAICompatibleAdapter },
          { MemoryOrganizer },
        ] = await Promise.all([
          import('@/services/repositories/providerRepositoryProvider'),
          import('@/services/security/apiKeyStore'),
          import('@/services/budget/budgetProvider'),
          import('@/services/providers/openAICompatibleAdapter'),
          import('@/services/ai/memoryOrganizer'),
        ]);

        const [providerRepo, keyStore, budget] = await Promise.all([
          getProviderRepository() ?? initializeProviderRepository(),
          getSecureKeyStore(),
          getBudgetGuard() ?? initializeBudgetGuard(),
        ]);

        const organizer = new MemoryOrganizer({
          providerRepo,
          keyStore,
          budget,
          adapter: new OpenAICompatibleAdapter(),
        });
        const outcome = await organizer.organize(current);
        await markAttempt();

        if (outcome.enhanced) {
          const state = await get().readLocalOverviewState();
          const summaries: Record<string, string> = {};
          for (const category of outcome.overview.categories) {
            if (
              typeof category.ai_summary === 'string' &&
              category.ai_summary.length > 0
            ) {
              summaries[category.key] = category.ai_summary;
            }
          }
          await get().writeLocalOverviewState({
            summary: {
              sourceVersion: outcome.overview.source_version,
              generatedAt: new Date().toISOString(),
              model: outcome.model ?? 'local',
              summaries,
            },
            lastAttemptAt: state.lastAttemptAt,
          });
          set({
            memoryOverview: outcome.overview,
            memoryOverviewOrganizeNote: auto
              ? `已在后台用 ${outcome.model ?? '本地模型'} 整理 ${outcome.acceptedCategories} 个分类。`
              : outcome.model
                ? `已用 ${outcome.model} 整理 ${outcome.acceptedCategories} 个分类。`
                : `已整理 ${outcome.acceptedCategories} 个分类。`,
          });
          return;
        }

        // 自动整理失败时不打扰用户：保留原状，只记录日志。
        const note =
          outcome.diagnostic !== null && outcome.diagnostic !== undefined
            ? `${outcome.message ?? 'AI 整理未生效。'}（${outcome.diagnostic}）`
            : (outcome.message ?? 'AI 整理未生效，已保留原文摘要。');
        if (auto) {
          logger.warn('automatic memory overview organize did not apply', {
            failure: outcome.failure ?? 'unknown',
          });
        } else {
          set({ memoryOverviewOrganizeNote: note });
        }
      } catch (error) {
        logger.warn('memory overview organize failed', {
          code: error instanceof Error ? error.name : 'unknown',
        });
        if (!auto) {
          set({ memoryOverviewOrganizeNote: 'AI 整理不可用，已保留原文摘要。' });
        }
      } finally {
        organizeInFlight = false;
        set({ memoryOverviewOrganizing: false });
      }
    },

    readJmeSettings: async () => {
      try {
        const { getProviderRepository, initializeProviderRepository } =
          await import('@/services/repositories/providerRepositoryProvider');
        const repo =
          getProviderRepository() ?? (await initializeProviderRepository());
        return await repo.getJmeSettings();
      } catch (error) {
        logger.warn('JME settings read failed for overview', {
          code: error instanceof Error ? error.name : 'unknown',
        });
        return { ...DEFAULT_JME_SETTINGS };
      }
    },

    readLocalOverviewState: async () => {
      try {
        const { getProviderRepository, initializeProviderRepository } =
          await import('@/services/repositories/providerRepositoryProvider');
        const repo =
          getProviderRepository() ?? (await initializeProviderRepository());
        return parseLocalOverviewState(await repo.getLocalOverviewState());
      } catch (error) {
        logger.warn('local overview state read failed', {
          code: error instanceof Error ? error.name : 'unknown',
        });
        return { summary: null, lastAttemptAt: null };
      }
    },

    writeLocalOverviewState: async (state) => {
      try {
        const { getProviderRepository, initializeProviderRepository } =
          await import('@/services/repositories/providerRepositoryProvider');
        const repo =
          getProviderRepository() ?? (await initializeProviderRepository());
        await repo.setLocalOverviewState(serializeLocalOverviewState(state));
      } catch (error) {
        logger.warn('local overview state write failed', {
          code: error instanceof Error ? error.name : 'unknown',
        });
      }
    },

    reviewCandidate: async (id, decision) => {
      const ok = await run(async (client, token) => {
        await client.reviewCandidate(token, id, decision, 'JarvisAI 审批');
      });
      if (ok) {
        await get().loadCandidates();
      }
    },

    previewGovernance: async (kind) => {
      const runtime = getJmeRuntime();
      if (runtime === null) {
        set({ governanceMessage: 'JME 未启用或未配置。' });
        return null;
      }
      const token = await runtime.tokenStore.readJmeToken();
      if (token === null) {
        set({ governanceMessage: '缺少 JME API Token。' });
        return null;
      }
      try {
        const report = await runtime.client.runGovernance(token, kind, {
          dryRun: true,
        });
        if (kind === 'merge') {
          const clusters = report.clusters ?? 0;
          return clusters === 0
            ? '没有需要合并的等价记忆。'
            : `发现 ${clusters} 组可自动合并的等价记忆。合并会保留一条权威记忆并把其余标记为已合并，可撤销。`;
        }
        const candidates = report.candidates ?? 0;
        return candidates === 0
          ? '没有已过有效期的记忆。'
          : `发现 ${candidates} 条已过自身有效期的记忆。归档后仍可在历史中恢复。`;
      } catch (error) {
        logger.warn('JME governance preview failed', {
          code: error instanceof Error ? error.name : 'unknown',
        });
        set({
          governanceMessage:
            error instanceof Error ? error.message : '治理预览失败。',
        });
        return null;
      }
    },

    runGovernance: async (kind) => {
      if (get().governanceBusy) {
        return false;
      }
      set({ governanceBusy: true, governanceMessage: null });
      let ok = false;
      await run(async (client, token) => {
        const report = await client.runGovernance(token, kind, { dryRun: false });
        if (kind === 'merge') {
          const mergedCount = report.merged?.length ?? 0;
          const skippedCount = report.skipped?.length ?? 0;
          set({
            governanceMessage:
              mergedCount === 0
                ? '没有需要合并的等价记忆。'
                : `已合并 ${mergedCount} 组记忆${
                    skippedCount > 0 ? `，${skippedCount} 组因不够等价而跳过` : ''
                  }。`,
          });
        } else {
          set({
            governanceMessage:
              report.archived === 0
                ? '没有已过有效期的记忆。'
                : `已归档 ${report.archived} 条过期记忆。`,
          });
        }
        ok = true;
      });
      set({ governanceBusy: false });
      if (ok) {
        await Promise.all([get().loadMemories(), get().loadOverview()]);
      }
      return ok;
    },

    setMemoryStatus: async (status) => {
      set({ memoryStatus: status });
      await get().loadMemories();
    },

    loadMemories: async () => {
      set({ loading: true });
      const status = get().memoryStatus;
      await run(async (client, token) => {
        const result = await client.listMemories(token, {
          status: status === 'all' ? undefined : status,
          pageSize: 100,
        });
        set({ memories: result.data, memoryTotal: result.total });
      });
      set({ loading: false });
    },

    updateMemory: async (id, content, summary) => {
      const ok = await run(async (client, token) => {
        const created = await client.createModificationRequest(token, id, {
          changes: { content, ...(summary !== undefined ? { summary } : {}) },
          requestKind: 'UPDATE',
          reason: 'JarvisAI iOS 编辑记忆',
        });
        if (!created.confirmation_token) {
          throw new Error('服务端未返回修改确认令牌。');
        }
        await client.approveModificationRequest(
          token,
          created.request.id,
          created.confirmation_token,
        );
      });
      if (ok) {
        await get().loadMemories();
      }
      return ok;
    },

    archiveMemory: async (id) => {
      const ok = await run(async (client, token) => {
        await client.archiveMemory(token, id, 'JarvisAI 手动归档');
      });
      if (ok) {
        await get().loadMemories();
      }
    },

    restoreMemory: async (id) => {
      const ok = await run(async (client, token) => {
        await client.restoreMemory(token, id);
      });
      if (ok) {
        await get().loadMemories();
      }
    },

    requestForget: async (id, reason) => {
      set({ forgetPhase: 'submitting', forgetMessage: null, error: null });
      const runtime = getJmeRuntime();
      if (runtime === null) {
        set({ forgetPhase: 'failed', error: 'JME 未启用或未配置。' });
        return false;
      }
      const token = await runtime.tokenStore.readJmeToken();
      if (token === null) {
        set({
          forgetPhase: 'failed',
          error: '缺少 JME API Token，请先在设置中填写。',
        });
        return false;
      }
      try {
        const created = await runtime.client.createForgetRequest(token, id, {
          reason: reason ?? null,
        });
        set({
          forgetPhase: 'pending',
          pendingForget: {
            requestId: created.id,
            token: created.confirmation_token,
            memoryId: created.memory_id,
          },
          forgetMessage: '已提交遗忘申请，需再确认一次才会执行。',
          error: null,
        });
        return true;
      } catch (error) {
        logger.warn('JME forget request failed', {
          code: error instanceof Error ? error.name : 'unknown',
        });
        set({
          forgetPhase: 'failed',
          pendingForget: null,
          error: error instanceof Error ? error.message : '遗忘申请提交失败。',
          forgetMessage: null,
        });
        return false;
      }
    },

    confirmForget: async (id) => {
      const staged = get().pendingForget;
      if (staged === null || staged.memoryId !== id) {
        // 没有暂存凭据时不得直接执行：那等于跳过审批。
        set({
          forgetPhase: 'failed',
          error: '缺少遗忘申请凭据，请重新点击「遗忘」。',
        });
        return false;
      }
      set({ forgetPhase: 'approving', forgetMessage: null, error: null });
      const runtime = getJmeRuntime();
      if (runtime === null) {
        set({ forgetPhase: 'failed', error: 'JME 未启用或未配置。' });
        return false;
      }
      const token = await runtime.tokenStore.readJmeToken();
      if (token === null) {
        set({
          forgetPhase: 'failed',
          error: '缺少 JME API Token，请先在设置中填写。',
        });
        return false;
      }
      try {
        const result = await runtime.client.approveForgetRequest(
          token,
          staged.requestId,
          staged.token,
        );
        if (result.memory_forgotten) {
          set({
            forgetPhase: 'forgotten',
            pendingForget: null,
            forgetMessage: '已遗忘。',
            error: null,
          });
          await get().loadMemories();
          return true;
        }
        // 服务端没有确认执行：可能是 409/令牌失效之类被上游吞掉的情况。
        set({
          forgetPhase: 'pending',
          forgetMessage: '申请已通过但未确认执行，请刷新确认。',
          error: '遗忘未完成：服务端未确认执行。',
        });
        return false;
      } catch (error) {
        const isNetwork = error instanceof Error && error.name === 'JmeClientError'
          ? (error as { code?: string }).code === 'network'
          : false;
        logger.warn('JME forget confirm failed', {
          code: error instanceof Error ? error.name : 'unknown',
          network: isNetwork,
        });
        set({
          forgetPhase: isNetwork ? 'unknown' : 'failed',
          pendingForget: isNetwork ? staged : null,
          error: error instanceof Error ? error.message : '遗忘执行失败。',
          forgetMessage: isNetwork
            ? '网络中断，执行结果未知，请刷新列表确认。'
            : null,
        });
        return false;
      }
    },

    cancelForget: () => {
      // 纯前端操作：零网络请求，不创建申请，不留任何服务端痕迹。
      set({
        forgetPhase: 'idle',
        forgetMessage: null,
        pendingForget: null,
      });
    },

    reconcileForget: async () => {
      const staged = get().pendingForget;
      if (staged === null) {
        set({ forgetPhase: 'idle', forgetMessage: null });
        return;
      }
      const runtime = getJmeRuntime();
      if (runtime === null) {
        return;
      }
      const token = await runtime.tokenStore.readJmeToken();
      if (token === null) {
        return;
      }
      try {
        const state = await runtime.client.getForgetRequest(token, staged.requestId);
        if (state.memory_forgotten) {
          set({
            forgetPhase: 'forgotten',
            pendingForget: null,
            forgetMessage: '已遗忘。',
            error: null,
          });
          await get().loadMemories();
          return;
        }
        set({
          forgetPhase: state.awaiting_user_decision ? 'pending' : 'failed',
          forgetMessage: state.awaiting_user_decision
            ? '申请仍在等待确认。'
            : `遗忘未完成（${state.status}）。`,
        });
      } catch (error) {
        logger.warn('JME forget reconcile failed', {
          code: error instanceof Error ? error.name : 'unknown',
        });
      }
    },

    reset: () => {
      set({
        candidates: [],
        candidateTotal: 0,
        candidateStatus: 'all',
        memories: [],
        memoryTotal: 0,
        memoryStatus: 'ACTIVE',
        overview: {
          activeMemories: 0,
          autoMemories: 0,
          sensitivePending: 0,
          lastUpdatedAt: null,
        },
        governance: null,
        governanceBusy: false,
        governanceMessage: null,
        memoryOverview: null,
        memoryOverviewLoading: false,
        memoryOverviewError: null,
        memoryOverviewRefreshing: false,
        memoryOverviewOrganizing: false,
        memoryOverviewOrganizeNote: null,
        loading: false,
        error: null,
        forgetPhase: 'idle',
        forgetMessage: null,
        pendingForget: null,
      });
    },
  };
});
