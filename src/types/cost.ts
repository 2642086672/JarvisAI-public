import type { EpochMs, Id, MicroCny } from '@/types/jarvis-contracts';

/**
 * 成本中心（COST-UI-01）。
 *
 * 数据来源只允许本机 SQLite：
 * - api_usage_logs（entry_source='app'，voided_at IS NULL）
 * - budget_periods（ledger='dev'，period_key='once'）
 * - budget_reservations（在途预留，用于与 BudgetGuard 的余量口径保持一致）
 *
 * 金额一律使用 MicroCny 整数；界面展示时才折算为 CNY。
 * 日/月/单次预算在当前 v1 账本中没有数据来源，因此类型上只允许“未配置”。
 */

export type CostRange = 'today' | 'month' | 'all';

export type CostRequestStatus =
  | 'success'
  | 'failed'
  | 'aborted'
  | 'interrupted';

export type CostUsageSource =
  | 'provider'
  | 'estimated'
  | 'reserved'
  | 'manual'
  | 'none';

export type CostGovernanceLevel =
  | 'ok'
  | 'warn50'
  | 'warn80'
  | 'warn90'
  | 'exhausted';

export type CostBudgetScopeKey = 'dev' | 'daily' | 'monthly' | 'perRequest';

export interface CostUsageRecord {
  /** api_usage_logs.id */
  id: Id;
  createdAt: EpochMs;
  /** messages.id；手动/中断记录可能为 null。 */
  messageId: Id | null;
  /** 页面展示的请求 ID：message_id 优先，缺失时回落到流水 id。 */
  requestId: Id;
  providerName: string;
  modelName: string;
  inputTokens: number;
  outputTokens: number;
  totalTokens: number;
  costMicroCny: MicroCny;
  usageSource: CostUsageSource;
  requestStatus: CostRequestStatus;
}

export interface CostTotals {
  costMicroCny: MicroCny;
  requests: number;
  inputTokens: number;
  outputTokens: number;
}

/**
 * 单个预算维度。configured=false 时所有金额必须为 null，
 * 界面只显示“未配置”，不得渲染 0 元冒充已生效预算。
 */
export interface CostBudgetScope {
  key: CostBudgetScopeKey;
  label: string;
  configured: boolean;
  totalMicroCny: MicroCny | null;
  usedMicroCny: MicroCny | null;
  reservedMicroCny: MicroCny | null;
  remainingMicroCny: MicroCny | null;
  /** 已用 + 在途预留占总额的比例；未配置为 null。 */
  usageRatio: number | null;
}

export interface CostBudgetView {
  dev: CostBudgetScope;
  daily: CostBudgetScope;
  monthly: CostBudgetScope;
  perRequest: CostBudgetScope;
}

/** 按本地日聚合的真实流水；只包含有记录的日，不补零。 */
export interface CostDailyPoint {
  dayStartMs: EpochMs;
  requests: number;
  costMicroCny: MicroCny;
}

export interface CostGovernanceView {
  /** 未读取到 dev 预算周期时为 null：无法判断，不得冒充 ok。 */
  level: CostGovernanceLevel | null;
  /** 仅 level='exhausted' 且硬停开启时为 true。 */
  hardStop: boolean;
  /** 用户是否开启 100% 硬停（UI-POLISH-02）；缺省视为开启。 */
  hardStopEnabled?: boolean;
  /** 当前预警阈值 [50,80,90] 等，缺省为默认值。 */
  thresholds?: readonly [number, number, number];
  abnormalRecords: readonly CostUsageRecord[];
}

export interface CostCenterSnapshot {
  generatedAt: EpochMs;
  range: CostRange;
  today: CostTotals;
  month: CostTotals;
  /** 全部 dev 应用流水（用于 20 元一次性预算的已用金额）。 */
  total: CostTotals;
  budget: CostBudgetView;
  governance: CostGovernanceView;
  /** 当前时间筛选下的最近 50 条。 */
  records: readonly CostUsageRecord[];
  /** dev 应用流水是否存在任意记录。 */
  hasUsage: boolean;
  /** 最近 30 个本地日的真实按日流水（不受时间筛选与 50 条上限影响）。 */
  dailyTrend?: readonly CostDailyPoint[];
}

/**
 * 旧 T1.3 演示数据类型。成本页已不再使用；
 * 仅保留给 src/constants/demo.ts 的演示数据工厂，避免破坏既有引用。
 *
 * @deprecated 真实成本中心请使用 CostCenterSnapshot 及其子类型。
 */
export interface ModelUsageSummary {
  modelName: string;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  costMicroCny: MicroCny;
}

/**
 * @deprecated 真实成本中心请使用 CostUsageRecord。
 */
export interface CostRecord {
  id: Id;
  createdAt: EpochMs;
  modelName: string;
  inputTokens: number;
  outputTokens: number;
  costMicroCny: MicroCny;
  isEstimated: boolean;
}

/**
 * @deprecated 真实成本中心请使用 CostCenterSnapshot。
 */
export interface CostSummary {
  periodLabel: string;
  budgetMicroCny: MicroCny;
  spentMicroCny: MicroCny;
  estimatedMicroCny: MicroCny;
  requests: number;
  inputTokens: number;
  outputTokens: number;
  modelUsage: readonly ModelUsageSummary[];
  records: readonly CostRecord[];
}
