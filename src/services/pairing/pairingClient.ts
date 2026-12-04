/**
 * DESKTOP-WIN-QR-V1 §3：扫码配对（移动端）。
 *
 * 电脑端生成一个 180 秒一次性二维码，内容是：
 *
 *     jarvisai://pair?v=1&url=<encodeURIComponent(base)>&code=<32 位一次性码>
 *
 * 本模块只做三件事，且顺序固定：
 *
 * 1. `parsePairingUri` —— 纯函数解析 + 校验，绝不联网、绝不读存储；
 * 2. `claimPairingBundle` —— 用一次性码换回服务清单（免 Bearer，码即凭证）；
 * 3. `applyPairingBundle` —— 只把**连接信息**落到既有存储：地址进 app_settings
 *    （pc_bridge.config / jme.baseUrl），令牌进 SecureStore，绝不进 SQLite、日志、
 *    导航参数或二维码本身。
 *
 * 令牌只在此文件的 `applyPairingBundle` 内部从内存交给 store，随即落盘到
 * Keychain；任何返回值、错误信息和日志都不包含令牌原文。
 */

import {
  getJmeTokenStore,
  getPcBridgeTokenStore,
  type JmeTokenStore,
  type PcBridgeTokenStore,
} from '@/services/security/apiKeyStore';
import {
  getProviderRepository,
  initializeProviderRepository,
} from '@/services/repositories/providerRepositoryProvider';
import type { ProviderRepository } from '@/services/repositories/contracts';

/** 与桌面端 `app/services/pairing.py` 保持一致的冻结常量。 */
export const PAIRING_SCHEME = 'jarvisai';
export const PAIRING_HOST = 'pair';
export const PAIRING_VERSION = 1;
export const PAIRING_CODE_LENGTH = 32;
/** 与桌面端 DEFAULT_TTL_SECONDS 一致；仅用于本地提示文案。 */
export const PAIRING_TTL_SECONDS = 180;
export const PAIRING_CLAIM_PATH = '/api/v1/pairing/claim';
export const PAIRING_TIMEOUT_MS = 8_000;

export type PairingServiceKey = 'jme' | 'jkg' | 'bridge';

export interface PairingUri {
  /** 桌面端地址（如 http://192.168.1.23:17890），已去掉末尾斜杠。 */
  baseUrl: string;
  /** 32 位一次性码。只在本次 claim 中使用，不落盘。 */
  code: string;
  version: number;
}

export interface PairingServiceEntry {
  enabled: boolean;
  baseUrl: string;
  /** 只在 claim 响应内出现；绝不写入日志或返回值。 */
  token?: string;
  nodeId?: string;
}

export interface PairingBundle {
  version: number;
  deviceName: string;
  platform: string;
  services: Partial<Record<PairingServiceKey, PairingServiceEntry>>;
}

export type PairingErrorCode =
  | 'invalid_uri'
  | 'unsupported_version'
  | 'invalid_code'
  | 'unreachable'
  | 'timeout'
  | 'code_invalid'
  | 'code_used'
  | 'code_expired'
  | 'locked'
  | 'bad_response'
  | 'storage_failed'
  | 'nothing_to_apply';

export class PairingError extends Error {
  constructor(
    readonly code: PairingErrorCode,
    message: string,
    readonly status: number | null = null,
  ) {
    super(message);
    this.name = 'PairingError';
  }
}

/** 固定中文文案；绝不拼接服务端原文、URL 查询串或令牌。 */
const MESSAGES: Record<PairingErrorCode, string> = {
  invalid_uri: '这不是有效的配对二维码。',
  unsupported_version: '二维码版本过新，请升级 App 后再试。',
  invalid_code: '二维码缺少或损坏了配对码。',
  unreachable: '无法连接电脑，请确认手机与电脑在同一网络。',
  timeout: '连接电脑超时，请检查网络后重试。',
  code_invalid: '配对码无效，请在电脑端重新生成二维码。',
  code_used: '该配对码已被使用，请重新生成。',
  code_expired: '配对码已过期（有效期 180 秒），请重新生成。',
  locked: '尝试次数过多，配对已临时锁定，请在电脑端重新生成。',
  bad_response: '电脑返回了无法识别的数据。',
  storage_failed: '配对信息保存失败，请重试。',
  nothing_to_apply: '二维码里没有勾选任何要同步的服务。',
};

