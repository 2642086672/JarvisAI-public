import { create } from 'zustand';
import {
  createPcBridgeError,
  normalizePcBridgeBaseUrl,
  PcBridgeClient,
  PcBridgeError,
} from '@/services/bridge/bridgeClient';
import {
  getProviderRepository,
  initializeProviderRepository,
} from '@/services/repositories/providerRepositoryProvider';
import { getPcBridgeTokenStore } from '@/services/security/apiKeyStore';
import {
  PC_BRIDGE_ACTIVE_STATUSES,
  type PcBridgeApprovalDecision,
  type PcBridgeConfig,
  type PcBridgeConnectionState,
  type PcBridgeCreateRunInput,
  type PcBridgeRun,
  type PcBridgeWorkspace,
} from '@/types/bridge';
import { logger } from '@/utils/logger';

/**
 * PC-BRIDGE-01：电脑工作台状态。
 *
 * - 地址写 app_settings（pc_bridge.config）；令牌只在调用瞬间从 SecureStore 读取，
 *   不进入 store 状态、不进入持久化结构；
 * - 2 秒轮询只在存在 queued / running / awaiting_approval 运行时进行，空闲即停止；
 * - 断线时保留上一次成功的快照并标记连接状态，不清空界面。
 */

export const PC_BRIDGE_POLL_INTERVAL_MS = 2_000;

type PcBridgeState = {
  config: PcBridgeConfig | null;
  hasToken: boolean;
  isHydrated: boolean;
  connection: PcBridgeConnectionState;
  errorMessage: string | null;
  workspaces: readonly PcBridgeWorkspace[];
  runs: readonly PcBridgeRun[];
  lastSyncedAt: number | null;
  hydrate: () => Promise<void>;
  saveConfig: (baseUrl: string) => Promise<void>;
  saveToken: (token: string) => Promise<void>;
  clearToken: () => Promise<void>;
  testConnection: () => Promise<boolean>;
  refresh: () => Promise<void>;
  fetchDiffStat: (workspaceId: string) => Promise<string>;
  createRun: (input: PcBridgeCreateRunInput) => Promise<PcBridgeRun>;
  approveRun: (
    runId: string,
    approvalId: string,
    decision: PcBridgeApprovalDecision,
  ) => Promise<PcBridgeRun>;
  cancelRun: (runId: string) => Promise<PcBridgeRun>;
  startPolling: () => void;
  stopPolling: () => void;
  reset: () => void;
};

let pollTimer: ReturnType<typeof setInterval> | null = null;
let refreshInFlight: Promise<void> | null = null;

const INITIAL_STATE = {
  config: null,
  hasToken: false,
  isHydrated: false,
  connection: 'unknown' as PcBridgeConnectionState,
  errorMessage: null,
  workspaces: [] as readonly PcBridgeWorkspace[],
  runs: [] as readonly PcBridgeRun[],
  lastSyncedAt: null,
};

function hasActiveRun(runs: readonly PcBridgeRun[]): boolean {
  return runs.some((run) => PC_BRIDGE_ACTIVE_STATUSES.includes(run.status));
}

function errorCodeOf(error: unknown): string {
  return error instanceof PcBridgeError ? error.code : 'unknown';
}

