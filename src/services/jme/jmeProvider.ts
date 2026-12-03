import { logger } from '@/utils/logger';
import { DEFAULT_JME_SETTINGS, type JmeHealthStatus, type JmeSettings } from '@/types/jme';
import {
  JmeClient,
  JmeClientError,
  type JmeClientErrorCode,
} from './jmeClient';
import { MemoryExtractionService } from './memoryExtractionService';
import {
  MemoryRetrievalService,
  type MemoryRetrievalInput,
  type MemoryRetrievalResult,
  type UsedMemory,
} from './memoryRetrievalService';
import type { JmeTokenStore } from '@/services/security/apiKeyStore';
import { getJmeTokenStore } from '@/services/security/apiKeyStore';
import {
  getProviderRepository,
  initializeProviderRepository,
} from '@/services/repositories/providerRepositoryProvider';

/**
 * JME 运行期装配（JME-6）。
 *
 * - 单例；测试可注入；
 * - 设置变化时由设置页调用 refreshJmeRuntime() 重建客户端与服务；
 * - Token 只从 SecureStore 读取，不进入本模块的任何持久化字段。
 */

export interface JmeRuntime {
  client: JmeClient;
  tokenStore: JmeTokenStore;
  retrieval: MemoryRetrievalService;
  extraction: MemoryExtractionService;
  getSettings: () => Promise<JmeSettings>;
}

let runtime: JmeRuntime | null = null;
let initialization: Promise<JmeRuntime> | null = null;
/**
 * 构建代次。refreshJmeRuntime() / setJmeRuntime() 会递增它，
 * 使已经开始但尚未完成的旧构建结果失效，避免旧配置覆盖新 Runtime。
 */
let generation = 0;

export function getJmeRuntime(): JmeRuntime | null {
  return runtime;
}

/** 测试注入点。注入同样使在途构建失效。 */
export function setJmeRuntime(next: JmeRuntime | null): void {
  generation += 1;
  runtime = next;
  initialization = null;
}

async function readSettings(repository: {
  getJmeSettings(): Promise<JmeSettings>;
}): Promise<JmeSettings> {
  try {
    return await repository.getJmeSettings();
  } catch (error) {
    logger.warn('JME settings read failed; using defaults');
    return { ...DEFAULT_JME_SETTINGS };
  }
}

async function buildRuntime(): Promise<JmeRuntime> {
  const tokenStore = await getJmeTokenStore();
  const repository =
    getProviderRepository() ?? (await initializeProviderRepository());
  const getSettings = () => readSettings(repository);
  const settings = await getSettings();
  const client = new JmeClient({
    baseUrl: settings.baseUrl,
    timeoutMs: settings.timeoutMs,
  });
  return {
    client,
    tokenStore,
    getSettings,
    retrieval: new MemoryRetrievalService({
      client,
      getToken: () => tokenStore.readJmeToken(),
      getSettings,
    }),
    extraction: new MemoryExtractionService({
      client,
      getToken: () => tokenStore.readJmeToken(),
      getSettings,
    }),
  };
}

export async function initializeJmeRuntime(): Promise<JmeRuntime> {
  if (runtime !== null) {
    return runtime;
  }
  // 并发调用共享同一个构建 Promise；buildRuntime() 只会执行一次。
  if (initialization !== null) {
    return initialization;
  }

  const currentGeneration = generation;
  const pending = (async () => {
    const built = await buildRuntime();
    // 只有当前代次才允许发布：refresh 期间完成的旧构建不能覆盖新 Runtime。
    if (generation === currentGeneration) {
      runtime = built;
      initialization = null;
    }
    return built;
  })();
  initialization = pending;

  try {
    return await pending;
  } catch (error) {
    // 只清理属于自己的失败 Promise，不误清 refresh 后启动的新构建，
    // 从而保证下一次 initializeJmeRuntime() 会真正重新构建。
    if (generation === currentGeneration && initialization === pending) {
      initialization = null;
    }
    throw error;
  }
}

/** 设置变化后重建客户端与服务。 */
export async function refreshJmeRuntime(): Promise<JmeRuntime> {
  // 先让在途构建失效，再丢弃旧实例；新构建会读取最新的持久化设置。
  generation += 1;
  runtime = null;
  initialization = null;
  const built = await initializeJmeRuntime();
  // 期间若又发生一次 refresh，返回当前生效实例，避免调用方持有过期对象。
  return runtime ?? built;
}

export interface ChatMemoryProvider {
  retrieve(
    input: MemoryRetrievalInput,
  ): Promise<MemoryRetrievalResult | null>;
}

export type { MemoryRetrievalResult, UsedMemory };

/**
 * 供 ChatEngine 使用的检索入口。始终返回可用对象；
 * JME 未初始化或已关闭时 retrieve 返回 null，不阻断聊天。
 */
export function getMemoryProvider(): ChatMemoryProvider {
  return {
    retrieve: (input) =>
      runtime !== null ? runtime.retrieval.retrieve(input) : Promise.resolve(null),
  };
}

export type JmeHealthFailureCode =
  | 'disabled'
  | 'missing_token'
  | 'unreachable'
  | JmeClientErrorCode;

export type JmeHealthResult =
  | { ok: true; status: JmeHealthStatus }
  | { ok: false; code: JmeHealthFailureCode };

/** 健康检查：供设置页显示连接状态；失败返回脱敏错误码。 */
export async function checkJmeHealth(): Promise<JmeHealthResult> {
  try {
    const current = runtime ?? (await initializeJmeRuntime());
    const settings = await current.getSettings();
    if (!settings.enabled) {
      return { ok: false, code: 'disabled' };
    }
    const token = await current.tokenStore.readJmeToken();
    if (token === null) {
      return { ok: false, code: 'missing_token' };
    }
    const status = await current.client.health(token);
    return { ok: true, status };
  } catch (error) {
    const code =
      error instanceof JmeClientError ? error.code : 'unreachable';
    logger.warn('JME health check failed', { code });
    return { ok: false, code };
  }
}