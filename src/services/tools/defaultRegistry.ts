/**
 * AGENT-TOOLS-01：默认工具集装配。
 *
 * 引擎只依赖 ToolRegistry；后续新增工具在这里注册即可，
 * 不需要改 Agent 循环。
 */

import type { ProviderRepository } from '@/services/repositories/contracts';
import type { SecureKeyStore } from '@/services/security/apiKeyStore';
import { ToolRegistry } from './registry';
import { createWebFetchTool, type FetchLike } from './webFetchTool';
import { createWebSearchTool } from './webSearchTool';
import {
  createPcBridgeStatusTool,
  type PcBridgeConnection,
} from './pcBridgeStatusTool';
import {
  readSearchApiKey,
  readWebSearchSettings,
} from './webSearchSettings';

export interface DefaultToolRegistryDeps {
  providerRepo: ProviderRepository;
  keyStore: SecureKeyStore;
  /** 测试注入；默认使用全局 fetch。 */
  fetchImpl?: FetchLike;
  /**
   * PC-BRIDGE-01：已解析的电脑工作台连接（地址 + 令牌）。
   * 仅在两者都已配置时传入，此时才注册 pc_bridge_status；未配置传 null / 省略。
   */
  pcBridge?: PcBridgeConnection | null;
}

export function createDefaultToolRegistry(
  deps: DefaultToolRegistryDeps,
): ToolRegistry {
  const registry = new ToolRegistry();
  registry.register(
    createWebSearchTool({
      getSettings: () => readWebSearchSettings(deps.providerRepo),
      readProviderKey: (provider) => readSearchApiKey(deps.keyStore, provider),
      ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
    }),
  );
  registry.register(createWebFetchTool(deps.fetchImpl));
  if (deps.pcBridge) {
    registry.register(
      createPcBridgeStatusTool({
        baseUrl: deps.pcBridge.baseUrl,
        token: deps.pcBridge.token,
        ...(deps.fetchImpl === undefined ? {} : { fetchImpl: deps.fetchImpl }),
      }),
    );
  }
  return registry;
}