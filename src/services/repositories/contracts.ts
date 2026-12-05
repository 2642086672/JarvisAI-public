import type { ChatMessage, Conversation } from '@/types/chat';
import type { CostRecord, CostSummary } from '@/types/cost';
import type { Id } from '@/types/jarvis-contracts';
import type { MemoryEntry } from '@/types/memory';
import type {
  NewPersonaInput,
  Persona,
  PersonaUpdateInput,
} from '@/types/persona';
import type {
  FxRate,
  ModelConfig,
  NewModelInput,
  NewPriceInput,
  NewProviderInput,
  PriceEntry,
  ProviderConfig,
  ProviderHealth,
  ProviderUpdateInput,
} from '@/types/provider';
import type { JailbreakProfile } from '@/types/jailbreak';
import type { JaiSettings } from '@/services/jai/types';
import type { JmeSettings } from '@/types/jme';
import type { WebSearchSettings } from '@/services/tools/webSearchSettings';
import type { PcBridgeConfig } from '@/types/bridge';

/**
 * 数据层接口契约。T1.3 曾使用 Zustand 内存数据，T1.4 已由
 * SqliteChatRepository 通过 expo-sqlite 实现聊天持久化。
 *
 * 禁止用 AsyncStorage 或其它方案替代 SQLite 作为聊天持久化后端。
 */
export interface ChatRepository {
  listConversations(): Promise<readonly Conversation[]>;
  getConversation(id: Id): Promise<Conversation | null>;
  insertConversation(conversation: Conversation): Promise<void>;
  updateConversation(conversation: Conversation): Promise<void>;
  deleteConversation(id: Id): Promise<void>;
  listMessages(
    conversationId: Id,
    options?: { limit?: number; beforeMs?: number },
  ): Promise<readonly ChatMessage[]>;
  insertMessage(message: ChatMessage): Promise<void>;
  updateMessage(message: ChatMessage): Promise<void>;
  deleteMessage(id: Id): Promise<void>;
}

export interface ChatSnapshot {
  conversations: readonly Conversation[];
  messagesByConversation: Record<Id, ChatMessage[]>;
}

/**
 * T1.4 atomic operations used by the chat store. These methods exist only on
 * the SQLite implementation; the base ChatRepository interface remains valid
 * for future alternative implementations.
 */
export interface ChatPersistenceRepository extends ChatRepository {
  loadSnapshot(): Promise<ChatSnapshot>;
  appendMessageAndUpdateConversation(
    message: ChatMessage,
    conversation: Conversation,
  ): Promise<void>;
  updateMessageAndConversation(
    message: ChatMessage,
    conversation: Conversation,
  ): Promise<void>;
  deleteMessageAndUpdateConversation(
    messageId: Id,
    conversation: Conversation,
  ): Promise<void>;
  truncateMessagesFromAndUpdateConversation(
    conversationId: Id,
    messageId: Id,
    conversation: Conversation,
  ): Promise<void>;
}

export function isChatPersistenceRepository(
  repository: ChatRepository,
): repository is ChatPersistenceRepository {
  const candidate = repository as Partial<ChatPersistenceRepository>;
  return (
    typeof candidate.loadSnapshot === 'function' &&
    typeof candidate.appendMessageAndUpdateConversation === 'function' &&
    typeof candidate.updateMessageAndConversation === 'function' &&
    typeof candidate.deleteMessageAndUpdateConversation === 'function' &&
    typeof candidate.truncateMessagesFromAndUpdateConversation === 'function'
  );
}

export interface MemoryRepository {
  list(): Promise<readonly MemoryEntry[]>;
  insert(memory: MemoryEntry): Promise<void>;
  update(memory: MemoryEntry): Promise<void>;
  delete(id: Id): Promise<void>;
}

/**
 * T1.8-B Persona 数据层契约。
 *
 * 内置人格由实现以固定 ID 幂等初始化；删除内置人格必须失败。
 * 人格数据与 Provider / Model / Conversation 无关。
 */
export interface PersonaRepository {
  ensureBuiltins(): Promise<void>;
  listPersonas(): Promise<readonly Persona[]>;
  getPersona(id: Id): Promise<Persona | null>;
  getActivePersona(): Promise<Persona | null>;
  getDefaultPersona(): Promise<Persona | null>;
  createPersona(input: NewPersonaInput): Promise<Persona>;
  updatePersona(input: PersonaUpdateInput): Promise<void>;
  deletePersona(id: Id): Promise<void>;
  setActivePersona(id: Id): Promise<void>;
  resetToDefaultPersona(): Promise<Persona>;
}

export interface CostRepository {
  getSummary(periodKey: string): Promise<CostSummary>;
  listRecords(limit?: number): Promise<readonly CostRecord[]>;
}

