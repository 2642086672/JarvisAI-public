import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { PcBridgeError } from '@/services/bridge/bridgeClient';
import {
  CC_SWITCH_MESSAGES,
  CC_SWITCH_SYNC_KEY,
  DEFAULT_CC_SWITCH_SYNC_SETTINGS,
  DEFAULT_USD_TO_CNY_RATE,
  SqliteCcSwitchSyncSettingsStore,
  ccSwitchAppLabel,
  loadUnifiedLedger,
  mergeCostOverview,
  mergeLedgerItems,
  normalizeUsdToCnyRate,
  parseCcSwitchSyncSettings,
  readCcSwitchSyncSettings,
  saveCcSwitchSyncSettings,
  selectScopeView,
  setCcSwitchSyncSettingsStore,
  syncCcSwitchUsage,
  validateCcSwitchSyncSettings,
  type CcSwitchClientLike,
} from '@/services/cost/ccSwitchSyncService';
import { migrate } from '@/services/database/migrate';
import type { SqlDb } from '@/services/database/sqlDb';
import { setCcSwitchCostSyncDeps, useCcSwitchCostStore } from '@/stores/ccSwitchCostStore';
import type {
  CostBudgetScope,
  CostCenterSnapshot,
  CostGovernanceView,
  CostTotals,
  CostUsageRecord,
} from '@/types/cost';
import type {
  CcSwitchDailyPoint,
  CcSwitchLogItem,
  CcSwitchLogs,
  CcSwitchSummary,
} from '@/types/ccSwitchUsage';
import { NodeSqlDb } from '../db/nodeSqlDb';

// 源码级边界断言用：不引入 @types/node（本仓库 tsconfig 未启用），
// 这里用最小 require 声明读取仓库内文件。
declare function require(id: string): unknown;

function readRepoFile(relativePath: string): string {
  const fs = require('node:fs') as {
    readFileSync(target: string, encoding: 'utf8'): string;
  };
  const nodePath = require('node:path') as {
    join(...parts: string[]): string;
  };
  return fs.readFileSync(nodePath.join(process.cwd(), relativePath), 'utf8');
}

/**
 * COST-CCSWITCH-01：Lane B 纯函数与同步编排。
 * 覆盖汇率换算精度、available:false / null 降级、三态合并、includeInAlerts
 * 展示开关（不得影响手机端硬停）、30 天完整趋势并集、设置解析/校验/持久化、
 * 统一账本排序与来源标签。
 */

const NOW = new Date(2026, 11, 3, 12, 0, 0).getTime(); // 2026-12-03 12:00 本地

/* ------------------------------- fixtures ------------------------------- */

function budgetScope(key: CostBudgetScope['key'], label: string): CostBudgetScope {
  return {
    key,
    label,
    configured: false,
    totalMicroCny: null,
    usedMicroCny: null,
    reservedMicroCny: null,
    remainingMicroCny: null,
    usageRatio: null,
  };
}

function totals(costMicroCny: number, requests = 0): CostTotals {
  return { costMicroCny, requests, inputTokens: 0, outputTokens: 0 };
}

function dayAt(monthIndex: number, day: number): number {
  return new Date(2026, monthIndex, day, 12, 0, 0).getTime();
}

function dayKey(monthIndex: number, day: number): string {
  const date = new Date(2026, monthIndex, day, 12, 0, 0);
  return `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, '0')}-${`${date.getDate()}`.padStart(2, '0')}`;
}

interface SnapshotOptions {
  todayMicro?: number;
  monthMicro?: number;
  totalMicro?: number;
  requests?: number;
  daily?: readonly { dayStartMs: number; costMicroCny: number }[];
  hardStop?: boolean;
  records?: readonly CostUsageRecord[];
}

function makeSnapshot(options: SnapshotOptions = {}): CostCenterSnapshot {
  const totalMicro = options.totalMicro ?? 0;
  const governance: CostGovernanceView = {
    level: options.hardStop === true ? 'exhausted' : 'ok',
    hardStop: options.hardStop === true,
    hardStopEnabled: true,
    thresholds: [50, 80, 90],
    abnormalRecords: [],
  };
  return {
    generatedAt: NOW,
    range: 'all',
    today: totals(options.todayMicro ?? 0),
    month: totals(options.monthMicro ?? 0),
    total: totals(totalMicro, options.requests ?? 0),
    budget: {
      dev: budgetScope('dev', '开发预算'),
      daily: budgetScope('daily', '日预算'),
      monthly: budgetScope('monthly', '月预算'),
      perRequest: budgetScope('perRequest', '单次调用预算'),
    },
    governance,
    records: options.records ?? [],
    hasUsage: totalMicro > 0,
    dailyTrend: (options.daily ?? []).map((point) => ({
      dayStartMs: point.dayStartMs,
      requests: 1,
      costMicroCny: point.costMicroCny,
    })),
  };
}

