import { logger } from '@/utils/logger';

/**
 * API Key 专用存储边界。
 *
 * 规则（T1.5 指令第五节）：
 * - 运行时使用 expo-secure-store（iOS Keychain），SQLite 只保存 Provider 元数据；
 * - Key 不写入 Zustand 持久化状态、普通 Logger、异常堆栈或测试快照；
 * - 删除 Provider 时同步删除对应密钥。
 *
 * 本模块是唯一允许 import expo-secure-store 的位置。
 */

export const KEY_STORAGE_PREFIX = 'jarvisai.apikey.';

/** 与 expo-secure-store 签名一致的抽象，便于测试注入。 */
export interface SecureKeyValueStore {
  getItemAsync(key: string): Promise<string | null>;
  setItemAsync(key: string, value: string): Promise<void>;
  deleteItemAsync(key: string): Promise<void>;
}

function storageKey(providerId: string): string {
  return `${KEY_STORAGE_PREFIX}${providerId}`;
}

export class SecureKeyStore {
  constructor(private readonly backend: SecureKeyValueStore) {}

  async saveApiKey(providerId: string, key: string): Promise<void> {
    const trimmed = key.trim();
    if (trimmed.length === 0) {
      throw new Error('API Key 不能为空。');
    }
    await this.backend.setItemAsync(storageKey(providerId), trimmed);
  }

  async readApiKey(providerId: string): Promise<string | null> {
    const value = await this.backend.getItemAsync(storageKey(providerId));
    return value === null || value.length === 0 ? null : value;
  }

  async hasApiKey(providerId: string): Promise<boolean> {
    return (await this.readApiKey(providerId)) !== null;
  }

  /**
   * 安全替换：先写入新值再返回，失败时保留旧值。不删除后写入，
   * 避免“写新失败 + 旧值已删”的窗口。
   */
  async replaceApiKey(providerId: string, key: string): Promise<void> {
    await this.saveApiKey(providerId, key);
  }

  async deleteApiKey(providerId: string): Promise<void> {
    await this.backend.deleteItemAsync(storageKey(providerId));
  }
}

/**
 * JME API Token 专用存储（JME-6）。
 *
 * 与 Provider API Key 隔离：独立的 SecureStore key，独立读写接口。
 * 不写入 SQLite、Zustand、日志或错误信息；本模块仍是唯一 import
 * expo-secure-store 的位置。
 */
export const JME_TOKEN_STORAGE_KEY = 'jarvisai.jme.token';

export class JmeTokenStore {
  constructor(private readonly backend: SecureKeyValueStore) {}

  async saveJmeToken(token: string): Promise<void> {
    const trimmed = token.trim();
    if (trimmed.length === 0) {
      throw new Error('JME Token 不能为空。');
    }
    await this.backend.setItemAsync(JME_TOKEN_STORAGE_KEY, trimmed);
  }

  async readJmeToken(): Promise<string | null> {
    const value = await this.backend.getItemAsync(JME_TOKEN_STORAGE_KEY);
    return value === null || value.length === 0 ? null : value;
  }

  async deleteJmeToken(): Promise<void> {
    await this.backend.deleteItemAsync(JME_TOKEN_STORAGE_KEY);
  }

  async hasJmeToken(): Promise<boolean> {
    return (await this.readJmeToken()) !== null;
  }
}

let jmeTokenStoreInstance: JmeTokenStore | null = null;

export async function getJmeTokenStore(): Promise<JmeTokenStore> {
  if (jmeTokenStoreInstance === null) {
    const secureStore = await import('expo-secure-store');
    jmeTokenStoreInstance = new JmeTokenStore(
      secureStore as unknown as SecureKeyValueStore,
    );
  }
  return jmeTokenStoreInstance;
}

/** 仅测试使用：替换 JME Token 存储。 */
export function setJmeTokenStore(backend: JmeTokenStore | null): void {
  jmeTokenStoreInstance = backend;
}

/**
 * PC-BRIDGE-01：电脑工作台令牌专用存储。
 *
 * 独立 SecureStore 键，与 Provider Key / JME Token 隔离。令牌绝不写入
 * SQLite、日志、错误信息或 URL；地址由 app_settings 的 pc_bridge.config 保存。
 */
export const PC_BRIDGE_TOKEN_STORAGE_KEY = 'jarvisai.pc-bridge.token';

export class PcBridgeTokenStore {
  constructor(private readonly backend: SecureKeyValueStore) {}

  async savePcBridgeToken(token: string): Promise<void> {
    const trimmed = token.trim();
    if (trimmed.length === 0) {
      throw new Error('PC Bridge 令牌不能为空。');
    }
    await this.backend.setItemAsync(PC_BRIDGE_TOKEN_STORAGE_KEY, trimmed);
  }

  async readPcBridgeToken(): Promise<string | null> {
    const value = await this.backend.getItemAsync(PC_BRIDGE_TOKEN_STORAGE_KEY);
    return value === null || value.length === 0 ? null : value;
  }

  async deletePcBridgeToken(): Promise<void> {
    await this.backend.deleteItemAsync(PC_BRIDGE_TOKEN_STORAGE_KEY);
  }

  async hasPcBridgeToken(): Promise<boolean> {
    return (await this.readPcBridgeToken()) !== null;
  }
}

let pcBridgeTokenStoreInstance: PcBridgeTokenStore | null = null;

export async function getPcBridgeTokenStore(): Promise<PcBridgeTokenStore> {
  if (pcBridgeTokenStoreInstance === null) {
    const secureStore = await import('expo-secure-store');
    pcBridgeTokenStoreInstance = new PcBridgeTokenStore(
      secureStore as unknown as SecureKeyValueStore,
    );
  }
  return pcBridgeTokenStoreInstance;
}

/** 仅测试使用：替换电脑工作台令牌存储。 */
export function setPcBridgeTokenStore(backend: PcBridgeTokenStore | null): void {
  pcBridgeTokenStoreInstance = backend;
}

let secureStoreInstance: SecureKeyStore | null = null;

/**
 * 运行时单例。expo-secure-store 延迟 import，保证 Node 测试环境
 * 不加载原生模块。
 */
export async function getSecureKeyStore(): Promise<SecureKeyStore> {
  if (secureStoreInstance === null) {
    const secureStore = await import('expo-secure-store');
    secureStoreInstance = new SecureKeyStore(secureStore as unknown as SecureKeyValueStore);
  }
  return secureStoreInstance;
}

/** 仅测试使用：替换 SecureStore 后端。 */
export function setSecureKeyStore(backend: SecureKeyStore | null): void {
  secureStoreInstance = backend;
}

/**
 * UI 展示用脱敏：保留前 4 位与末 4 位，中间以 • 代替。
 * 任何日志路径不得使用本函数的“完整密钥”输入，只允许使用返回值。
 */
export function maskKey(key: string): string {
  const trimmed = key.trim();
  if (trimmed.length === 0) {
    return '';
  }
  if (trimmed.length <= 8) {
    return '•'.repeat(trimmed.length);
  }
  return `${trimmed.slice(0, 4)}${'•'.repeat(Math.min(12, trimmed.length - 8))}${trimmed.slice(-4)}`;
}

/** 供错误上报使用：确认字符串中不携带可识别的密钥形态。 */
export function assertNoSecret(material: string, key: string | null): void {
  if (key !== null && key.length > 0 && material.includes(key)) {
    // 防御性兜底：正常路径不该走到这里。只记录脱敏事件，不输出原文。
    logger.error('Secret material detected in error output; suppressed.', null);
    throw new Error('内部错误：输出包含敏感信息，已拦截。');
  }
}
