import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import {
  ABNORMAL_RECORD_LIMIT,
  RECENT_RECORD_LIMIT,
  SqliteCostCenterRepository,
} from '@/services/cost/costCenterRepository';
import {
  formatCostPercent,
  formatCnyAmount,
  governanceLevelFor,
  startOfLocalDay,
  startOfLocalMonth,
} from '@/services/cost/costCenterMath';
import { migrate } from '@/services/database/migrate';
import type { CostRange } from '@/types/cost';
import { NodeSqlDb } from '../db/nodeSqlDb';

/**
 * COST-UI-01：成本中心 repository 只读聚合。
 * 使用 Node SQLite + 真实 v1 迁移，验证真实字段映射、时间筛选、
 * 预算口径与“无数据/未配置”状态。
 */

const NOW = new Date(2026, 10, 17, 12, 0, 0).getTime(); // 2026-11-17 12:00 本地
const TODAY_9 = new Date(2026, 10, 17, 9, 0, 0).getTime();
const TODAY_10 = new Date(2026, 10, 17, 10, 0, 0).getTime();
const TODAY_11 = new Date(2026, 10, 17, 11, 0, 0).getTime();
const YESTERDAY_9 = new Date(2026, 10, 16, 9, 0, 0).getTime();
const LAST_MONTH_9 = new Date(2026, 9, 20, 9, 0, 0).getTime();

type UsageOverrides = {
  id?: string;
  createdAt?: number;
  requestStatus?: 'success' | 'failed' | 'aborted' | 'interrupted';
  usageSource?: 'provider' | 'estimated' | 'reserved' | 'manual' | 'none';
  entrySource?: 'app' | 'manual';
  costMicroCny?: number;
  inputTokens?: number;
  outputTokens?: number;
  voidedAt?: number | null;
};

let db: NodeSqlDb;
let repository: SqliteCostCenterRepository;
let sequence = 0;

beforeEach(async () => {
  db = new NodeSqlDb(':memory:');
  await migrate(db);
  repository = new SqliteCostCenterRepository(db);
  sequence = 0;
});

afterEach(async () => {
  await db.closeAsync();
});

async function setDevPeriodTotal(totalMicroCny = 20_000_000): Promise<void> {
  await db.runAsync(
    `UPDATE budget_periods SET total_micro_cny = ? WHERE id = 'bp_dev_once'`,
    [totalMicroCny],
  );
}

async function insertUsage(overrides: UsageOverrides = {}): Promise<string> {
  sequence += 1;
  const id = overrides.id ?? `usage_${sequence}`;
  const entrySource = overrides.entrySource ?? 'app';
  const usageSource =
    overrides.usageSource ?? (entrySource === 'manual' ? 'manual' : 'provider');
  await db.runAsync(
    `INSERT INTO api_usage_logs
      (id, created_at, period_id, ledger, entry_source, request_status,
       usage_source, provider_name, model_name, api_model_id,
       input_tokens, cached_input_tokens, output_tokens, original_currency,
       original_amount_micro, cost_micro_cny, reserved_micro_cny,
       message_id, voided_at)
     VALUES (?, ?, 'bp_dev_once', 'dev', ?, ?, ?, 'Test Provider',
             'Test Model', 'test-model', ?, 0, ?, 'CNY', ?, ?, 0, NULL, ?)`,
    [
      id,
      overrides.createdAt ?? TODAY_9,
      entrySource,
      overrides.requestStatus ?? 'success',
      usageSource,
      overrides.inputTokens ?? 100,
      overrides.outputTokens ?? 20,
      overrides.costMicroCny ?? 1_000_000,
      overrides.costMicroCny ?? 1_000_000,
      overrides.voidedAt ?? null,
    ],
  );
  return id;
}

async function insertReservation(
  id: string,
  reservedMicroCny: number,
  expiresAt: number,
): Promise<void> {
  await db.runAsync(
    `INSERT INTO budget_reservations
      (id, period_id, ledger, provider_name, model_name, api_model_id,
       time_band, price_currency, input_price_per_mtok,
       cache_hit_price_per_mtok, output_price_per_mtok, reserved_micro_cny,
       input_tokens_estimated, max_output_tokens, created_at, expires_at)
     VALUES (?, 'bp_dev_once', 'dev', 'Test Provider', 'Test Model',
             'test-model', 'all_day', 'CNY', 2, 1, 8, ?, 100, 1024, ?, ?)`,
    [id, reservedMicroCny, NOW - 1000, expiresAt],
  );
}

async function load(range: CostRange = 'today') {
  return repository.loadSnapshot({ range, nowMs: NOW });
}