interface SummaryOptions {
  available?: boolean;
  reason?: CcSwitchSummary['reason'];
  todayUsd?: number;
  monthUsd?: number;
  rangeUsd?: number;
  requests?: number;
  dailyTrend?: CcSwitchDailyPoint[];
}

function makeSummary(options: SummaryOptions = {}): CcSwitchSummary {
  return {
    available: options.available ?? true,
    reason: options.reason ?? null,
    days: 30,
    currency: 'USD',
    asOf: '2026-12-03T00:00:00Z',
    totals: {
      todayUsd: options.todayUsd ?? 0,
      monthUsd: options.monthUsd ?? 0,
      rangeUsd: options.rangeUsd ?? 0,
      requestCount: options.requests ?? 0,
      inputTokens: 0,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheCreationTokens: 0,
    },
    byApp: [],
    byModel: [],
    dailyTrend: options.dailyTrend ?? [],
  };
}

function usageRecord(overrides: Partial<CostUsageRecord> = {}): CostUsageRecord {
  return {
    id: 'usage_1',
    createdAt: NOW - 60_000,
    messageId: 'msg_1',
    requestId: 'msg_1',
    providerName: 'DeepSeek',
    modelName: 'deepseek-v4.1-flash',
    inputTokens: 1_000,
    outputTokens: 200,
    totalTokens: 1_200,
    costMicroCny: 1_500_000,
    usageSource: 'provider',
    requestStatus: 'success',
    ...overrides,
  };
}

function ccLog(overrides: Partial<CcSwitchLogItem> = {}): CcSwitchLogItem {
  return {
    requestId: 'req_123',
    createdAt: Math.floor((NOW - 30_000) / 1000),
    appType: 'opencode',
    providerName: 'Codingpass',
    model: 'claude-sonnet-5-5',
    statusCode: 200,
    inputTokens: 216,
    outputTokens: 70_705,
    cacheReadTokens: 31_093_402,
    cacheCreationTokens: 1_094_698,
    totalCostUsd: 6.55,
    dataSource: 'session',
    ...overrides,
  };
}

function logsOf(items: CcSwitchLogItem[], available = true): CcSwitchLogs {
  return { available, reason: available ? null : 'db_not_found', items };
}

function clientOf(handlers: {
  summary?: (days?: number) => Promise<CcSwitchSummary>;
  logs?: (limit?: number, appType?: string | null) => Promise<CcSwitchLogs>;
}): CcSwitchClientLike {
  return {
    getCcSwitchSummary:
      handlers.summary ?? (async () => makeSummary()),
    getCcSwitchLogs: handlers.logs ?? (async () => logsOf([])),
  };
}

/* ------------------------------ 汇率精度 ------------------------------ */

describe('汇率折算与兜底', () => {
  it('keeps 6-decimal precision for fractional rates', () => {
    const merge = mergeCostOverview(
      null,
      makeSummary({ todayUsd: 0.1, monthUsd: 3.333333, rangeUsd: 1.234567 }),
      0.3,
    );
    // 0.1 × 0.3 = 0.030000000000000002 → 6 位四舍五入
    expect(merge.pc.totals.todayCny).toBe(0.03);
    expect(merge.pc.totals.monthCny).toBe(1);
    // 1.234567 × 0.3 = 0.3703701 → 0.37037
    expect(merge.pc.totals.rangeCny).toBe(0.37037);
  });

  it('uses the configured 7.2 rate for both cost and daily trend', () => {
    const merge = mergeCostOverview(
      null,
      makeSummary({
        rangeUsd: 3.333333,
        dailyTrend: [{ date: '2026-12-02', requestCount: 4, totalCostUsd: 1.25 }],
      }),
      7.2,
    );
    expect(merge.usdToCnyRate).toBe(7.2);
    // 3.333333 × 7.2 = 23.9999976 → 23.999998
    expect(merge.pc.totals.rangeCny).toBe(23.999998);
    expect(merge.pc.dailyTrend[0]?.pcCny).toBe(9);
  });

  it('falls back to 7.2 for 0 / negative / NaN rates', () => {
    for (const badRate of [0, -3, Number.NaN, Number.POSITIVE_INFINITY]) {
      const merge = mergeCostOverview(
        null,
        makeSummary({ todayUsd: 1 }),
        badRate,
      );
      expect(merge.usdToCnyRate).toBe(DEFAULT_USD_TO_CNY_RATE);
      expect(merge.pc.totals.todayCny).toBe(7.2);
    }
    expect(normalizeUsdToCnyRate(0)).toBe(DEFAULT_USD_TO_CNY_RATE);
    expect(normalizeUsdToCnyRate(null)).toBe(DEFAULT_USD_TO_CNY_RATE);
  });
});

