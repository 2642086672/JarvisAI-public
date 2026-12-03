import type { SqlDb } from '@/services/database/sqlDb';
import { readBudgetConfig } from '@/services/budget/budgetSettings';
import type {
  CostBudgetScope,
  CostCenterSnapshot,
  CostDailyPoint,
  CostRange,
  CostRequestStatus,
  CostTotals,
  CostUsageRecord,
  CostUsageSource,
} from '@/types/cost';
import {
  governanceLevelFor,
  startOfLocalDay,
  startOfLocalMonth,
} from './costCenterMath';

/**
 * 成本中心只读 repository（COST-UI-01）。
 *
 * 只查询 v1 冻结表，不建表、不改预算、不写任何费用：
 * - api_usage_logs：entry_source='app' AND voided_at IS NULL AND ledger='dev'
 * - budget_periods：ledger='dev' AND period_key='once'
 * - budget_reservations：仅用于把“在途预留”纳入余量/治理口径
 */

export const RECENT_RECORD_LIMIT = 50;
export const ABNORMAL_RECORD_LIMIT = 20;
export const DAILY_TREND_DAYS = 30;

const APP_USAGE_WHERE =
  "entry_source = 'app' AND voided_at IS NULL AND ledger = 'dev'";

type DevPeriodRow = {
  id: string;
  total_micro_cny: number;
};

type TotalsRow = {
  requests: number;
  cost_micro_cny: number;
  input_tokens: number;
  output_tokens: number;
};

type UsageLogRow = {
  id: string;
  created_at: number;
  message_id: string | null;
  provider_name: string;
  model_name: string;
  input_tokens: number;
  output_tokens: number;
  cost_micro_cny: number;
  usage_source: string;
  request_status: string;
};

type ReservedRow = {
  total: number;
};

function emptyTotals(): CostTotals {
  return {
    costMicroCny: 0,
    requests: 0,
    inputTokens: 0,
    outputTokens: 0,
  };
}

function toTotals(row: TotalsRow | null): CostTotals {
  if (row === null) {
    return emptyTotals();
  }
  return {
    costMicroCny: Number(row.cost_micro_cny ?? 0),
    requests: Number(row.requests ?? 0),
    inputTokens: Number(row.input_tokens ?? 0),
    outputTokens: Number(row.output_tokens ?? 0),
  };
}

function toUsageRecord(row: UsageLogRow): CostUsageRecord {
  const inputTokens = Number(row.input_tokens ?? 0);
  const outputTokens = Number(row.output_tokens ?? 0);
  return {
    id: row.id,
    createdAt: Number(row.created_at),
    messageId: row.message_id,
    requestId: row.message_id ?? row.id,
    providerName: row.provider_name,
    modelName: row.model_name,
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    costMicroCny: Number(row.cost_micro_cny ?? 0),
    usageSource: row.usage_source as CostUsageSource,
    requestStatus: row.request_status as CostRequestStatus,
  };
}