function fail(code: PairingErrorCode, status: number | null = null): never {
  throw new PairingError(code, MESSAGES[code], status);
}

// --------------------------------------------------------------------- parsing

/** RFC 3986 解码；保留 `+` 字面量（它不是 application/x-www-form-urlencoded）。 */
function decodeComponent(raw: string): string | null {
  try {
    return decodeURIComponent(raw.replace(/\+/g, '%2B'));
  } catch {
    return null;
  }
}

function splitQuery(query: string): Map<string, string[]> {
  const out = new Map<string, string[]>();
  for (const part of query.split('&')) {
    if (part.length === 0) continue;
    const eq = part.indexOf('=');
    const rawKey = eq === -1 ? part : part.slice(0, eq);
    const rawValue = eq === -1 ? '' : part.slice(eq + 1);
    const key = decodeComponent(rawKey);
    const value = decodeComponent(rawValue);
    if (key === null || value === null) continue;
    const list = out.get(key);
    if (list === undefined) out.set(key, [value]);
    else list.push(value);
  }
  return out;
}

/**
 * 解析 `jarvisai://pair?v=1&url=…&code=…`。
 *
 * 严格到“多一个 key 就拒绝”：URI 里只允许 `v` / `url` / `code`，任何额外的
 * 参数都可能是试图夹带令牌的变体。纯函数，不联网、不读存储。
 */
export function parsePairingUri(raw: string): PairingUri {
  const text = typeof raw === 'string' ? raw.trim() : '';
  if (text.length === 0 || text.length > 2048) fail('invalid_uri');

  // RN 的 URL 实现对自定义 scheme 的支持参差不齐，按结构手工拆更可靠。
  const schemeEnd = text.indexOf('://');
  if (schemeEnd <= 0) fail('invalid_uri');
  const scheme = text.slice(0, schemeEnd).toLowerCase();
  if (scheme !== PAIRING_SCHEME) fail('invalid_uri');

  const rest = text.slice(schemeEnd + 3);
  const qmark = rest.indexOf('?');
  if (qmark === -1) fail('invalid_uri');
  const authority = rest.slice(0, qmark).replace(/\/+$/, '').toLowerCase();
  if (authority !== PAIRING_HOST) fail('invalid_uri');

  const params = splitQuery(rest.slice(qmark + 1));
  const allowed = new Set(['v', 'url', 'code']);
  for (const key of params.keys()) {
    if (!allowed.has(key)) fail('invalid_uri');
  }

  const rawVersion = params.get('v')?.[0];
  const version = Number(rawVersion);
  if (rawVersion === undefined || !Number.isInteger(version) || version < 1) fail('invalid_uri');
  if (version !== PAIRING_VERSION) fail('unsupported_version');

  const urls = params.get('url') ?? [];
  const codes = params.get('code') ?? [];
  if (urls.length !== 1 || codes.length !== 1) fail('invalid_uri');

  const baseUrl = normalizeBaseUrl(urls[0] as string);
  const code = (codes[0] as string).trim();
  if (!/^[A-Za-z0-9_-]{32}$/.test(code)) fail('invalid_code');

  return { baseUrl, code, version };
}

/**
 * 只接受 http(s)、host[:port]、无路径、无账号密码、无查询串的基地址。
 *
 * 这里不复用 `normalizePcBridgeBaseUrl`：那个函数允许 `http://user:pass@host`
 * （`[^\s/?#]+` 里 `@` 是合法的）。二维码里的地址会写进设置并显示在界面上，
 * 凭据出现在基地址里只可能是有人手工构造的，一律拒绝。
 */