describe('成本流水真实聚合', () => {
  it('只统计 app 且未作废的 dev 流水，并按今日/本月/全部聚合', async () => {
    await setDevPeriodTotal();
    await insertUsage({
      id: 'app_today_success',
      createdAt: TODAY_9,
      costMicroCny: 1_000_000,
      inputTokens: 100,
      outputTokens: 20,
    });
    await insertUsage({
      id: 'app_today_failed',
      createdAt: TODAY_10,
      requestStatus: 'failed',
      usageSource: 'estimated',
      costMicroCny: 500_000,
      inputTokens: 50,
      outputTokens: 0,
    });
    await insertUsage({
      id: 'app_today_reserved',
      createdAt: TODAY_11,
      requestStatus: 'interrupted',
      usageSource: 'reserved',
      costMicroCny: 300_000,
      inputTokens: 0,
      outputTokens: 0,
    });
    await insertUsage({
      id: 'app_yesterday',
      createdAt: YESTERDAY_9,
      costMicroCny: 2_000_000,
      inputTokens: 200,
      outputTokens: 40,
    });
    await insertUsage({
      id: 'app_last_month',
      createdAt: LAST_MONTH_9,
      costMicroCny: 4_000_000,
      inputTokens: 400,
      outputTokens: 80,
    });
    await insertUsage({
      id: 'manual_today',
      createdAt: TODAY_9,
      entrySource: 'manual',
      costMicroCny: 9_000_000,
      inputTokens: 900,
      outputTokens: 900,
    });
    await insertUsage({
      id: 'manual_voided',
      createdAt: LAST_MONTH_9,
      entrySource: 'manual',
      costMicroCny: 8_000_000,
      voidedAt: NOW,
    });

    const snapshot = await load('month');

    expect(snapshot.today).toEqual({
      costMicroCny: 1_800_000,
      requests: 3,
      inputTokens: 150,
      outputTokens: 20,
    });
    expect(snapshot.month).toEqual({
      costMicroCny: 3_800_000,
      requests: 4,
      inputTokens: 350,
      outputTokens: 60,
    });
    expect(snapshot.total).toEqual({
      costMicroCny: 7_800_000,
      requests: 5,
      inputTokens: 750,
      outputTokens: 140,
    });
    expect(snapshot.hasUsage).toBe(true);
    expect(snapshot.records).toHaveLength(4);
    expect(snapshot.records.map((record) => record.id)).not.toContain(
      'manual_today',
    );
    expect(snapshot.records.map((record) => record.id)).not.toContain(
      'manual_voided',
    );
  });

  it('支持今日/本月/全部三种流水时间筛选', async () => {
    await insertUsage({ id: 'today', createdAt: TODAY_9 });
    await insertUsage({ id: 'yesterday', createdAt: YESTERDAY_9 });
    await insertUsage({ id: 'last_month', createdAt: LAST_MONTH_9 });

    const today = await load('today');
    const month = await load('month');
    const all = await load('all');

    expect(today.records.map((record) => record.id)).toEqual(['today']);
    expect(month.records.map((record) => record.id)).toEqual([
      'today',
      'yesterday',
    ]);
    expect(all.records.map((record) => record.id)).toEqual([
      'today',
      'yesterday',
      'last_month',
    ]);
  });

  it('最多返回最近 50 条，按时间倒序', async () => {
    await setDevPeriodTotal();
    for (let index = 0; index < 55; index += 1) {
      await insertUsage({
        id: `usage_${index}`,
        createdAt: TODAY_9 + index * 1000,
      });
    }

    const snapshot = await load('today');

    expect(snapshot.records).toHaveLength(RECENT_RECORD_LIMIT);
    expect(snapshot.records[0]?.id).toBe('usage_54');
    expect(snapshot.records[49]?.id).toBe('usage_5');
    expect(snapshot.total.requests).toBe(55);
  });

  it('映射请求 ID、Provider、模型、Token、usage_source 与 request_status', async () => {
    await insertUsage({
      id: 'usage_mapping',
      requestStatus: 'success',
      usageSource: 'provider',
      inputTokens: 123,
      outputTokens: 45,
      costMicroCny: 678_000,
    });

    const [record] = (await load()).records;

    expect(record).toMatchObject({
      id: 'usage_mapping',
      requestId: 'usage_mapping',
      messageId: null,
      providerName: 'Test Provider',
      modelName: 'Test Model',
      inputTokens: 123,
      outputTokens: 45,
      totalTokens: 168,
      costMicroCny: 678_000,
      usageSource: 'provider',
      requestStatus: 'success',
    });
  });

  it('异常记录单独列出：非 success 或 usage_source=reserved', async () => {
    await insertUsage({ id: 'ok', requestStatus: 'success' });
    await insertUsage({
      id: 'failed',
      requestStatus: 'failed',
      usageSource: 'estimated',
    });
    await insertUsage({
      id: 'interrupted',
      requestStatus: 'interrupted',
      usageSource: 'reserved',
    });
    await insertUsage({
      id: 'reserved_success',
      requestStatus: 'success',
      usageSource: 'reserved',
    });

    const snapshot = await load('all');
    const abnormalIds = snapshot.governance.abnormalRecords.map(
      (record) => record.id,
    );

    expect(abnormalIds).toEqual(['reserved_success', 'interrupted', 'failed']);
    expect(abnormalIds).toHaveLength(3);
    expect(snapshot.governance.abnormalRecords.length).toBeLessThanOrEqual(
      ABNORMAL_RECORD_LIMIT,
    );
  });
});

