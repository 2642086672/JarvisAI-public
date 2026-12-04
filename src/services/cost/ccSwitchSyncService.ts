import type { SqlDb } from '@/services/database/sqlDb';
import {
  PcBridgeClient,
  PcBridgeError,
  clampCcSwitchLogsLimit,
  clampCcSwitchSummaryDays,
} from '@/services/bridge/bridgeClient';
import type { CostCenterSnapshot, CostRange, CostUsageRecord } from '@/types/cost';
import type {
  CcSwitchAvailabilityReason,
  CcSwitchLogItem,
  CcSwitchLogs,
  CcSwitchSummary,
  CcSwitchSyncResult,
  CcSwitchSyncSettings,
  CostOverviewMerge,
  CostScope,
  CostScopeView,
  LedgerItem,
  MergedCostTotals,
  MergedDailyPoint,
} from '@/types/ccSwitchUsage';
import { MICRO_CNY_PER_CNY } from '@/types/ccSwitchUsage';

/**
 * COST-CCSWITCH-01：电脑端（CC Switch）用量同步、汇率折算与统一账本合并。
 *
 * 职责边界（硬性）：
 * - 本模块**不读取、不写入、不推断** budgetGuard 的拦截结果。100% 硬停
 *   只作用于手机端新请求；电脑端超额、同步失败、数据库缺失都不会产生
 *   任何手机端锁定逻辑。`includeInAlerts` 只是展示开关。
 * - 所有网络失败都折叠成 CcSwitchSyncResult / 固定中文 message，永不 throw；
 *   手机端本地账本（SQLite）始终可读，不被电脑端状态阻塞。
 * - 设置沿用 app_settings 键值表（键 cost.cc_switch_sync），零 DDL、零迁移。
 */

export const CC_SWITCH_SYNC_KEY = 'cost.cc_switch_sync';

/** 汇率的硬合法区间：(0, 100]；常用区间 1..20 只给提示，不阻断保存。 */
export const MAX_USD_TO_CNY_RATE = 100;
export const RECOMMENDED_USD_TO_CNY_RATE_MIN = 1;
export const RECOMMENDED_USD_TO_CNY_RATE_MAX = 20;

export const DEFAULT_USD_TO_CNY_RATE = 7.2;
export const DEFAULT_SYNC_DAYS = 30;
export const DEFAULT_LEDGER_LIMIT = 50;

export const DEFAULT_CC_SWITCH_SYNC_SETTINGS: CcSwitchSyncSettings = {
  enabled: true,
  usdToCnyRate: DEFAULT_USD_TO_CNY_RATE,
  includeInAlerts: false,
};

/** 固定文案（绝不拼接地址、令牌或服务端原文）。 */
export const CC_SWITCH_MESSAGES = {
  notConfigured: '尚未配置电脑工作台地址或令牌。',
  unauthorized: '电脑工作台鉴权失败，请重新填写令牌。',
  timeout: '连接电脑工作台超时，请确认 Bridge 是否运行。',
  unreachable: '无法连接电脑工作台，请确认地址与网络。',
  invalidResponse: '电脑工作台返回了无法识别的数据。',
  network: '同步电脑端用量失败，请稍后重试。',
  disabled: '电脑端用量同步已关闭。',
  dbNotFound: '电脑端未找到 CC Switch 数据库。',
  dbUnavailable: 'CC Switch 数据库当前不可读。',
  unavailable: '电脑端用量统计当前不可用。',
  saveFailed: '保存电脑端同步设置失败，请稍后重试。',
} as const;