export function normalizeBaseUrl(raw: string): string {
  const text = String(raw ?? '').trim().replace(/\/+$/, '');
  const parts = /^(https?):\/\/([^\s/?#@]+)$/i.exec(text);
  if (parts === null) fail('invalid_uri');

  const scheme = (parts[1] as string).toLowerCase();
  const authority = parts[2] as string;
  const hostPort = /^(\[[0-9a-f:.]+\]|[A-Za-z0-9._-]+)(?::(\d{1,5}))?$/i.exec(authority);
  if (hostPort === null) fail('invalid_uri');

  const port = hostPort[2];
  if (port !== undefined) {
    const value = Number(port);
    if (!Number.isInteger(value) || value < 1 || value > 65535) fail('invalid_uri');
  }
  return `${scheme}://${authority}`;
}

// ---------------------------------------------------------------------- claim

export interface ClaimOptions {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function asText(value: unknown): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function statusToError(status: number): PairingErrorCode {
  switch (status) {
    case 401:
      return 'code_invalid';
    case 410:
      return 'code_used';
    case 429:
      return 'locked';
    default:
      return 'bad_response';
  }
}

/**
 * 只把 **勾选启用** 的服务放进结果。桌面端已按开关裁剪过一次，这里再裁一次：
 * 手机不应该依赖服务端的过滤来保证“没勾选的东西不会落盘”。
 */
export function mapBundle(raw: unknown): PairingBundle {
  const row = asRecord(raw);
  if (row === null) fail('bad_response');

  const servicesRaw = asRecord(row.services);
  if (servicesRaw === null) fail('bad_response');

  const services: PairingBundle['services'] = {};
  for (const key of ['jme', 'jkg', 'bridge'] as const) {
    const entry = asRecord(servicesRaw[key]);
    if (entry === null || entry.enabled !== true) continue;
    const baseUrl = asText(entry.base_url);
    if (baseUrl === null) continue;
    const normalized = normalizeBaseUrl(baseUrl);
    const mapped: PairingServiceEntry = { enabled: true, baseUrl: normalized };
    const token = asText(entry.token);
    if (token !== null) mapped.token = token;
    const nodeId = asText(entry.node_id);
    if (nodeId !== null) mapped.nodeId = nodeId;
    services[key] = mapped;
  }

  if (Object.keys(services).length === 0) fail('nothing_to_apply');

  return {
    version: PAIRING_VERSION,
    deviceName: asText(row.device_name) ?? '',
    platform: asText(row.platform) ?? '',
    services,
  };
}

/**
 * 用一次性码换回服务清单。不携带任何既有令牌——码本身就是凭证。
 *
 * 错误信息全部走固定文案：服务端响应体可能包含注入内容，绝不回显。
 */
export async function claimPairingBundle(
  uri: PairingUri,
  options: ClaimOptions = {},
): Promise<PairingBundle> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? PAIRING_TIMEOUT_MS;
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  let response: Response;
  try {
    response = await fetchImpl(`${uri.baseUrl}${PAIRING_CLAIM_PATH}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ code: uri.code, client_name: 'JarvisAI Mobile' }),
      signal: controller.signal,
    });
  } catch (error) {
    if ((error as Error).name === 'AbortError') fail('timeout');
    fail('unreachable');
  } finally {
    clearTimeout(timer);
  }

  if (!response.ok) {
    fail(statusToError(response.status), response.status);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    fail('bad_response');
  }
  return mapBundle(payload);
}

// ---------------------------------------------------------------------- apply

export interface ApplyResult {
  applied: PairingServiceKey[];
  deviceName: string;
  platform: string;
  /** 手机可以立刻用来验证连通性的地址。 */
  healthUrl: string | null;
}

/**
 * 落盘依赖。生产环境全部省略（走 repository 单例 + SecureStore）；
 * 测试注入替身，避免真的开 SQLite 或写 Keychain。
 */
export interface ApplyDeps {
  repository?: Pick<
    ProviderRepository,
    'getJmeSettings' | 'setJmeSettings' | 'setPcBridgeConfig'
  > | null;
  jmeTokenStore?: Pick<JmeTokenStore, 'saveJmeToken'> | null;
  pcBridgeTokenStore?: Pick<PcBridgeTokenStore, 'savePcBridgeToken'> | null;
}

/**
 * 把配对结果写进既有存储。
 *
 * - JME / JKG：地址写 `jme.baseUrl`，令牌写 JME SecureStore 键；
 *   JKG 复用 JME 的连接信息（同一个进程、同一个令牌，多存一份只会漂移）。
 * - Bridge：地址写 `pc_bridge.config`，令牌写 PC Bridge SecureStore 键。
 *
 * 写顺序：先落地址、再落令牌。地址写成功而令牌写失败时，界面会显示
 * “已配置地址、缺少令牌”，这比“令牌指向一个不存在的地址”更容易恢复。
 */
export async function applyPairingBundle(
  bundle: PairingBundle,
  deps: ApplyDeps = {},
): Promise<ApplyResult> {
  const applied: PairingServiceKey[] = [];
  const jme = bundle.services.jme;
  const jkg = bundle.services.jkg;
  const bridge = bundle.services.bridge;

  try {
    if (jme === undefined && jkg === undefined && bridge === undefined) {
      fail('nothing_to_apply');
    }

    const repository =
      deps.repository ??
      getProviderRepository() ??
      (await initializeProviderRepository());

    const jmeTarget = jme ?? jkg;
    if (jmeTarget !== undefined) {
      const current = await repository.getJmeSettings();
      await repository.setJmeSettings({
        ...current,
        enabled: true,
        baseUrl: jmeTarget.baseUrl,
      });
      const token = jme?.token ?? jkg?.token;
      if (token !== undefined && token.length > 0) {
        const store = deps.jmeTokenStore ?? (await getJmeTokenStore());
        await store.saveJmeToken(token);
      }
      applied.push('jme');
      if (jkg !== undefined) applied.push('jkg');
    }

    if (bridge !== undefined) {
      // 只存规范化后的地址；对 `base_url` 的合法性在这里再兜一次底。
      const normalized = normalizeBaseUrl(bridge.baseUrl);
      await repository.setPcBridgeConfig({ baseUrl: normalized });
      if (bridge.token !== undefined && bridge.token.length > 0) {
        const store = deps.pcBridgeTokenStore ?? (await getPcBridgeTokenStore());
        await store.savePcBridgeToken(bridge.token);
      }
      applied.push('bridge');
    }
  } catch (error) {
    if (error instanceof PairingError) throw error;
    fail('storage_failed');
  }

  if (applied.length === 0) fail('nothing_to_apply');

  return {
    applied,
    deviceName: bundle.deviceName,
    platform: bundle.platform,
    healthUrl: jme !== undefined || jkg !== undefined ? (jme ?? jkg)?.baseUrl ?? null : null,
  };
}

/**
 * 配对后的连通性自检；只用于界面提示，失败不抛错。
 * 返回 `true` 表示该服务在 2 秒内给出了任何 HTTP 响应（401 也算“可达”）。
 */
export async function verifyPairedServices(
  bundle: PairingBundle,
  options: { fetchImpl?: typeof fetch; timeoutMs?: number } = {},
): Promise<Partial<Record<PairingServiceKey, boolean>>> {
  const fetchImpl = options.fetchImpl ?? fetch;
  const timeoutMs = options.timeoutMs ?? 2_000;
  const out: Partial<Record<PairingServiceKey, boolean>> = {};

  const probe = async (key: PairingServiceKey, baseUrl: string, path: string) => {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), timeoutMs);
    try {
      await fetchImpl(`${baseUrl}${path}`, {
        method: 'GET',
        headers: { Accept: 'application/json' },
        signal: controller.signal,
      });
      out[key] = true;
    } catch {
      out[key] = false;
    } finally {
      clearTimeout(timer);
    }
  };

  const tasks: Promise<void>[] = [];
  const jme = bundle.services.jme ?? bundle.services.jkg;
  if (jme !== undefined) tasks.push(probe('jme', jme.baseUrl, '/api/v1/health'));
  if (bundle.services.bridge !== undefined) {
    tasks.push(probe('bridge', bundle.services.bridge.baseUrl, '/api/v1/health'));
  }
  await Promise.all(tasks);
  return out;
}