describe('开发预算与治理级别', () => {
  it('读取真实 dev/once 预算，并扣除在途预留', async () => {
    await setDevPeriodTotal();
    await insertUsage({ costMicroCny: 9_500_000 });
    await insertReservation('resv_active', 1_000_000, NOW + 60_000);
    await insertReservation('resv_expired', 8_000_000, NOW - 1);

    const snapshot = await load();

    expect(snapshot.budget.dev).toMatchObject({
      configured: true,
      totalMicroCny: 20_000_000,
      usedMicroCny: 9_500_000,
      reservedMicroCny: 1_000_000,
      remainingMicroCny: 9_500_000,
      usageRatio: 0.525,
    });
    expect(snapshot.governance.level).toBe('warn50');
    expect(snapshot.governance.hardStop).toBe(false);
  });

  it('无流水时预算仍按真实周期显示，且不伪造日/月/单次预算', async () => {
    await setDevPeriodTotal();

    const snapshot = await load();

    expect(snapshot.hasUsage).toBe(false);
    expect(snapshot.today).toEqual({
      costMicroCny: 0,
      requests: 0,
      inputTokens: 0,
      outputTokens: 0,
    });
    expect(snapshot.budget.dev).toMatchObject({
      configured: true,
      totalMicroCny: 20_000_000,
      usedMicroCny: 0,
      reservedMicroCny: 0,
      remainingMicroCny: 20_000_000,
      usageRatio: 0,
    });
    expect(snapshot.budget.daily.configured).toBe(false);
    expect(snapshot.budget.monthly.configured).toBe(false);
    expect(snapshot.budget.perRequest.configured).toBe(false);
    expect(snapshot.budget.daily.totalMicroCny).toBeNull();
    expect(snapshot.governance.level).toBe('ok');
  });

  it('预算用尽时 hardStop 仅由 exhausted 触发', async () => {
    await setDevPeriodTotal();
    await insertUsage({ costMicroCny: 20_000_000 });

    const snapshot = await load();

    expect(snapshot.budget.dev.remainingMicroCny).toBe(0);
    expect(snapshot.governance.level).toBe('exhausted');
    expect(snapshot.governance.hardStop).toBe(true);
  });

  it('预算阈值与 BudgetGuard 一致', () => {
    const total = 20_000_000;
    expect(governanceLevelFor(0, 0, total)).toBe('ok');
    expect(governanceLevelFor(9_999_999, 0, total)).toBe('ok');
    expect(governanceLevelFor(10_000_000, 0, total)).toBe('warn50');
    expect(governanceLevelFor(16_000_000, 0, total)).toBe('warn80');
    expect(governanceLevelFor(18_000_000, 0, total)).toBe('warn90');
    expect(governanceLevelFor(20_000_000, 0, total)).toBe('exhausted');
    expect(governanceLevelFor(0, 0, null)).toBeNull();
    expect(governanceLevelFor(0, 0, 0)).toBeNull();
  });
});

describe('无数据与未配置状态', () => {
  it('没有预算周期时预算维度为未配置，治理状态不可判定', async () => {
    await db.runAsync(`DELETE FROM budget_periods WHERE id = 'bp_dev_once'`);

    const snapshot = await load();

    expect(snapshot.hasUsage).toBe(false);
    expect(snapshot.records).toHaveLength(0);
    expect(snapshot.governance.abnormalRecords).toHaveLength(0);
    expect(snapshot.budget.dev.configured).toBe(false);
    expect(snapshot.budget.dev.totalMicroCny).toBeNull();
    expect(snapshot.budget.dev.usedMicroCny).toBeNull();
    expect(snapshot.budget.dev.remainingMicroCny).toBeNull();
    expect(snapshot.budget.dev.usageRatio).toBeNull();
    expect(snapshot.governance.level).toBeNull();
    expect(snapshot.governance.hardStop).toBe(false);
  });

  it('未配置金额不渲染为 0 元', () => {
    expect(formatCnyAmount(null)).toBe('未配置');
    expect(formatCostPercent(null)).toBe('未配置');
    expect(formatCnyAmount(0)).toBe('¥0.00');
    expect(formatCostPercent(0.525)).toBe('52.5%');
  });

  it('时间边界按本地时区计算', () => {
    const todayStart = startOfLocalDay(NOW);
    const monthStart = startOfLocalMonth(NOW);

    expect(new Date(todayStart).getHours()).toBe(0);
    expect(new Date(todayStart).getMinutes()).toBe(0);
    expect(new Date(monthStart).getDate()).toBe(1);
    expect(todayStart).toBeGreaterThan(monthStart);
  });
});
