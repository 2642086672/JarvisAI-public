import type { ChatEngine } from './chatEngine';

let engine: ChatEngine | null = null;
let initialization: Promise<ChatEngine> | null = null;

export function getChatEngine(): ChatEngine | null {
  return engine;
}

/** Injection point for tests. */
export function setChatEngine(next: ChatEngine | null): void {
  engine = next;
  initialization = null;
}

/**
 * 真实对话引擎单例。依赖：Provider 仓储、SecureStore、预算守护、
 * 流式 Adapter（expo/fetch 优先）。首次使用时初始化，避免导入期
 * 触碰原生模块。
 */
export async function initializeChatEngine(): Promise<ChatEngine> {
  if (engine !== null) {
    return engine;
  }
  if (initialization !== null) {
    return initialization;
  }

  initialization = (async () => {
    const [
      { initializeProviderRepository },
      { initializePersonaRepository },
      { getSecureKeyStore },
      { initializeBudgetGuard },
      { OpenAICompatibleAdapter },
      { getStreamFetch },
      { getMemoryProvider, initializeJmeRuntime },
      { RealChatEngine },
      { createDefaultToolRegistry },
      { resolvePcBridgeConnection },
    ] = await Promise.all([
      import('@/services/repositories/providerRepositoryProvider'),
      import('@/services/repositories/personaRepositoryProvider'),
      import('@/services/security/apiKeyStore'),
      import('@/services/budget/budgetProvider'),
      import('@/services/providers/openAICompatibleAdapter'),
      import('@/services/providers/streamFetch'),
      import('@/services/jme/jmeProvider'),
      import('./chatEngine'),
      import('@/services/tools/defaultRegistry'),
      import('@/services/tools/pcBridgeStatusTool'),
    ]);

    const [providerRepo, personaRepo, keyStore, budget, streamFetch] =
      await Promise.all([
        initializeProviderRepository(),
        initializePersonaRepository(),
        getSecureKeyStore(),
        initializeBudgetGuard(),
        getStreamFetch(),
      ]);
    // 首次启动时确保内置人格存在；重复调用是幂等的。
    await personaRepo.ensureBuiltins();

    // PC-BRIDGE-01：仅当地址与令牌都已配置时注册只读 pc_bridge_status；修改配置后需重启。
    const pcBridge = await resolvePcBridgeConnection(providerRepo);

    // JME-6：在这里初始化记忆运行期，使得冷启动后不进入设置页也能检索/提取。
    // 失败时降级为 null，绝不阻断引擎初始化（SecureStore 不可用等场景）。
    await initializeJmeRuntime().catch(() => undefined);

    engine = new RealChatEngine({
      providerRepo,
      keyStore,
      budget,
      adapter: new OpenAICompatibleAdapter(streamFetch),
      personaRepo,
      // JME-6：长期记忆检索入口；未配置时由服务内部降级为 null。
      memoryProvider: getMemoryProvider(),
      // AGENT-TOOLS-01：默认工具集；只有联网开关开启时才会下发 tools。
      // 复用 expo/fetch（支持真正的 3xx 与 ReadableStream），测试环境自动回退全局 fetch。
      toolRegistry: createDefaultToolRegistry({
        providerRepo,
        keyStore,
        fetchImpl: streamFetch,
        pcBridge,
      }),
    });
    return engine;
  })();

  try {
    return await initialization;
  } catch (error) {
    initialization = null;
    throw error;
  }
}

export async function resolveChatEngine(): Promise<ChatEngine> {
  return getChatEngine() ?? initializeChatEngine();
}