/* --------------------------- 三态汇总合并 --------------------------- */

describe('mergeCostOverview', () => {
  it('returns all/mobile/pc views and sums both sides', () => {
    const mobile = makeSnapshot({
      todayMicro: 1_500_000,
      monthMicro: 12_000_000,
      totalMicro: 20_000_000,
      requests: 9,
    });
    const merge = mergeCostOverview(
      mobile,
      makeSummary({ todayUsd: 0.5, monthUsd: 1, rangeUsd: 2, requests: 7 }),
      7.2,
    );

    // 该 snapshot 没有 dailyTrend → range 回落到全时 total（唯一允许的非 30 天口径）。
    expect(merge.mobile.totals).toEqual({
      todayCny: 1.5,
      monthCny: 12,
      rangeCny: 20,
      requests: 9,
    });
    expect(merge.pc.totals).toEqual({
      todayCny: 3.6,
      monthCny: 7.2,
      rangeCny: 14.4,
      requests: 7,
    });
    expect(merge.all.totals).toEqual({
      todayCny: 5.1,
      monthCny: 19.2,
      rangeCny: 34.4,
      requests: 16,
    });
    expect(merge.ccSwitchAvailable).toBe(true);
    expect(selectScopeView(merge, 'all')).toBe(merge.all);
    expect(selectScopeView(merge, 'mobile')).toBe(merge.mobile);
    expect(selectScopeView(merge, 'pc')).toBe(merge.pc);
  });

  it('uses the 30-day trend (not the all-time total) for rangeCny and stays additive', () => {
    // 30 天趋势合计 ¥2.00，而全时 total 是 ¥9.00。
    const daily = Array.from({ length: 30 }, (_, index) => ({
      dayStartMs: dayAt(10, index + 1), // 2026-11-01 .. 2026-11-30
      costMicroCny: index < 10 ? 100_000 : 50_000, // 10×¥0.10 + 20×¥0.05 = ¥2.00
    }));
    const merge = mergeCostOverview(
      makeSnapshot({
        todayMicro: 100_000, // ¥0.10
        monthMicro: 1_000_000, // ¥1.00
        totalMicro: 9_000_000, // ¥9.00（全时，不得进入 range）
        requests: 3,
        daily,
      }),
      makeSummary({ todayUsd: 0.5, monthUsd: 1, rangeUsd: 2, requests: 4 }),
      7.2,
    );

    expect(merge.mobile.totals).toEqual({
      todayCny: 0.1,
      monthCny: 1,
      rangeCny: 2,
      requests: 3,
    });
    expect(merge.mobile.totals.rangeCny).not.toBe(9);
    expect(merge.pc.totals.rangeCny).toBe(14.4);
    // all = 手机端 30 天 + 电脑端 30 天，逐字段可加。
    expect(merge.all.totals).toEqual({
      todayCny: 3.7,
      monthCny: 8.2,
      rangeCny: 16.4,
      requests: 7,
    });
    expect(merge.all.totals.rangeCny).toBe(
      merge.mobile.totals.rangeCny + merge.pc.totals.rangeCny,
    );
  });

  it('falls back to the all-time total only when the trend is missing or empty', () => {
    const withoutTrend = mergeCostOverview(
      makeSnapshot({ totalMicro: 9_000_000 }),
      null,
      7.2,
    );
    expect(withoutTrend.mobile.totals.rangeCny).toBe(9);

    const emptyTrend = mergeCostOverview(
      makeSnapshot({ totalMicro: 9_000_000, daily: [] }),
      null,
      7.2,
    );
    expect(emptyTrend.mobile.totals.rangeCny).toBe(9);
  });

  it('degrades to zeros when the summary reports available:false', () => {
    const merge = mergeCostOverview(
      makeSnapshot({ todayMicro: 2_000_000, totalMicro: 2_000_000, requests: 1 }),
      makeSummary({ available: false, reason: 'db_not_found', todayUsd: 9, rangeUsd: 9 }),
      7.2,
    );
    expect(merge.ccSwitchAvailable).toBe(false);
    expect(merge.pc.totals).toEqual({ todayCny: 0, monthCny: 0, rangeCny: 0, requests: 0 });
    expect(merge.pc.dailyTrend).toEqual([]);
    expect(merge.all.totals.todayCny).toBe(2);
    expect(merge.all.totals.requests).toBe(1);
  });

  it('degrades to zeros when the summary is null', () => {
    const merge = mergeCostOverview(null, null, 7.2);
    expect(merge.ccSwitchAvailable).toBe(false);
    expect(merge.all.totals).toEqual({ todayCny: 0, monthCny: 0, rangeCny: 0, requests: 0 });
    expect(merge.mobile.dailyTrend).toEqual([]);
    expect(merge.pc.dailyTrend).toEqual([]);
  });

  it('keeps a complete, sorted, untruncated date union (30 + 15 days)', () => {
    const mobileDaily = Array.from({ length: 30 }, (_, index) => ({
      dayStartMs: dayAt(10, index + 1), // 2026-11-01 .. 2026-11-30
      costMicroCny: 500_000,
    }));
    const pcDaily = Array.from({ length: 30 }, (_, index) => ({
      date: dayKey(10, index + 16), // 2026-11-16 .. 2026-12-15
      requestCount: 2,
      totalCostUsd: 0.5,
    }));
    const merge = mergeCostOverview(
      // total 故意大于 30 天合计（¥15），用于证明 range 取的是 30 天口径。
      makeSnapshot({ daily: mobileDaily, totalMicro: 40_000_000 }),
      makeSummary({ dailyTrend: pcDaily, rangeUsd: 15 }),
      7.2,
    );

    const trend = merge.all.dailyTrend;
    expect(trend).toHaveLength(45); // 不是 7 点截断
    expect(trend[0]?.date).toBe('2026-11-01');
    expect(trend[44]?.date).toBe('2026-12-15');
    const sorted = [...trend].map((point) => point.date);
    expect(sorted).toEqual([...sorted].sort());
    expect(merge.mobile.totals.rangeCny).toBe(15);
    const overlap = trend.find((point) => point.date === '2026-11-16');
    expect(overlap?.mobileCny).toBe(0.5);
    expect(overlap?.pcCny).toBe(3.6);
    expect(overlap?.totalCny).toBe(4.1);
    const mobileOnly = trend.find((point) => point.date === '2026-11-01');
    expect(mobileOnly?.pcCny).toBe(0);
    const pcOnly = trend.find((point) => point.date === '2026-12-15');
    expect(pcOnly?.mobileCny).toBe(0);
  });

  it('exposes includeInAlerts as a display flag only', () => {
    const mobile = makeSnapshot({ todayMicro: 1_000_000, totalMicro: 1_000_000, requests: 1 });
    const summary = makeSummary({ todayUsd: 1, rangeUsd: 1, requests: 1 });

    const off = mergeCostOverview(mobile, summary, 7.2);
    const on = mergeCostOverview(mobile, summary, 7.2, { includeInAlerts: true });

    expect(off.includePcInAlerts).toBe(false);
    expect(on.includePcInAlerts).toBe(true);
    expect(on.all.totals).toEqual(off.all.totals);
    expect(on.mobile.totals).toEqual(off.mobile.totals);
  });

  it('never touches the mobile hard-stop verdict', () => {
    const mobile = makeSnapshot({
      todayMicro: 20_000_000,
      totalMicro: 20_000_000,
      requests: 12,
      hardStop: true,
    });
    const merge = mergeCostOverview(
      mobile,
      makeSummary({ todayUsd: 500, rangeUsd: 900, requests: 300 }),
      7.2,
      { includeInAlerts: true },
    );

    // 电脑端超额只体现在展示金额，手机端硬停判定保持原样。
    expect(mobile.governance.hardStop).toBe(true);
    expect(mobile.governance.level).toBe('exhausted');
    expect(merge.mobile.totals.rangeCny).toBe(20);
    expect(merge.all.totals.rangeCny).toBe(20 + 900 * 7.2);

    // 源码级边界：本模块不得引用 budgetGuard。
    const source = readRepoFile('src/services/cost/ccSwitchSyncService.ts');
    expect(source).not.toMatch(/from\s+'[^']*budgetGuard'/);
    expect(source).not.toMatch(/import\(\s*'[^']*budgetGuard'/);
    const storeSource = readRepoFile('src/stores/ccSwitchCostStore.ts');
    expect(storeSource).not.toMatch(/from\s+'[^']*budgetGuard'/);
  });
});

/* ---------------------------- 统一账本合并 ---------------------------- */

describe('mergeLedgerItems', () => {
  it('sorts by time desc and tags each source', () => {
    const items = mergeLedgerItems(
      [
        usageRecord({ id: 'usage_old', createdAt: NOW - 600_000, costMicroCny: 2_000_000 }),
        usageRecord({ id: 'usage_new', createdAt: NOW - 10_000, costMicroCny: 1_000_000 }),
      ],
      [ccLog({ requestId: 'req_mid', createdAt: Math.floor((NOW - 300_000) / 1000) })],
      7.2,
    );

    expect(items.map((item) => item.id)).toEqual([
      'mobile:usage_new',
      'pc-ccswitch:req_mid',
      'mobile:usage_old',
    ]);
    expect(items.map((item) => item.source)).toEqual([
      'mobile',
      'pc-ccswitch',
      'mobile',
    ]);
    expect(items[0]?.occurredAtMs).toBe(NOW - 10_000);
    expect(items[1]?.occurredAtMs).toBe(Math.floor((NOW - 300_000) / 1000) * 1000);
  });

  it('maps money, tokens and readable tool names', () => {
    const [mobile] = mergeLedgerItems([usageRecord()], [], 7.2);
    expect(mobile).toMatchObject({
      source: 'mobile',
      title: 'deepseek-v4.1-flash',
      subtitle: 'DeepSeek',
      modelOrTool: 'deepseek-v4.1-flash',
      inputTokens: 1_000,
      outputTokens: 200,
      costUsd: null,
      costCny: 1.5,
      status: 'success',
    });

    const [pc] = mergeLedgerItems([], [ccLog()], 7.2);
    expect(pc).toMatchObject({
      source: 'pc-ccswitch',
      title: 'OpenCode',
      subtitle: 'Codingpass',
      modelOrTool: 'claude-sonnet-5-5',
      inputTokens: 216,
      outputTokens: 70_705,
      costUsd: 6.55,
      status: '200',
    });
    expect(pc?.costCny).toBe(47.16); // 6.55 × 7.2
  });

  it('labels known app types and echoes unknown ones', () => {
    expect(ccSwitchAppLabel('opencode')).toBe('OpenCode');
    expect(ccSwitchAppLabel('claude_code')).toBe('Claude Code');
    expect(ccSwitchAppLabel('WorkBuddy')).toBe('WorkBuddy');
    expect(ccSwitchAppLabel('zcode')).toBe('ZCode');
    expect(ccSwitchAppLabel('dsh')).toBe('DSH');
    expect(ccSwitchAppLabel('my-tool')).toBe('my-tool');
    expect(ccSwitchAppLabel('')).toBe('');

    const [unknown] = mergeLedgerItems(
      [],
      [ccLog({ appType: 'mystery_tool', requestId: '' })],
      7.2,
    );
    expect(unknown?.title).toBe('mystery_tool');
    expect(unknown?.id).toBe('pc-ccswitch:row-1');
    expect(unknown?.status).toBe('200');
  });

  it('handles empty inputs and null status codes', () => {
    expect(mergeLedgerItems([], [], 7.2)).toEqual([]);
    const [pc] = mergeLedgerItems([], [ccLog({ statusCode: null })], 7.2);
    expect(pc?.status).toBeNull();
  });
});

/* -------------------------- 设置：解析 / 校验 -------------------------- */

describe('CC Switch 同步设置', () => {
  it('falls back to defaults for empty / broken payloads', () => {
    expect(parseCcSwitchSyncSettings(null)).toEqual(DEFAULT_CC_SWITCH_SYNC_SETTINGS);
    expect(parseCcSwitchSyncSettings('   ')).toEqual(DEFAULT_CC_SWITCH_SYNC_SETTINGS);
    expect(parseCcSwitchSyncSettings('{not json')).toEqual(DEFAULT_CC_SWITCH_SYNC_SETTINGS);
    expect(parseCcSwitchSyncSettings('"text"')).toEqual(DEFAULT_CC_SWITCH_SYNC_SETTINGS);
    expect(DEFAULT_CC_SWITCH_SYNC_SETTINGS).toEqual({
      enabled: true,
      usdToCnyRate: 7.2,
      includeInAlerts: false,
    });
  });

  it('recovers per field and rejects an invalid stored rate', () => {
    expect(
      parseCcSwitchSyncSettings(JSON.stringify({ usdToCnyRate: 0, enabled: false })),
    ).toEqual({ enabled: false, usdToCnyRate: 7.2, includeInAlerts: false });
    expect(
      parseCcSwitchSyncSettings(
        JSON.stringify({ usdToCnyRate: 'oops', includeInAlerts: true }),
      ),
    ).toEqual({ enabled: true, usdToCnyRate: 7.2, includeInAlerts: true });
    expect(
      parseCcSwitchSyncSettings(JSON.stringify({ usdToCnyRate: 101 })),
    ).toEqual({ enabled: true, usdToCnyRate: 7.2, includeInAlerts: false });
    expect(
      parseCcSwitchSyncSettings(
        JSON.stringify({ enabled: false, usdToCnyRate: 7.35, includeInAlerts: true }),
      ),
    ).toEqual({ enabled: false, usdToCnyRate: 7.35, includeInAlerts: true });
  });

  it('validates the hard range and warns outside the recommended band', () => {
    const ok = validateCcSwitchSyncSettings({
      enabled: true,
      usdToCnyRate: 7.2,
      includeInAlerts: true,
    });
    expect(ok).toEqual({
      ok: true,
      settings: { enabled: true, usdToCnyRate: 7.2, includeInAlerts: true },
      warning: null,
    });

    for (const badRate of [0, -1, Number.NaN, Number.POSITIVE_INFINITY, 101]) {
      const checked = validateCcSwitchSyncSettings({ usdToCnyRate: badRate });
      expect(checked.ok).toBe(false);
      if (!checked.ok) {
        expect(typeof checked.message).toBe('string');
        expect(checked.message.length).toBeGreaterThan(0);
      }
    }

    const warning = validateCcSwitchSyncSettings({ usdToCnyRate: 25 });
    expect(warning.ok).toBe(true);
    if (warning.ok) {
      expect(warning.warning).toContain('常用区间');
      expect(warning.settings.usdToCnyRate).toBe(25);
    }

    expect(validateCcSwitchSyncSettings(null).ok).toBe(false);
  });

  it('returns defaults instead of throwing when the database is unavailable', async () => {
    const brokenDb = {
      getFirstAsync: async () => {
        throw new Error('database is closed');
      },
    } as unknown as SqlDb;
    expect(await readCcSwitchSyncSettings(brokenDb)).toEqual(
      DEFAULT_CC_SWITCH_SYNC_SETTINGS,
    );
  });
});

describe('CC Switch 同步设置持久化（app_settings，零 DDL）', () => {
  let db: NodeSqlDb;

  beforeEach(async () => {
    db = new NodeSqlDb(':memory:');
    await migrate(db);
  });

  afterEach(async () => {
    await db.closeAsync();
  });

  it('upserts into app_settings as json and reads it back', async () => {
    const store = new SqliteCcSwitchSyncSettingsStore(db);
    expect(await store.read()).toEqual(DEFAULT_CC_SWITCH_SYNC_SETTINGS);

    await store.save({ enabled: false, usdToCnyRate: 7.35, includeInAlerts: true });
    expect(await store.read()).toEqual({
      enabled: false,
      usdToCnyRate: 7.35,
      includeInAlerts: true,
    });

    const row = (await db.getFirstAsync(
      'SELECT setting_value, value_type FROM app_settings WHERE setting_key = ?',
      [CC_SWITCH_SYNC_KEY],
    )) as { setting_value: string; value_type: string } | null;
    expect(row?.value_type).toBe('json');
    expect(JSON.parse(row?.setting_value ?? '{}')).toEqual({
      enabled: false,
      usdToCnyRate: 7.35,
      includeInAlerts: true,
    });

    // 二次保存走 ON CONFLICT 分支，不新增行。
    await store.save({ enabled: true, usdToCnyRate: 7.1, includeInAlerts: false });
    const count = (await db.getFirstAsync(
      'SELECT COUNT(*) AS total FROM app_settings WHERE setting_key = ?',
      [CC_SWITCH_SYNC_KEY],
    )) as { total: number } | null;
    expect(count?.total).toBe(1);
    expect(await store.read()).toEqual({
      enabled: true,
      usdToCnyRate: 7.1,
      includeInAlerts: false,
    });
  });

  it('refuses to persist an invalid rate', async () => {
    await expect(
      saveCcSwitchSyncSettings(db, {
        enabled: true,
        usdToCnyRate: 0,
        includeInAlerts: false,
      }),
    ).rejects.toThrow('汇率必须是大于 0 的数字。');
  });
});

/* ---------------------------- 网络编排 ---------------------------- */

describe('syncCcSwitchUsage', () => {
  it('reports not_configured without any request when the client is missing', async () => {
    const result = await syncCcSwitchUsage(30, { client: null, now: () => 1_000 });
    expect(result).toEqual({
      available: false,
      reason: 'not_configured',
      summary: null,
      message: CC_SWITCH_MESSAGES.notConfigured,
      fetchedAt: 1_000,
    });
    expect(result.message).not.toContain('http');
  });

  it('returns the mapped summary on success and clamps days', async () => {
    let received: number | undefined;
    const summary = makeSummary({ todayUsd: 2 });
    const result = await syncCcSwitchUsage(365, {
      client: clientOf({
        summary: async (days) => {
          received = days;
          return summary;
        },
      }),
      now: () => 2_000,
    });

    expect(received).toBe(90);
    expect(result.available).toBe(true);
    expect(result.reason).toBeNull();
    expect(result.summary).toBe(summary);
    expect(result.message).toBeNull();
    expect(result.fetchedAt).toBe(2_000);
  });

  it('maps an available:false backend answer to unavailable', async () => {
    const summary = makeSummary({ available: false, reason: 'db_unavailable' });
    const result = await syncCcSwitchUsage(30, {
      client: clientOf({ summary: async () => summary }),
      now: () => 3_000,
    });

    expect(result.available).toBe(false);
    expect(result.reason).toBe('unavailable');
    expect(result.summary).toBe(summary);
    expect(result.message).toBe(CC_SWITCH_MESSAGES.dbUnavailable);
  });

  it('folds bridge failures into fixed Chinese messages without throwing', async () => {
    const unreachable = await syncCcSwitchUsage(30, {
      client: clientOf({
        summary: async () => {
          throw new PcBridgeError('unreachable', 'raw socket detail http://10.0.0.2');
        },
      }),
      now: () => 4_000,
    });
    expect(unreachable.reason).toBe('network');
    expect(unreachable.message).toBe(CC_SWITCH_MESSAGES.unreachable);
    expect(unreachable.message).not.toContain('http');
    expect(unreachable.summary).toBeNull();

    const timeout = await syncCcSwitchUsage(30, {
      client: clientOf({
        summary: async () => {
          throw new PcBridgeError('timeout', 'aborted');
        },
      }),
    });
    expect(timeout.reason).toBe('network');
    expect(timeout.message).toBe(CC_SWITCH_MESSAGES.timeout);

    const unknown = await syncCcSwitchUsage(30, {
      client: clientOf({
        summary: async () => {
          throw new Error('boom tok-SECRET-123');
        },
      }),
    });
    expect(unknown.reason).toBe('network');
    expect(unknown.message).toBe(CC_SWITCH_MESSAGES.network);
    expect(unknown.message).not.toContain('SECRET');
  });

  it('treats a resolver that throws as not_configured', async () => {
    const result = await syncCcSwitchUsage(30, {
      resolveClient: async () => {
        throw new Error('secure store unavailable');
      },
    });
    expect(result.reason).toBe('not_configured');
    expect(result.available).toBe(false);
  });
});

describe('loadUnifiedLedger', () => {
  it('merges mobile and pc flows and reports availability', async () => {
    const result = await loadUnifiedLedger({
      nowMs: NOW,
      usdToCnyRate: 7.2,
      readMobile: async () =>
        makeSnapshot({
          records: [usageRecord({ id: 'usage_1', createdAt: NOW - 600_000 })],
        }),
      deps: {
        client: clientOf({
          logs: async () => logsOf([ccLog({ requestId: 'req_1', createdAt: Math.floor((NOW - 60_000) / 1000) })]),
        }),
      },
    });

    expect(result.ccSwitchAvailable).toBe(true);
    expect(result.message).toBeNull();
    expect(result.items.map((item) => item.source)).toEqual(['pc-ccswitch', 'mobile']);
  });

  it('falls back to the mobile ledger when pc-bridge is not configured', async () => {
    const result = await loadUnifiedLedger({
      nowMs: NOW,
      readMobile: async () => makeSnapshot({ records: [usageRecord()] }),
      deps: { client: null },
    });

    expect(result.ccSwitchAvailable).toBe(false);
    expect(result.message).toBe(CC_SWITCH_MESSAGES.notConfigured);
    expect(result.items).toHaveLength(1);
    expect(result.items[0]?.source).toBe('mobile');
  });

  it('never throws when either side fails', async () => {
    const result = await loadUnifiedLedger({
      nowMs: NOW,
      readMobile: async () => {
        throw new Error('sqlite locked');
      },
      deps: {
        client: clientOf({
          logs: async () => {
            throw new PcBridgeError('timeout', 'aborted');
          },
        }),
      },
    });
    expect(result.items).toEqual([]);
    expect(result.ccSwitchAvailable).toBe(false);
    expect(result.message).toBe(CC_SWITCH_MESSAGES.timeout);
  });

  it('passes the clamped limit and app_type filter to the client', async () => {
    const calls: Array<{ limit?: number; appType?: string | null }> = [];
    await loadUnifiedLedger({
      nowMs: NOW,
      limit: 500,
      appType: 'opencode',
      readMobile: async () => null,
      deps: {
        client: clientOf({
          logs: async (limit, appType) => {
            calls.push({ limit, appType });
            return logsOf([]);
          },
        }),
      },
    });
    expect(calls).toEqual([{ limit: 100, appType: 'opencode' }]);
  });
});

/* ------------------------------- store ------------------------------- */

describe('useCcSwitchCostStore', () => {
  afterEach(() => {
    useCcSwitchCostStore.getState().reset();
    setCcSwitchSyncSettingsStore(null);
    setCcSwitchCostSyncDeps({});
  });

  it('hydrates persisted settings and falls back to defaults on failure', async () => {
    setCcSwitchSyncSettingsStore({
      read: async () => ({ enabled: false, usdToCnyRate: 7.35, includeInAlerts: true }),
      save: async () => undefined,
    });
    await useCcSwitchCostStore.getState().hydrateSettings();
    expect(useCcSwitchCostStore.getState().settings).toEqual({
      enabled: false,
      usdToCnyRate: 7.35,
      includeInAlerts: true,
    });

    setCcSwitchSyncSettingsStore({
      read: async () => {
        throw new Error('db closed');
      },
      save: async () => undefined,
    });
    await useCcSwitchCostStore.getState().hydrateSettings();
    expect(useCcSwitchCostStore.getState().settings).toEqual(
      DEFAULT_CC_SWITCH_SYNC_SETTINGS,
    );
  });

  it('rejects an invalid rate and persists a valid one', async () => {
    const saved: unknown[] = [];
    setCcSwitchSyncSettingsStore({
      read: async () => DEFAULT_CC_SWITCH_SYNC_SETTINGS,
      save: async (settings) => {
        saved.push(settings);
      },
    });

    const error = await useCcSwitchCostStore
      .getState()
      .saveSettings({ usdToCnyRate: 0 });
    expect(typeof error).toBe('string');
    expect(useCcSwitchCostStore.getState().settings.usdToCnyRate).toBe(7.2);
    expect(saved).toHaveLength(0);

    const ok = await useCcSwitchCostStore
      .getState()
      .saveSettings({ usdToCnyRate: 7.35, includeInAlerts: true });
    expect(ok).toBeNull();
    expect(useCcSwitchCostStore.getState().settings).toEqual({
      enabled: true,
      usdToCnyRate: 7.35,
      includeInAlerts: true,
    });
    expect(saved).toHaveLength(1);
  });

  it('syncs into ready state without throwing', async () => {
    const summary = makeSummary({ todayUsd: 1, rangeUsd: 3, requests: 5 });
    setCcSwitchCostSyncDeps({
      client: clientOf({ summary: async () => summary }),
      now: () => 9_000,
    });

    await useCcSwitchCostStore.getState().sync(30);
    const state = useCcSwitchCostStore.getState();
    expect(state.status).toBe('ready');
    expect(state.summary).toBe(summary);
    expect(state.message).toBeNull();
    expect(state.lastSyncedAt).toBe(9_000);
    expect(state.days).toBe(30);
  });

  it('lands on unavailable when pc-bridge is not configured', async () => {
    setCcSwitchCostSyncDeps({ client: null });
    await useCcSwitchCostStore.getState().sync(30);
    const state = useCcSwitchCostStore.getState();
    expect(state.status).toBe('unavailable');
    expect(state.message).toBe(CC_SWITCH_MESSAGES.notConfigured);
    expect(state.summary).toBeNull();
  });

  it('lands on error without an unhandled rejection when the network fails', async () => {
    setCcSwitchCostSyncDeps({
      client: clientOf({
        summary: async () => {
          throw new PcBridgeError('unreachable', 'offline');
        },
      }),
    });
    await expect(useCcSwitchCostStore.getState().sync()).resolves.toBeUndefined();
    const state = useCcSwitchCostStore.getState();
    expect(state.status).toBe('error');
    expect(state.message).toBe(CC_SWITCH_MESSAGES.unreachable);
  });

  it('does not call the client when sync is disabled', async () => {
    const calls: number[] = [];
    setCcSwitchCostSyncDeps({
      client: clientOf({
        summary: async () => {
          calls.push(1);
          return makeSummary();
        },
      }),
    });
    setCcSwitchSyncSettingsStore({
      read: async () => ({ enabled: false, usdToCnyRate: 7.2, includeInAlerts: false }),
      save: async () => undefined,
    });
    await useCcSwitchCostStore.getState().hydrateSettings();
    await useCcSwitchCostStore.getState().sync(30);

    expect(calls).toHaveLength(0);
    const state = useCcSwitchCostStore.getState();
    expect(state.status).toBe('unavailable');
    expect(state.message).toBe(CC_SWITCH_MESSAGES.disabled);
  });

  it('never rejects on the real (unconfigured) resolution path', async () => {
    // 不注入 client：走真实的 SecureStore + provider repository 解析。
    // jest 环境没有 pc-bridge 配置，必须优雅落到 unavailable/error，绝不 reject。
    setCcSwitchCostSyncDeps({});
    await expect(
      useCcSwitchCostStore.getState().sync(30),
    ).resolves.toBeUndefined();
    const state = useCcSwitchCostStore.getState();
    expect(['unavailable', 'error']).toContain(state.status);
    expect(state.message).not.toBeNull();
    expect(state.summary).toBeNull();
  });

  it('clamps the requested day range and resets to defaults', async () => {
    let received: number | undefined;
    setCcSwitchCostSyncDeps({
      client: clientOf({
        summary: async (days) => {
          received = days;
          return makeSummary();
        },
      }),
    });
    await useCcSwitchCostStore.getState().sync(365);
    expect(received).toBe(90);
    expect(useCcSwitchCostStore.getState().days).toBe(90);

    useCcSwitchCostStore.getState().reset();
    const state = useCcSwitchCostStore.getState();
    expect(state.status).toBe('idle');
    expect(state.summary).toBeNull();
    expect(state.lastSyncedAt).toBeNull();
    expect(state.days).toBe(30);
    expect(state.settings).toEqual(DEFAULT_CC_SWITCH_SYNC_SETTINGS);
  });
});