function notConfigured(
  key: CostBudgetScope['key'],
  label: string,
): CostBudgetScope {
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

export interface LoadCostCenterOptions {
  range: CostRange;
  /** 固定“今天/本月”的边界，便于测试与同一次刷新内保持一致。 */
  nowMs?: number;
}

export class SqliteCostCenterRepository {
  constructor(private readonly db: SqlDb) {}

  async loadSnapshot(
    options: LoadCostCenterOptions,
  ): Promise<CostCenterSnapshot> {
    const nowMs = options.nowMs ?? Date.now();
    const period = await this.getDevPeriod();
    const todayStart = startOfLocalDay(nowMs);
    const monthStart = startOfLocalMonth(nowMs);

    const [
      today,
      month,
      total,
      records,
      abnormalRecords,
      reserved,
      config,
      dailyTrend,
    ] = await Promise.all([
      this.totalsSince(todayStart),
      this.totalsSince(monthStart),
      this.totalsSince(null),
      this.listRecords(options.range, RECENT_RECORD_LIMIT, nowMs),
      this.listAbnormalRecords(ABNORMAL_RECORD_LIMIT),
      this.getActiveReservedMicroCny(period?.id ?? null, nowMs),
      readBudgetConfig(this.db),
      this.listDailyTrend(nowMs),
    ]);

    const dev = this.buildDevBudget(period, total.costMicroCny, reserved);
    const level = governanceLevelFor(
      total.costMicroCny,
      reserved,
      period === null ? null : Number(period.total_micro_cny),
      config.thresholds,
    );

    return {
      generatedAt: nowMs,
      range: options.range,
      today,
      month,
      total,
      budget: {
        dev,
        daily: notConfigured('daily', '日预算'),
        monthly: notConfigured('monthly', '月预算'),
        perRequest: notConfigured('perRequest', '单次调用预算'),
      },
      governance: {
        level,
        hardStop: level === 'exhausted' && config.hardStopEnabled,
        hardStopEnabled: config.hardStopEnabled,
        thresholds: config.thresholds,
        abnormalRecords,
      },
      records,
      hasUsage: total.requests > 0,
      dailyTrend,
    };
  }

  /**
   * 最近 DAILY_TREND_DAYS 个本地日的真实流水，按本地日聚合。
   * 不受时间筛选与 RECENT_RECORD_LIMIT 影响，只返回有记录的日，绝不补零或造数。
   */
  private async listDailyTrend(nowMs: number): Promise<CostDailyPoint[]> {
    const since = new Date(nowMs);
    since.setDate(since.getDate() - (DAILY_TREND_DAYS - 1));
    since.setHours(0, 0, 0, 0);
    const rows = await this.db.getAllAsync<{
      created_at: number;
      cost_micro_cny: number;
    }>(
      `SELECT created_at, cost_micro_cny
       FROM api_usage_logs
       WHERE ${APP_USAGE_WHERE} AND created_at >= ?
       ORDER BY created_at ASC`,
      [since.getTime()],
    );
    const byDay = new Map<number, { requests: number; costMicroCny: number }>();
    for (const row of rows) {
      const dayStartMs = startOfLocalDay(Number(row.created_at));
      const bucket = byDay.get(dayStartMs) ?? { requests: 0, costMicroCny: 0 };
      bucket.requests += 1;
      bucket.costMicroCny += Number(row.cost_micro_cny);
      byDay.set(dayStartMs, bucket);
    }
    return [...byDay.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([dayStartMs, bucket]) => ({ dayStartMs, ...bucket }));
  }

  private async getDevPeriod(): Promise<DevPeriodRow | null> {
    return this.db.getFirstAsync<DevPeriodRow>(
      `SELECT id, total_micro_cny
       FROM budget_periods
       WHERE ledger = 'dev' AND period_key = 'once'
       LIMIT 1`,
    );
  }

  private async totalsSince(sinceMs: number | null): Promise<CostTotals> {
    const sinceClause = sinceMs === null ? '' : ' AND created_at >= ?';
    const params = sinceMs === null ? [] : [sinceMs];
    const row = await this.db.getFirstAsync<TotalsRow>(
      `SELECT COUNT(*) AS requests,
              COALESCE(SUM(cost_micro_cny), 0) AS cost_micro_cny,
              COALESCE(SUM(input_tokens), 0) AS input_tokens,
              COALESCE(SUM(output_tokens), 0) AS output_tokens
       FROM api_usage_logs
       WHERE ${APP_USAGE_WHERE}${sinceClause}`,
      params,
    );
    return toTotals(row);
  }

  private async listRecords(
    range: CostRange,
    limit: number,
    nowMs: number,
  ): Promise<CostUsageRecord[]> {
    const sinceMs =
      range === 'today'
        ? startOfLocalDay(nowMs)
        : range === 'month'
          ? startOfLocalMonth(nowMs)
          : null;
    return this.queryRecords(sinceMs, limit, '');
  }

  private async listAbnormalRecords(
    limit: number,
  ): Promise<CostUsageRecord[]> {
    return this.queryRecords(
      null,
      limit,
      " AND (request_status != 'success' OR usage_source = 'reserved')",
    );
  }

  private async queryRecords(
    sinceMs: number | null,
    limit: number,
    extraWhere: string,
  ): Promise<CostUsageRecord[]> {
    const sinceClause = sinceMs === null ? '' : ' AND created_at >= ?';
    const params: Array<number> = [];
    if (sinceMs !== null) {
      params.push(sinceMs);
    }
    params.push(limit);
    const rows = await this.db.getAllAsync<UsageLogRow>(
      `SELECT id, created_at, message_id, provider_name, model_name,
              input_tokens, output_tokens, cost_micro_cny,
              usage_source, request_status
       FROM api_usage_logs
       WHERE ${APP_USAGE_WHERE}${sinceClause}${extraWhere}
       ORDER BY created_at DESC, id DESC
       LIMIT ?`,
      params,
    );
    return rows.map(toUsageRecord);
  }

  private async getActiveReservedMicroCny(
    periodId: string | null,
    nowMs: number,
  ): Promise<number> {
    if (periodId === null) {
      return 0;
    }
    const row = await this.db.getFirstAsync<ReservedRow>(
      `SELECT COALESCE(SUM(reserved_micro_cny), 0) AS total
       FROM budget_reservations
       WHERE period_id = ? AND expires_at > ?`,
      [periodId, nowMs],
    );
    return Number(row?.total ?? 0);
  }

  private buildDevBudget(
    period: DevPeriodRow | null,
    usedMicroCny: number,
    reservedMicroCny: number,
  ): CostBudgetScope {
    if (period === null) {
      return notConfigured('dev', '开发预算');
    }
    const totalMicroCny = Number(period.total_micro_cny);
    return {
      key: 'dev',
      label: '开发预算',
      configured: true,
      totalMicroCny,
      usedMicroCny,
      reservedMicroCny,
      remainingMicroCny: Math.max(
        totalMicroCny - usedMicroCny - reservedMicroCny,
        0,
      ),
      usageRatio:
        totalMicroCny > 0
          ? (usedMicroCny + reservedMicroCny) / totalMicroCny
          : null,
    };
  }
}
