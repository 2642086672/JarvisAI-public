/**
 * V2-UNIFIED 模块 C/D：手机端「桌面连接」状态。
 *
 * 这个 store 就对应设置页里那**一个开关**。它下面挂三类东西：
 *
 * | 开关打开后 | 走哪条连接 |
 * |---|---|
 * | 长期记忆（若本机没有可用配置） | 设备令牌 → `/api/v1/jme/*` |
 * | 首页「远程项目」 | 设备令牌 → `/api/v1/bridge/projects` |
 * | 成本页 | 设备令牌 → `/api/v1/cost/*` |
 *
 * 两条硬规则：
 *
 * 1. **令牌不进 state。** `DesktopLink` 从 SecureStore 读出来之后只用于构造
 *    客户端；store 里保存的是 `hasLink`/`deviceName`/`baseUrl` 这类可序列化的
 *    展示字段。调试工具会把 zustand state 整份打出来。
 * 2. **关掉开关 ≠ 解除配对。** 关开关只是停止局域网发现与在线状态（presence），
 *    配对关系与设备令牌仍在；否则用户每次关一次开关都要重新配对。真正的解绑是
 *    单独的「断开连接」，它会删掉 SecureStore 记录。
 */
import { AppState } from 'react-native';
import { create } from 'zustand';
import { logger } from '@/utils/logger';
import { syncModelsWithDesktop } from '@/services/providers/modelSyncService';
import {
  RemoteAgentClient,
  RemoteError,
  type RemoteProject,
} from '@/services/bridge/remoteAgentClient';
import {
  getDiscoveryRuntime,
  type LinkStatus,
} from '@/services/pairing/discoveryRuntime';
import { refreshUnifiedMemory } from '@/services/memory/memoryRuntime';
import {
  getDesktopLinkStore,
  type DesktopLink,
} from '@/services/security/apiKeyStore';

export type DesktopPhase =
  | 'unknown'
  | 'not_paired'
  | 'offline'
  | 'connecting'
  | 'online';

interface DesktopLinkState {
  /** 已配对（SecureStore 里有链接记录）。与「开关是否打开」是两件事。 */
  paired: boolean;
  /** 开关是否打开。 */
  enabled: boolean;
  phase: DesktopPhase;
  deviceName: string | null;
  baseUrl: string | null;
  deviceId: string | null;
  pairedAt: string | null;
  /** 局域网发现/配对的实时状态（开关打开时才有内容）。 */
  link: LinkStatus;
  /** 远程项目缓存：首页选择器直接用，避免每次点开都等一次网络。 */
  projects: readonly RemoteProject[];
  projectsLoading: boolean;
  projectsError: string | null;
  lastSyncAt: number | null;
  error: string | null;

  hydrate: () => Promise<void>;
  /** 打开/关闭「接受服务端连接」。 */
  setEnabled: (next: boolean) => Promise<void>;
  /** 断开配对：删掉设备令牌与地址。 */
  unlink: () => Promise<void>;
  /** 拿一个可用的远程客户端；未配对时返回 null（绝不抛错）。 */
  client: () => Promise<RemoteAgentClient | null>;
  refreshProjects: (refresh?: boolean) => Promise<void>;
  /** 配对成功后调用：重建记忆装配并拉一次项目。 */
  afterPaired: () => Promise<void>;
  clearError: () => void;
  reset: () => void;
}

function clientFor(link: DesktopLink): RemoteAgentClient {
  return new RemoteAgentClient({ link });
}

const EMPTY_LINK: LinkStatus = {
  phase: 'off',
  link: null,
  beacon: null,
  challenge: null,
  message: null,
  candidates: [],
};

/** 只在内存里持有，绝不进 state。 */
let cachedLink: DesktopLink | null = null;
let appStateSubscribed = false;

function phaseFor(status: LinkStatus, paired: boolean): DesktopPhase {
  if (status.challenge !== null) return 'connecting';
  switch (status.phase) {
    case 'connected':
      return 'online';
    case 'scanning':
    case 'announcing':
    case 'waiting':
    case 'pairing':
    case 'connecting':
      return paired ? 'online' : 'connecting';
    case 'error':
      return 'offline';
    default:
      return paired ? 'online' : 'not_paired';
  }
}