function asRecord(value: unknown): Record<string, unknown> | null {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function roundCny(value: number): number {
  if (!Number.isFinite(value)) {
    return 0;
  }
  return Math.round(value * 1_000_000) / 1_000_000;
}

function isUsableRate(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

/** 汇率兜底：非法（0 / 负数 / NaN / Infinity）一律回落默认 7.2。 */
export function normalizeUsdToCnyRate(rate: number | null | undefined): number {
  return isUsableRate(rate) ? rate : DEFAULT_USD_TO_CNY_RATE;
}

function safeCount(value: unknown): number {
  const num = Number(value);
  return Number.isFinite(num) && num >= 0 ? Math.trunc(num) : 0;
}

/** 本地自然日键 YYYY-MM-DD（用于与电脑端 date 字符串对齐）。 */
function localDayKey(epochMs: number): string {
  const date = new Date(epochMs);
  const month = `${date.getMonth() + 1}`.padStart(2, '0');
  const day = `${date.getDate()}`.padStart(2, '0');
  return `${date.getFullYear()}-${month}-${day}`;
}

/* ------------------------------------------------------------------ *
 * 1. 设置：解析 / 校验 / 持久化（app_settings 键值表，零 DDL）
 * ------------------------------------------------------------------ */

export type CcSwitchSyncSettingsValidation =
  | { ok: true; settings: CcSwitchSyncSettings; warning: string | null }
  | { ok: false; message: string };

/**
 * 校验设置输入。非法输入返回中文错误；1..20 之外的合法汇率只给提示。
 */
export function validateCcSwitchSyncSettings(
  input: unknown,
): CcSwitchSyncSettingsValidation {
  const row = asRecord(input);
  if (row === null) {
    return { ok: false, message: '设置数据格式不正确。' };
  }
  const rawRate = row.usdToCnyRate;
  const rate = typeof rawRate === 'number' ? rawRate : Number(rawRate);
  if (!Number.isFinite(rate) || rate <= 0) {
    return { ok: false, message: '汇率必须是大于 0 的数字。' };
  }
  if (rate > MAX_USD_TO_CNY_RATE) {
    return {
      ok: false,
      message: `汇率不能超过 ${MAX_USD_TO_CNY_RATE}。`,
    };
  }
  const warning =
    rate < RECOMMENDED_USD_TO_CNY_RATE_MIN ||
    rate > RECOMMENDED_USD_TO_CNY_RATE_MAX
      ? `汇率超出常用区间 ${RECOMMENDED_USD_TO_CNY_RATE_MIN}–${RECOMMENDED_USD_TO_CNY_RATE_MAX}，请确认是否正确。`
      : null;
  return {
    ok: true,
    settings: {
      enabled: row.enabled !== false,
      usdToCnyRate: rate,
      includeInAlerts: row.includeInAlerts === true,
    },
    warning,
  };
}

/** 解析持久化值；空值 / 坏 JSON / 非法字段一律回落默认（逐字段兜底）。 */
export function parseCcSwitchSyncSettings(
  raw: string | null,
): CcSwitchSyncSettings {
  if (raw === null || raw.trim().length === 0) {
    return { ...DEFAULT_CC_SWITCH_SYNC_SETTINGS };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw) as unknown;
  } catch {
    return { ...DEFAULT_CC_SWITCH_SYNC_SETTINGS };
  }
  const row = asRecord(parsed);
  if (row === null) {
    return { ...DEFAULT_CC_SWITCH_SYNC_SETTINGS };
  }
  const rawRate = row.usdToCnyRate;
  const rate = typeof rawRate === 'number' ? rawRate : Number(rawRate);
  return {
    enabled: typeof row.enabled === 'boolean' ? row.enabled : true,
    usdToCnyRate: isUsableRate(rate) && rate <= MAX_USD_TO_CNY_RATE
      ? rate
      : DEFAULT_USD_TO_CNY_RATE,
    includeInAlerts: row.includeInAlerts === true,
  };
}

export interface CcSwitchSyncSettingsStore {
  read(): Promise<CcSwitchSyncSettings>;
  save(settings: CcSwitchSyncSettings): Promise<void>;
}

/** 读取设置；DB 不可用时返回默认值，绝不 throw。 */
export async function readCcSwitchSyncSettings(
  db: SqlDb,
): Promise<CcSwitchSyncSettings> {
  try {
    const row = await db.getFirstAsync<{ setting_value: string }>(
      'SELECT setting_value FROM app_settings WHERE setting_key = ?',
      [CC_SWITCH_SYNC_KEY],
    );
    return parseCcSwitchSyncSettings(row?.setting_value ?? null);
  } catch {
    return { ...DEFAULT_CC_SWITCH_SYNC_SETTINGS };
  }
}

/**
 * 保存设置：app_settings upsert（value_type='json'），只做数据更新，零 DDL。
 * 调用方应先用 validateCcSwitchSyncSettings 校验；这里再做一次防御性校验。
 */
export async function saveCcSwitchSyncSettings(
  db: SqlDb,
  settings: CcSwitchSyncSettings,
): Promise<void> {
  const checked = validateCcSwitchSyncSettings(settings);
  if (!checked.ok) {
    throw new Error(checked.message);
  }
  await db.runAsync(
    `INSERT INTO app_settings (setting_key, setting_value, value_type, updated_at)
     VALUES (?, ?, 'json', ?)
     ON CONFLICT(setting_key) DO UPDATE
       SET setting_value = excluded.setting_value,
           value_type = excluded.value_type,
           updated_at = excluded.updated_at`,
    [CC_SWITCH_SYNC_KEY, JSON.stringify(checked.settings), Date.now()],
  );
}

export class SqliteCcSwitchSyncSettingsStore implements CcSwitchSyncSettingsStore {
  constructor(private readonly db: SqlDb) {}

  async read(): Promise<CcSwitchSyncSettings> {
    return readCcSwitchSyncSettings(this.db);
  }

  async save(settings: CcSwitchSyncSettings): Promise<void> {
    await saveCcSwitchSyncSettings(this.db, settings);
  }
}

let settingsStoreInstance: CcSwitchSyncSettingsStore | null = null;
let settingsStoreOpening: Promise<CcSwitchSyncSettingsStore> | null = null;

/** 测试注入点；传 null 恢复使用真实数据库（与 costCenterProvider 同风格）。 */
export function setCcSwitchSyncSettingsStore(
  next: CcSwitchSyncSettingsStore | null,
): void {
  settingsStoreInstance = next;
  settingsStoreOpening = null;
}

export async function getCcSwitchSyncSettingsStore(): Promise<CcSwitchSyncSettingsStore> {
  if (settingsStoreInstance !== null) {
    return settingsStoreInstance;
  }
  if (settingsStoreOpening !== null) {
    return settingsStoreOpening;
  }
  settingsStoreOpening = (async () => {
    const [{ getDatabase }] = await Promise.all([
      import('@/services/database/connection'),
    ]);
    const database = await getDatabase();
    const store = new SqliteCcSwitchSyncSettingsStore(database);
    settingsStoreInstance = store;
    return store;
  })();
  try {
    return await settingsStoreOpening;
  } catch (error) {
    settingsStoreOpening = null;
    throw error;
  }
}

/** 运行时读取：任何失败都回落默认值，供 store 的 hydrateSettings 使用。 */
export async function readCcSwitchSyncSettingsRuntime(): Promise<CcSwitchSyncSettings> {
  try {
    const store = await getCcSwitchSyncSettingsStore();
    return await store.read();
  } catch {
    return { ...DEFAULT_CC_SWITCH_SYNC_SETTINGS };
  }
}

/** 运行时保存：失败向上抛，由调用方（store）转成状态与固定文案。 */
export async function saveCcSwitchSyncSettingsRuntime(
  settings: CcSwitchSyncSettings,
): Promise<void> {
  const store = await getCcSwitchSyncSettingsStore();
  await store.save(settings);
}

/* ------------------------------------------------------------------ *
 * 2. 纯函数：三态汇总合并
 * ------------------------------------------------------------------ */

function makeScopeView(
  scope: CostScope,
  totals: MergedCostTotals,
  dailyTrend: readonly MergedDailyPoint[],
): CostScopeView {
  return { scope, totals, dailyTrend };
}

function mobileDayMap(mobile: CostCenterSnapshot | null): Map<string, number> {
  const map = new Map<string, number>();
  for (const point of mobile?.dailyTrend ?? []) {
    const ms = Number(point.dayStartMs);
    if (!Number.isFinite(ms)) {
      continue;
    }
    const key = localDayKey(ms);
    map.set(key, (map.get(key) ?? 0) + Number(point.costMicroCny ?? 0) / MICRO_CNY_PER_CNY);
  }
  return map;
}

type TokenDayBucket = { input: number; output: number; total: number };

function addTokenBucket(
  map: Map<string, TokenDayBucket>,
  key: string,
  input: number,
  output: number,
  total: number,
): void {
  const prev = map.get(key);
  if (prev === undefined) {
    map.set(key, { input, output, total });
    return;
  }
  prev.input += input;
  prev.output += output;
  prev.total += total;
}

function mobileTokenDayMap(mobile: CostCenterSnapshot | null): Map<string, TokenDayBucket> {
  const map = new Map<string, TokenDayBucket>();
  for (const record of mobile?.records ?? []) {
    const ms = Number(record.createdAt);
    if (!Number.isFinite(ms)) {
      continue;
    }
    const input = safeCount(record.inputTokens);
    const output = safeCount(record.outputTokens);
    addTokenBucket(map, localDayKey(ms), input, output, input + output);
  }
  return map;
}

function pcTokenDayMap(cc: CcSwitchSummary | null): Map<string, TokenDayBucket> {
  const map = new Map<string, TokenDayBucket>();
  if (cc === null || !cc.available) {
    return map;
  }
  for (const point of cc.dailyTrend) {
    const key = typeof point.date === 'string' ? point.date.trim() : '';
    if (key.length === 0) {
      continue;
    }
    const input = safeCount(point.inputTokens);
    const output = safeCount(point.outputTokens);
    const cacheRead = safeCount(point.cacheReadTokens);
    const cacheCreation = safeCount(point.cacheCreationTokens);
    const total =
      point.totalTokens !== undefined
        ? safeCount(point.totalTokens)
        : input + output + cacheRead + cacheCreation;
    addTokenBucket(map, key, input, output, total);
  }
  return map;
}

function pcDayMap(cc: CcSwitchSummary | null, rate: number): Map<string, number> {
  const map = new Map<string, number>();
  if (cc === null || !cc.available) {
    return map;
  }
  for (const point of cc.dailyTrend) {
    const key = typeof point.date === 'string' ? point.date.trim() : '';
    if (key.length === 0) {
      continue;
    }
    map.set(key, (map.get(key) ?? 0) + Number(point.totalCostUsd ?? 0) * rate);
  }
  return map;
}

/**
 * 合并手机端快照与电脑端（CC Switch）汇总，输出「全部 / 手机端 / 电脑端」三套视图。
 *
 * - 手机端今日 / 本月：snapshot.today/month.costMicroCny ÷ 1e6（CNY）；
 * - 手机端 range：**近 30 个本地日**口径，取 snapshot.dailyTrend（类型注释为
 *   “最近 30 个本地日”）的 costMicroCny 求和，与电脑端 daily_trend 窗口对齐；
 *   仅当 dailyTrend 缺失或为空（旧快照 / 无流水）时才回落到 snapshot.total
 *   ——此时拿不到 30 天窗口，回落全时金额好过谎报 0，除此以外不使用全时口径；
 * - 电脑端金额：cc.totals.{today,month,range}_usd × 汇率（CNY），range 为后端
 *   同一 30 天窗口；
 * - all = mobile + pc（三套视图逐字段可加，range 亦然）；
 * - dailyTrend 为两侧日期并集，按日期升序，缺失侧补 0，**不截断**；
 * - 金额统一 6 位小数四舍五入；
 * - cc 为 null 或 available:false 时 pc 视图全 0，且 ccSwitchAvailable:false。
 */
export function mergeCostOverview(
  mobile: CostCenterSnapshot | null,
  cc: CcSwitchSummary | null,
  usdToCnyRate: number,
  options: { includeInAlerts?: boolean } = {},
): CostOverviewMerge {
  const rate = normalizeUsdToCnyRate(usdToCnyRate);
  const mobileToday = roundCny(Number(mobile?.today.costMicroCny ?? 0) / MICRO_CNY_PER_CNY);
  const mobileMonth = roundCny(Number(mobile?.month.costMicroCny ?? 0) / MICRO_CNY_PER_CNY);
  const mobileByDay = mobileDayMap(mobile);
  // range 必须与电脑端同为「近 30 天」：用 dailyTrend 的真实流水求和。
  // 回落仅发生在 dailyTrend 缺失/为空时（旧快照、无任何流水），原因见函数注释。
  const mobileTrendTotal = [...mobileByDay.values()].reduce(
    (sum, value) => sum + value,
    0,
  );
  const mobileRange =
    mobileByDay.size > 0
      ? roundCny(mobileTrendTotal)
      : roundCny(Number(mobile?.total.costMicroCny ?? 0) / MICRO_CNY_PER_CNY);
  const mobileRequests = safeCount(mobile?.total.requests);

  const ccAvailable = cc !== null && cc.available;
  const pcToday = ccAvailable ? roundCny(Number(cc.totals.todayUsd ?? 0) * rate) : 0;
  const pcMonth = ccAvailable ? roundCny(Number(cc.totals.monthUsd ?? 0) * rate) : 0;
  const pcRange = ccAvailable ? roundCny(Number(cc.totals.rangeUsd ?? 0) * rate) : 0;
  const pcRequests = ccAvailable ? safeCount(cc.totals.requestCount) : 0;

  const mobileTotals: MergedCostTotals = {
    todayCny: mobileToday,
    monthCny: mobileMonth,
    rangeCny: mobileRange,
    requests: mobileRequests,
  };
  const pcTotals: MergedCostTotals = {
    todayCny: pcToday,
    monthCny: pcMonth,
    rangeCny: pcRange,
    requests: pcRequests,
  };
  const allTotals: MergedCostTotals = {
    todayCny: roundCny(mobileToday + pcToday),
    monthCny: roundCny(mobileMonth + pcMonth),
    rangeCny: roundCny(mobileRange + pcRange),
    requests: mobileRequests + pcRequests,
  };

  const pcByDay = pcDayMap(cc, rate);
  const mobileTokensByDay = mobileTokenDayMap(mobile);
  const pcTokensByDay = pcTokenDayMap(cc);
  const dates = [
    ...new Set([
      ...mobileByDay.keys(),
      ...pcByDay.keys(),
      ...mobileTokensByDay.keys(),
      ...pcTokensByDay.keys(),
    ]),
  ].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const dailyTrend: MergedDailyPoint[] = dates.map((date) => {
    const mobileCny = roundCny(mobileByDay.get(date) ?? 0);
    const pcCny = roundCny(pcByDay.get(date) ?? 0);
    const mTok = mobileTokensByDay.get(date);
    const pTok = pcTokensByDay.get(date);
    const mobileTokens = mTok?.total ?? 0;
    const pcTokens = pTok?.total ?? 0;
    return {
      date,
      mobileCny,
      pcCny,
      totalCny: roundCny(mobileCny + pcCny),
      mobileTokens,
      pcTokens,
      totalTokens: mobileTokens + pcTokens,
      mobileInputTokens: mTok?.input ?? 0,
      mobileOutputTokens: mTok?.output ?? 0,
      pcInputTokens: pTok?.input ?? 0,
      pcOutputTokens: pTok?.output ?? 0,
    };
  });

  return {
    all: makeScopeView('all', allTotals, dailyTrend),
    mobile: makeScopeView('mobile', mobileTotals, dailyTrend),
    pc: makeScopeView('pc', pcTotals, dailyTrend),
    ccSwitchAvailable: ccAvailable,
    usdToCnyRate: rate,
    includePcInAlerts: options.includeInAlerts === true,
  };
}

/** 按 scope 取视图，便于 UI 用变量切换「全部 / 手机端 / 电脑端」。 */
export function selectScopeView(
  merge: CostOverviewMerge,
  scope: CostScope,
): CostScopeView {
  switch (scope) {
    case 'mobile':
      return merge.mobile;
    case 'pc':
      return merge.pc;
    default:
      return merge.all;
  }
}

/* ------------------------------------------------------------------ *
 * 3. 纯函数：统一账本流水合并
 * ------------------------------------------------------------------ */

/** 电脑端 app_type → 可读工具名；未知类型原样回显。 */
const CC_SWITCH_APP_LABELS: Record<string, string> = {
  opencode: 'OpenCode',
  open_code: 'OpenCode',
  opencode_go: 'OpenCode',
  codex: 'Codex',
  claude: 'Claude Code',
  claude_code: 'Claude Code',
  claudecode: 'Claude Code',
  workbuddy: 'WorkBuddy',
  work_buddy: 'WorkBuddy',
  zcode: 'ZCode',
  z_code: 'ZCode',
  dsh: 'DSH',
  deepseek_harness: 'DSH',
  cursor: 'Cursor',
  aider: 'Aider',
  gemini_cli: 'Gemini CLI',
};

export function ccSwitchAppLabel(appType: string | null | undefined): string {
  const raw = typeof appType === 'string' ? appType.trim() : '';
  if (raw.length === 0) {
    return '';
  }
  const key = raw.toLowerCase().replace(/[\s-]+/g, '_');
  return CC_SWITCH_APP_LABELS[key] ?? raw;
}

/**
 * 合并手机端流水与电脑端流水，按时间倒序。
 * - id 带来源前缀，避免两侧撞号；
 * - 手机端 createdAt 已是毫秒，电脑端 createdAt 为秒（×1000）；
 * - 手机端无 USD 原值（costUsd:null），电脑端同时给出 USD 与折算 CNY。
 */
export function mergeLedgerItems(
  mobileLogs: readonly CostUsageRecord[],
  ccLogs: readonly CcSwitchLogItem[],
  usdToCnyRate: number,
): LedgerItem[] {
  const rate = normalizeUsdToCnyRate(usdToCnyRate);
  type Sequenced = { sequence: number; item: LedgerItem };
  const sequenced: Sequenced[] = [];
  let sequence = 0;

  for (const record of mobileLogs) {
    sequence += 1;
    const createdAt = Number(record.createdAt);
    const modelName = typeof record.modelName === 'string' ? record.modelName : '';
    const providerName =
      typeof record.providerName === 'string' ? record.providerName : '';
    sequenced.push({
      sequence,
      item: {
        id: `mobile:${record.id.length > 0 ? record.id : `row-${sequence}`}`,
        source: 'mobile',
        occurredAtMs: Number.isFinite(createdAt) ? createdAt : 0,
        title: modelName.length > 0 ? modelName : providerName.length > 0 ? providerName : '手机端请求',
        subtitle: providerName.length > 0 ? providerName : null,
        modelOrTool: modelName,
        inputTokens: safeCount(record.inputTokens),
        outputTokens: safeCount(record.outputTokens),
        costUsd: null,
        costCny: roundCny(Number(record.costMicroCny ?? 0) / MICRO_CNY_PER_CNY),
        status: typeof record.requestStatus === 'string' ? record.requestStatus : null,
      },
    });
  }

  for (const item of ccLogs) {
    sequence += 1;
    const seconds = Number(item.createdAt);
    const appLabel = ccSwitchAppLabel(item.appType);
    const model = typeof item.model === 'string' ? item.model : '';
    const providerName = typeof item.providerName === 'string' ? item.providerName : '';
    const usd = Number(item.totalCostUsd);
    const safeUsd = Number.isFinite(usd) && usd > 0 ? usd : 0;
    const requestId = typeof item.requestId === 'string' ? item.requestId : '';
    sequenced.push({
      sequence,
      item: {
        id: `pc-ccswitch:${requestId.length > 0 ? requestId : `row-${sequence}`}`,
        source: 'pc-ccswitch',
        occurredAtMs: Number.isFinite(seconds) && seconds > 0 ? seconds * 1000 : 0,
        title: appLabel.length > 0 ? appLabel : model.length > 0 ? model : '电脑端请求',
        subtitle: providerName.length > 0 ? providerName : model.length > 0 ? model : null,
        modelOrTool: model,
        inputTokens: safeCount(item.inputTokens),
        outputTokens: safeCount(item.outputTokens),
        costUsd: safeUsd,
        costCny: roundCny(safeUsd * rate),
        status:
          typeof item.statusCode === 'number' && Number.isFinite(item.statusCode)
            ? String(Math.trunc(item.statusCode))
            : null,
      },
    });
  }

  sequenced.sort((a, b) => {
    if (b.item.occurredAtMs !== a.item.occurredAtMs) {
      return b.item.occurredAtMs - a.item.occurredAtMs;
    }
    return a.sequence - b.sequence;
  });
  return sequenced.map((entry) => entry.item);
}

/* ------------------------------------------------------------------ *
 * 4. 网络编排：电脑端同步（永不 throw）
 * ------------------------------------------------------------------ */

/** sync / ledger 需要的最小客户端能力（便于测试注入假实现）。 */
export interface CcSwitchClientLike {
  getCcSwitchSummary(
    days?: number,
    options?: { startDate?: string; endDate?: string },
  ): Promise<CcSwitchSummary>;
  getCcSwitchLogs(limit?: number, appType?: string | null): Promise<CcSwitchLogs>;
}

export interface CcSwitchSyncDeps {
  /** 直接注入客户端；`null` 表示未配置。 */
  client?: CcSwitchClientLike | null;
  /** 解析客户端（返回 null 表示未配置）；默认走 provider repository + SecureStore。 */
  resolveClient?: () => Promise<CcSwitchClientLike | null>;
  /** 测试用时钟。 */
  now?: () => number;
}

function messageForUnavailable(
  reason: CcSwitchAvailabilityReason | null,
): string {
  switch (reason) {
    case 'db_not_found':
      return CC_SWITCH_MESSAGES.dbNotFound;
    case 'db_unavailable':
      return CC_SWITCH_MESSAGES.dbUnavailable;
    default:
      return CC_SWITCH_MESSAGES.unavailable;
  }
}

function messageForBridgeError(code: string): string {
  switch (code) {
    case 'not_configured':
      return CC_SWITCH_MESSAGES.notConfigured;
    case 'unauthorized':
      return CC_SWITCH_MESSAGES.unauthorized;
    case 'timeout':
      return CC_SWITCH_MESSAGES.timeout;
    case 'unreachable':
      return CC_SWITCH_MESSAGES.unreachable;
    case 'invalid_response':
      return CC_SWITCH_MESSAGES.invalidResponse;
    default:
      return CC_SWITCH_MESSAGES.network;
  }
}

export function ccSwitchErrorMessage(error: unknown): string {
  return error instanceof PcBridgeError
    ? messageForBridgeError(error.code)
    : CC_SWITCH_MESSAGES.network;
}

/**
 * 默认客户端解析：优先读取 pc-bridge 地址（app_settings）+ SecureStore 令牌；
 * 若未配置则回退使用 V2 已配对电脑端（DesktopLinkStore 设备令牌）。
 * 任一缺失或读取失败都返回 null（= 未配置），绝不抛。
 */
async function resolveDefaultCcSwitchClient(): Promise<CcSwitchClientLike | null> {
  try {
    const [{ getDesktopLinkStore, getPcBridgeTokenStore }, repositories] = await Promise.all([
      import('@/services/security/apiKeyStore'),
      import('@/services/repositories/providerRepositoryProvider'),
    ]);
    const tokenStore = await getPcBridgeTokenStore();
    const token = await tokenStore.readPcBridgeToken();
    if (token !== null) {
      const repository =
        repositories.getProviderRepository() ??
        (await repositories.initializeProviderRepository());
      const config = await repository.getPcBridgeConfig();
      if (config !== null && config.baseUrl.trim().length > 0) {
        return new PcBridgeClient({ baseUrl: config.baseUrl, token });
      }
    }
    const desktopLink = await (await getDesktopLinkStore()).readLink();
    if (
      desktopLink !== null &&
      desktopLink.baseUrl.trim().length > 0 &&
      desktopLink.deviceToken.trim().length > 0
    ) {
      return new PcBridgeClient({
        baseUrl: desktopLink.baseUrl,
        token: desktopLink.deviceToken,
      });
    }
    return null;
  } catch {
    return null;
  }
}

async function resolveClient(
  deps: CcSwitchSyncDeps,
): Promise<CcSwitchClientLike | null> {
  if (deps.client !== undefined) {
    return deps.client;
  }
  const resolver = deps.resolveClient ?? resolveDefaultCcSwitchClient;
  try {
    return await resolver();
  } catch {
    return null;
  }
}

export function failedSyncResult(
  reason: 'not_configured' | 'unavailable' | 'network',
  message: string,
  fetchedAt: number,
  summary: CcSwitchSummary | null = null,
): CcSwitchSyncResult {
  return { available: false, reason, summary, message, fetchedAt };
}

/**
 * 拉取电脑端用量汇总。任何异常（未配置 / 网络 / 后端不可用）都折叠成
 * CcSwitchSyncResult，**永不 throw**，不影响手机端本地账本与硬停判定。
 */
export async function syncCcSwitchUsage(
  days: number = DEFAULT_SYNC_DAYS,
  deps: CcSwitchSyncDeps = {},
  options?: { startDate?: string; endDate?: string },
): Promise<CcSwitchSyncResult> {
  const now = deps.now ?? Date.now;
  const fetchedAt = now();
  const normalizedDays = clampCcSwitchSummaryDays(days);

  const client = await resolveClient(deps);
  if (client === null) {
    return failedSyncResult(
      'not_configured',
      CC_SWITCH_MESSAGES.notConfigured,
      fetchedAt,
    );
  }

  try {
    const summary = await client.getCcSwitchSummary(normalizedDays, options);
    if (!summary.available) {
      return failedSyncResult(
        'unavailable',
        messageForUnavailable(summary.reason),
        fetchedAt,
        summary,
      );
    }
    return {
      available: true,
      reason: null,
      summary,
      message: null,
      fetchedAt,
    };
  } catch (error) {
    if (error instanceof PcBridgeError && error.code === 'not_configured') {
      return failedSyncResult(
        'not_configured',
        CC_SWITCH_MESSAGES.notConfigured,
        fetchedAt,
      );
    }
    return failedSyncResult(
      'network',
      ccSwitchErrorMessage(error),
      fetchedAt,
    );
  }
}

/* ------------------------------------------------------------------ *
 * 5. 统一账本读取（手机端 SQLite + 电脑端 logs）
 * ------------------------------------------------------------------ */

export interface LoadUnifiedLedgerOptions {
  range?: CostRange;
  nowMs?: number;
  /** 电脑端流水条数，钳制 1..100。 */
  limit?: number;
  appType?: string | null;
  usdToCnyRate?: number;
  deps?: CcSwitchSyncDeps;
  /** 测试注入：手机端快照读取；返回 null 视为无手机端数据。 */
  readMobile?: (options: {
    range: CostRange;
    nowMs: number;
  }) => Promise<CostCenterSnapshot | null>;
}

export interface UnifiedLedgerResult {
  items: LedgerItem[];
  ccSwitchAvailable: boolean;
  message: string | null;
}

async function readMobileSnapshot(
  options: { range: CostRange; nowMs: number },
): Promise<CostCenterSnapshot | null> {
  const { readCostCenterSnapshot } = await import('@/services/cost/costCenterProvider');
  return readCostCenterSnapshot({
    range: options.range,
    nowMs: options.nowMs,
  });
}

/**
 * 读取统一账本：手机端本地流水 + 电脑端 CC Switch 流水，按时间倒序合并。
 * 任一来源失败都只降级该来源并给出固定文案，返回结构与 message 永不 throw。
 */
export async function loadUnifiedLedger(
  options: LoadUnifiedLedgerOptions = {},
): Promise<UnifiedLedgerResult> {
  const range: CostRange = options.range ?? 'all';
  const nowMs = Number.isFinite(options.nowMs) ? Number(options.nowMs) : Date.now();
  const rate = normalizeUsdToCnyRate(options.usdToCnyRate);
  const limit = clampCcSwitchLogsLimit(options.limit ?? DEFAULT_LEDGER_LIMIT);

  let mobileLogs: readonly CostUsageRecord[] = [];
  try {
    const reader = options.readMobile ?? readMobileSnapshot;
    const snapshot = await reader({ range, nowMs });
    mobileLogs = snapshot?.records ?? [];
  } catch {
    mobileLogs = [];
  }

  let pcLogs: readonly CcSwitchLogItem[] = [];
  let ccSwitchAvailable = false;
  let message: string | null = null;

  const client = await resolveClient(options.deps ?? {});
  if (client === null) {
    message = CC_SWITCH_MESSAGES.notConfigured;
  } else {
    try {
      const logs = await client.getCcSwitchLogs(limit, options.appType ?? null);
      if (logs.available) {
        ccSwitchAvailable = true;
        pcLogs = logs.items;
      } else {
        message = messageForUnavailable(logs.reason);
      }
    } catch (error) {
      message = ccSwitchErrorMessage(error);
    }
  }

  return {
    items: mergeLedgerItems(mobileLogs, pcLogs, rate),
    ccSwitchAvailable,
    message,
  };
}