/**
 * T1.5 Provider 数据层契约。实现必须复用 v1 的 providers / models /
 * model_prices 表，不创建同类新表。API Key 永不经过本接口。
 */
export interface ProviderRepository {
  listProviders(): Promise<readonly ProviderConfig[]>;
  getProvider(id: Id): Promise<ProviderConfig | null>;
  createProvider(input: NewProviderInput): Promise<ProviderConfig>;
  updateProvider(input: ProviderUpdateInput): Promise<void>;
  deleteProvider(id: Id): Promise<void>;
  setProviderEnabled(id: Id, enabled: boolean): Promise<void>;
  recordProviderHealth(id: Id, health: ProviderHealth): Promise<void>;

  listModels(providerId: Id): Promise<readonly ModelConfig[]>;
  getModel(id: Id): Promise<ModelConfig | null>;
  createModel(input: NewModelInput): Promise<ModelConfig>;
  updateModel(model: ModelConfig, updatedAtOverride?: number): Promise<void>;
  deleteModel(id: Id): Promise<void>;

  /** 追加一个新的价格版本；读取时取 effective_from 最新的一行。 */
  appendPrice(input: NewPriceInput): Promise<PriceEntry>;
  getActivePrice(modelId: Id, atMs?: number): Promise<PriceEntry | null>;

  getDefaultProviderId(): Promise<Id | null>;
  setDefaultProviderId(id: Id | null): Promise<void>;

  /** T1.6：默认模型（route.default_model_id）。 */
  getDefaultModelId(): Promise<Id | null>;
  setDefaultModelId(id: Id | null): Promise<void>;

  /** T1.6：对话 system prompt 与温度（app_settings）。 */
  getChatSystemPrompt(): Promise<string | null>;
  getChatTemperature(): Promise<number | null>;

  /** T1.6.2：最近使用的模型（app_settings JSON，最多 8 个，最新在前）。 */
  getRecentModelIds(): Promise<readonly Id[]>;
  addRecentModelId(id: Id): Promise<readonly Id[]>;

  /** 返回已配置的 USD→CNY 汇率；未配置或非法时返回 null。 */
  getUsdCnyRate(): Promise<FxRate | null>;

  /**
   * JME-6：长期记忆引擎接入设置。持久化在 app_settings（JSON），
   * 不新增表；Token 不在此接口内（只存 SecureStore）。
   */
  getJmeSettings(): Promise<JmeSettings>;
  setJmeSettings(settings: JmeSettings): Promise<void>;

  /**
   * AGENT-TOOLS-01：联网搜索配置（app_settings 键 tools.web_search）。
   * API Key 不在此接口内，只存 SecureStore。
   */
  getWebSearchSettings(): Promise<WebSearchSettings>;
  setWebSearchSettings(settings: WebSearchSettings): Promise<void>;

  /**
   * JB-01：破甲配置（app_settings 键 ai.jailbreak，JSON）。
   * 返回值必须是净化后的完整 profile；坏数据回落 off，不抛错。
   */
  getJailbreakProfile(): Promise<JailbreakProfile>;
  setJailbreakProfile(profile: JailbreakProfile): Promise<void>;

  /**
   * PC-BRIDGE-01：电脑工作台地址（app_settings 键 pc_bridge.config，JSON {baseUrl}）。
   * 令牌不在此接口内，只存 SecureStore。
   */
  getPcBridgeConfig(): Promise<PcBridgeConfig | null>;
  setPcBridgeConfig(config: PcBridgeConfig): Promise<void>;

  /**
   * iOS-REMEDIATION-01 / T03：主题偏好。持久化在 app_settings（键 ui.theme_preference），
   * 不新增表。读取时返回 null 表示未设置或值非法，由调用方回退默认值。
   */
  getThemePreference(): Promise<'system' | 'light' | 'dark' | null>;
  setThemePreference(preference: 'system' | 'light' | 'dark'): Promise<void>;

  /**
   * JME-MEMORY-OVERVIEW-01：本地记忆汇总缓存（app_settings JSON）。
   * 只存派生摘要，不构成第二套记忆库；不新增表。
   */
  getLocalOverviewState(): Promise<string | null>;
  setLocalOverviewState(value: string): Promise<void>;

  /** 桌面端双向模型同步元数据（版本、最近同步时间、软删除 tombstone）。 */
  getModelSyncState?(): Promise<string | null>;
  setModelSyncState?(value: string): Promise<void>;

  /** JAI-01：智能中枢配置（app_settings 键 ai.jai，JSON）。 */
  getJaiSettings?(): Promise<JaiSettings>;
  setJaiSettings?(settings: JaiSettings): Promise<void>;
}