export const useDesktopLinkStore = create<DesktopLinkState>((set, get) => {
  const readLink = async (): Promise<DesktopLink | null> => {
    if (cachedLink !== null) return cachedLink;
    try {
      const link = await getDesktopLinkStore().then((store) => store.readLink());
      cachedLink = link;
      return link;
    } catch {
      return null;
    }
  };

  const applyLink = (link: DesktopLink | null) => {
    cachedLink = link;
    set({
      paired: link !== null,
      deviceName: link?.deviceName ?? null,
      baseUrl: link?.baseUrl ?? null,
      deviceId: link?.deviceId ?? null,
      pairedAt: link?.pairedAt ?? null,
      phase: link === null ? 'not_paired' : 'online',
    });
  };

  return {
    paired: false,
    enabled: false,
    phase: 'unknown',
    deviceName: null,
    baseUrl: null,
    deviceId: null,
    pairedAt: null,
    link: EMPTY_LINK,
    projects: [],
    projectsLoading: false,
    projectsError: null,
    lastSyncAt: null,
    error: null,

    hydrate: async () => {
      const link = await readLink();
      applyLink(link);
      if (link !== null) {
        void syncModelsWithDesktop();
      }
      if (!appStateSubscribed && typeof AppState?.addEventListener === 'function') {
        appStateSubscribed = true;
        AppState.addEventListener('change', (nextState) => {
          if (nextState === 'active' && cachedLink !== null) {
            void syncModelsWithDesktop();
          }
        });
      }
      // 开关的持久状态没单独存：它是「运行时是否在广播」这件事，重启后回到关闭
      // 才是对的（否则用户上次开过，这次一启动手机就在局域网里广播而没人知道）。
      const runtime = getDiscoveryRuntime();
      set({ link: runtime.getStatus() });
      runtime.subscribe((next) => {
        const paired = cachedLink !== null;
        set({ link: { ...next }, phase: phaseFor(next, paired) });
        if (next.phase === 'connected' && next.link !== null && cachedLink === null) {
          cachedLink = next.link;
          set({
            paired: true,
            deviceName: next.link.deviceName,
            baseUrl: next.link.baseUrl,
            deviceId: next.link.deviceId,
            pairedAt: next.link.pairedAt,
            enabled: true,
          });
          void get().afterPaired();
        }
      });
    },

    setEnabled: async (next) => {
      if (next === get().enabled) return;
      set({ enabled: next, error: null });
      const runtime = getDiscoveryRuntime();
      if (next) {
        await runtime.start();
      } else {
        await runtime.stop();
        set({ link: runtime.getStatus(), phase: cachedLink === null ? 'not_paired' : 'online' });
      }
    },

    unlink: async () => {
      const runtime = getDiscoveryRuntime();
      if (get().enabled) {
        await runtime.stop();
        set({ enabled: false });
      }
      await runtime.forget();
      await getDesktopLinkStore().then((store) => store.clearLink());
      applyLink(null);
      set({ projects: [], projectsError: null, link: EMPTY_LINK });
      // 记忆层要把远端撤掉，否则关掉连接后聊天还在往电脑端发。
      try {
        await refreshUnifiedMemory();
      } catch (error) {
        logger.warn('解除配对后重建记忆装配失败', {
          message: error instanceof Error ? error.message : String(error),
        });
      }
    },

    client: async () => {
      const link = await readLink();
      return link === null ? null : clientFor(link);
    },

    refreshProjects: async (refresh = false) => {
      const client = await get().client();
      if (client === null) {
        set({ projects: [], projectsError: null, projectsLoading: false });
        return;
      }
      set({ projectsLoading: true, projectsError: null });
      try {
        const wasOffline = get().phase === 'offline';
        const list = await client.listProjects(refresh);
        set({
          projects: list.projects,
          projectsLoading: false,
          projectsError: null,
          phase: 'online',
          lastSyncAt: Date.now(),
        });
        if (wasOffline) {
          void syncModelsWithDesktop();
        }
      } catch (error) {
        const message = error instanceof Error ? error.message : '无法读取远程项目。';
        set({ projectsLoading: false, projectsError: message });
        // A stale device token is the one failure the user can actually fix, and the
        // only one worth flipping the phase for; a Wi-Fi hiccup should leave the cached
        // list on screen instead of blanking it.
        if (error instanceof RemoteError && error.code === 'unauthorized') {
          set({ phase: 'offline' });
        }
      }
    },

    afterPaired: async () => {
      try {
        await refreshUnifiedMemory();
      } catch (error) {
        logger.warn('配对后重建记忆装配失败', {
          message: error instanceof Error ? error.message : String(error),
        });
      }
      await get().refreshProjects();
      void syncModelsWithDesktop({ force: true });
    },

    clearError: () => set({ error: null }),

    reset: () => {
      cachedLink = null;
      set({
        paired: false,
        enabled: false,
        phase: 'unknown',
        deviceName: null,
        baseUrl: null,
        deviceId: null,
        pairedAt: null,
        link: EMPTY_LINK,
        projects: [],
        projectsLoading: false,
        projectsError: null,
        lastSyncAt: null,
        error: null,
      });
    },
  };
});

/** 仅测试使用：注入内存中的链接，绕开 SecureStore。 */
export function setDesktopLinkForTests(link: DesktopLink | null): void {
  cachedLink = link;
  useDesktopLinkStore.setState({
    paired: link !== null,
    phase: link === null ? 'not_paired' : 'online',
    deviceName: link?.deviceName ?? null,
    baseUrl: link?.baseUrl ?? null,
    deviceId: link?.deviceId ?? null,
  });
}