function connectionFor(error: unknown): PcBridgeConnectionState {
  switch (errorCodeOf(error)) {
    case 'unauthorized':
      return 'unauthorized';
    case 'unreachable':
    case 'timeout':
      return 'unreachable';
    case 'not_configured':
      return 'not_configured';
    default:
      return 'online';
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : '电脑工作台请求失败。';
}

export const usePcBridgeStore = create<PcBridgeState>((set, get) => {
  const readConfig = async (): Promise<PcBridgeConfig | null> => {
    const repository =
      getProviderRepository() ?? (await initializeProviderRepository());
    return repository.getPcBridgeConfig();
  };

  const readHasToken = async (): Promise<boolean> => {
    const store = await getPcBridgeTokenStore();
    return store.hasPcBridgeToken();
  };

  /** 调用瞬间组装客户端；令牌不落入 store。 */
  const buildClient = async (): Promise<PcBridgeClient> => {
    const config = get().config ?? (await readConfig());
    const store = await getPcBridgeTokenStore();
    const token = await store.readPcBridgeToken();
    if (config === null || token === null) {
      throw createPcBridgeError('not_configured');
    }
    return new PcBridgeClient({ baseUrl: config.baseUrl, token });
  };

  const syncPolling = () => {
    const { connection, runs } = get();
    const blocked = connection === 'unauthorized' || connection === 'not_configured';
    if (!blocked && hasActiveRun(runs)) {
      get().startPolling();
    } else {
      get().stopPolling();
    }
  };

  const applyError = (error: unknown) => {
    const code = errorCodeOf(error);
    logger.warn('PC Bridge request failed', { code });
    set({
      connection: connectionFor(error),
      errorMessage: messageOf(error),
    });
    syncPolling();
  };

  const upsertRun = (run: PcBridgeRun) => {
    const others = get().runs.filter((item) => item.id !== run.id);
    set({ runs: [run, ...others] });
    syncPolling();
  };

  return {
    ...INITIAL_STATE,

    hydrate: async () => {
      if (get().isHydrated) {
        return;
      }
      try {
        const [config, hasToken] = await Promise.all([readConfig(), readHasToken()]);
        set({
          config,
          hasToken,
          isHydrated: true,
          connection: config !== null && hasToken ? 'unknown' : 'not_configured',
        });
      } catch {
        set({ isHydrated: true, connection: 'not_configured' });
      }
    },

    saveConfig: async (baseUrl) => {
      const normalized = normalizePcBridgeBaseUrl(baseUrl);
      if (normalized === null) {
        throw new Error('地址须以 http:// 或 https:// 开头，且不能包含路径。');
      }
      const config: PcBridgeConfig = { baseUrl: normalized };
      const repository =
        getProviderRepository() ?? (await initializeProviderRepository());
      await repository.setPcBridgeConfig(config);
      set({
        config,
        connection: get().hasToken ? 'unknown' : 'not_configured',
        errorMessage: null,
      });
    },

    saveToken: async (token) => {
      const store = await getPcBridgeTokenStore();
      await store.savePcBridgeToken(token);
      set({
        hasToken: true,
        connection: get().config === null ? 'not_configured' : 'unknown',
        errorMessage: null,
      });
    },

    clearToken: async () => {
      const store = await getPcBridgeTokenStore();
      await store.deletePcBridgeToken();
      get().stopPolling();
      set({
        hasToken: false,
        connection: 'not_configured',
        errorMessage: null,
        workspaces: [],
        runs: [],
        lastSyncedAt: null,
      });
    },

    testConnection: async () => {
      try {
        const client = await buildClient();
        const workspaces = await client.listWorkspaces();
        set({
          workspaces,
          connection: 'online',
          errorMessage: null,
          lastSyncedAt: Date.now(),
        });
        return true;
      } catch (error) {
        applyError(error);
        return false;
      }
    },

    refresh: async () => {
      if (refreshInFlight !== null) {
        return refreshInFlight;
      }
      refreshInFlight = (async () => {
        try {
          const client = await buildClient();
          const [workspaces, runs] = await Promise.all([
            client.listWorkspaces(),
            client.listRuns(),
          ]);
          set({
            workspaces,
            runs,
            connection: 'online',
            errorMessage: null,
            lastSyncedAt: Date.now(),
          });
        } catch (error) {
          applyError(error);
        } finally {
          syncPolling();
          refreshInFlight = null;
        }
      })();
      return refreshInFlight;
    },

    fetchDiffStat: async (workspaceId) => {
      try {
        const client = await buildClient();
        return await client.getWorkspaceDiffStat(workspaceId);
      } catch (error) {
        applyError(error);
        throw error;
      }
    },

    createRun: async (input) => {
      try {
        const client = await buildClient();
        const run = await client.createRun(input);
        upsertRun(run);
        return run;
      } catch (error) {
        applyError(error);
        throw error;
      }
    },

    approveRun: async (runId, approvalId, decision) => {
      try {
        const client = await buildClient();
        const run = await client.approveRun(runId, approvalId, decision);
        upsertRun(run);
        return run;
      } catch (error) {
        applyError(error);
        throw error;
      }
    },

    cancelRun: async (runId) => {
      try {
        const client = await buildClient();
        const run = await client.cancelRun(runId);
        upsertRun(run);
        return run;
      } catch (error) {
        applyError(error);
        throw error;
      }
    },

    startPolling: () => {
      if (pollTimer !== null) {
        return;
      }
      pollTimer = setInterval(() => {
        void get().refresh();
      }, PC_BRIDGE_POLL_INTERVAL_MS);
    },

    stopPolling: () => {
      if (pollTimer === null) {
        return;
      }
      clearInterval(pollTimer);
      pollTimer = null;
    },

    reset: () => {
      get().stopPolling();
      refreshInFlight = null;
      set({ ...INITIAL_STATE });
    },
  };
});
