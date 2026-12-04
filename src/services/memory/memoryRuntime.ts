/**
 * V2-UNIFIED 模块 A / Lane 1B：统一记忆服务的运行期装配。
 *
 * 与 ``jmeProvider.ts`` 的分工：
 * - ``jmeProvider`` 是 v1 的「外部 JME HTTP 客户端」装配，保留不动；
 * - 本模块装的是 v2 的**统一入口**：本机 SQLite + 电脑端内置 JME，一套接口。
 *
 * 三条装配约束：
 * 1. 数据库按需打开（``getDatabase()`` 自带迁移），未用记忆功能时不碰磁盘；
 * 2. 令牌每次请求现取（``tokenStore.readJmeToken()``），不缓存到实例字段；
 * 3. 未配对（无地址或无令牌）时 ``remote`` 为 null，服务直接走本机，
 *    不会因为缺配置而抛错。
 */
import { AppState, type AppStateStatus } from 'react-native';
import { getDatabase } from '@/services/database/connection';
import {
  getDesktopLinkStore,
  getJmeTokenStore,
} from '@/services/security/apiKeyStore';
import {
  getProviderRepository,
  initializeProviderRepository,
} from '@/services/repositories/providerRepositoryProvider';
import type { JmeSettings } from '@/types/jme';
import { LocalAppJmeProvider } from './localAppJmeProvider';
import { RemoteDesktopJmeProvider } from './remoteDesktopJmeProvider';
import { UnifiedJmeService, getUnifiedJmeService, setUnifiedJmeService } from './unifiedJmeService';

let building: Promise<AssembledMemoryRuntime> | null = null;
let generation = 0;
let appStateSubscription: { remove: () => void } | null = null;

function ensureForegroundSyncListener(): void {
  if (appStateSubscription !== null || typeof AppState?.addEventListener !== 'function') {
    return;
  }
  appStateSubscription = AppState.addEventListener('change', (nextState: AppStateStatus) => {
    if (nextState !== 'active') {
      return;
    }
    const service = getUnifiedJmeService();
    if (service !== null) {
      service.scheduleSync();
    }
  });
}

export interface AssembledMemoryRuntime {
  service: UnifiedJmeService;
  local: LocalAppJmeProvider;
  remote: RemoteDesktopJmeProvider | null;
  /** 远端连接来自哪条路径；null 表示只有本机。 */
  remoteSource: 'desktop_link' | 'jme_settings' | null;
}

async function readSettings(): Promise<JmeSettings | null> {
  try {
    const repository =
      getProviderRepository() ?? (await initializeProviderRepository());
    return await repository.getJmeSettings();
  } catch {
    // 设置读不出来不等于记忆不可用：本机后端仍然能工作。
    return null;
  }
}

async function assemble(): Promise<AssembledMemoryRuntime> {
  const db = await getDatabase();
  const local = new LocalAppJmeProvider({ db });

  const settings = await readSettings();
  let remote: RemoteDesktopJmeProvider | null = null;
  let remoteSource: AssembledMemoryRuntime['remoteSource'] = null;

  // 优先用**配对得到的设备连接**：它是用户在设置里那一个开关控的东西，
  // 也是唯一带“断开”按钮的连接。旧的 JME 手工配置只在没有配对时兜底，
  // 否则用户关掉开关后记忆还会偷偷走网络。
  const link = await getDesktopLinkStore().then((store) => store.readLink()).catch(() => null);
  if (link !== null) {
    remote = new RemoteDesktopJmeProvider({
      baseUrl: link.baseUrl,
      timeoutMs: settings?.timeoutMs,
      getToken: async () => link.deviceToken,
    });
    remoteSource = 'desktop_link';
  } else {
    const baseUrl = settings?.baseUrl?.trim() ?? '';
    if (baseUrl.length > 0) {
      const tokenStore = await getJmeTokenStore();
      const hasToken = await tokenStore.hasJmeToken();
      if (hasToken) {
        remote = new RemoteDesktopJmeProvider({
          baseUrl,
          timeoutMs: settings?.timeoutMs,
          // 每次请求现取，避免令牌轮换后仍用旧值。
          getToken: () => tokenStore.readJmeToken(),
        });
        remoteSource = 'jme_settings';
      }
    }
  }

  const service = new UnifiedJmeService({ local, remote });
  return { service, local, remote, remoteSource };
}

/**
 * 取统一记忆服务。首次调用会装配；并发调用共享同一次装配。
 * 装配失败不缓存失败结果 —— 下次调用会重试，而不是永久坏掉。
 */
export async function initializeUnifiedMemory(): Promise<AssembledMemoryRuntime> {
  if (building !== null) {
    return building;
  }
  const current = generation;
  const pending = assemble().then((runtime) => {
    if (generation === current) {
      setUnifiedJmeService(runtime.service);
      ensureForegroundSyncListener();
      if (runtime.remote !== null) {
        runtime.service.scheduleSync();
      }
    }
    return runtime;
  });
  building = pending;
  try {
    return await pending;
  } catch (error) {
    if (generation === current) {
      building = null;
    }
    throw error;
  }
}

/** 设置变化（配对成功、改地址、清令牌）后重建，并作废在途装配。 */
export async function refreshUnifiedMemory(): Promise<AssembledMemoryRuntime> {
  generation += 1;
  building = null;
  getUnifiedJmeService()?.invalidate?.();
  setUnifiedJmeService(null);
  return initializeUnifiedMemory();
}

/** 仅测试使用。 */
export function setMemoryRuntimeForTests(next: UnifiedJmeService | null): void {
  generation += 1;
  building = null;
  getUnifiedJmeService()?.invalidate?.();
  setUnifiedJmeService(next);
}

/** 当前装配好的服务；尚未装配时为 null（绝不隐式触发装配）。 */
export async function getUnifiedMemoryService(): Promise<UnifiedJmeService | null> {
  const runtime = await initializeUnifiedMemory();
  return runtime.service;
}
