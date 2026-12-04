import type { MicroCny } from '@/types/jarvis-contracts';

/**
 * COST-CCSWITCH-01：电脑端（CC Switch）用量与统一账本类型契约。
 *
 * 数据来源：pc-bridge 只读接口
 * - GET /api/v1/bridge/usage/cc-switch/summary
 * - GET /api/v1/bridge/usage/cc-switch/logs
 *
 * 线上契约一律 snake_case，本文件只描述移动端内部 camelCase 领域模型；
 * snake_case ↔ camelCase 的容错映射集中在
 * src/services/bridge/bridgeClient.ts（mapCcSwitchSummary / mapCcSwitchLogs）。
 *
 * 金额口径：
 * - 电脑端（CC Switch）原始金额为 USD（浮点，6 位小数精度）；
 * - 手机端账本为 micro CNY 整数，展示时才折算为 CNY；
 * - 合并视图统一输出 CNY（已按汇率折算、四舍五入到 6 位小数）。
 *
 * 硬停边界（红线）：本文件不参与、不导出任何预算拦截判定。
 * budgetGuard 的 100% 硬停只作用于手机端新请求，电脑端数据只做展示。
 */

/** CC Switch 数据库不可用原因；可用时为 null。 */
export type CcSwitchAvailabilityReason = 'db_not_found' | 'db_unavailable';

export interface CcSwitchTotals {
  todayUsd: number;
  monthUsd: number;
  rangeUsd: number;
  requestCount: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  totalTokens?: number;
}

export interface CcSwitchAppBreakdown {
  /** 电脑端工具标识（opencode / codex / claude_code / workbuddy …）。 */
  appType: string;
  requestCount: number;
  totalCostUsd: number;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
}

export interface CcSwitchModelBreakdown {
  model: string;
  providerName: string;
  requestCount: number;
  totalCostUsd: number;
}

export interface CcSwitchDailyPoint {
  /** 电脑端本地自然日，固定 YYYY-MM-DD。 */
  date: string;
  requestCount: number;
  totalCostUsd: number;
  inputTokens?: number;
  outputTokens?: number;
  cacheReadTokens?: number;
  cacheCreationTokens?: number;
  totalTokens?: number;
}

export interface CcSwitchSummary {
  available: boolean;
  reason: CcSwitchAvailabilityReason | null;
  /** 服务端回显的统计天数（已钳制 1..90）。 */
  days: number;
  startDate?: string | null;
  endDate?: string | null;
  currency: 'USD';
  /** 服务端统计时刻（ISO 字符串）；缺失为 null。 */
  asOf: string | null;
  totals: CcSwitchTotals;
  byApp: CcSwitchAppBreakdown[];
  byModel: CcSwitchModelBreakdown[];
  dailyTrend: CcSwitchDailyPoint[];
}

export interface CcSwitchLogItem {
  requestId: string;
  /**
   * 秒级 Unix 时间戳（与电脑端契约 created_at 一致）。
   * 合并账本时统一换算为毫秒：occurredAtMs = createdAt * 1000。
   */
  createdAt: number;
  appType: string;
  providerName: string;
  model: string;
  statusCode: number | null;
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheCreationTokens: number;
  totalCostUsd: number;
  dataSource: string;
}

export interface CcSwitchLogs {
  available: boolean;
  reason: CcSwitchAvailabilityReason | null;
  items: CcSwitchLogItem[];
}

/* ------------------------------------------------------------------ *
 * 合并层：手机端 + 电脑端统一视图
 * ------------------------------------------------------------------ */

/** 成本视图范围：全部 / 手机端 / 电脑端（CC Switch）。 */
export type CostScope = 'all' | 'mobile' | 'pc';

/** 账本流水来源标签。 */
export type CostSourceTag = 'mobile' | 'pc-ccswitch';

export interface CcSwitchSyncSettings {
  /** 是否启用电脑端用量同步（关闭后不发请求、不影响手机端账本）。 */
  enabled: boolean;
  /** USD → CNY 汇率，默认 7.2；合法区间 (0, 100]。 */
  usdToCnyRate: number;
  /** 是否把折算后的电脑端花费计入预算预警展示（仅展示开关，不影响硬停）。 */
  includeInAlerts: boolean;
}

export interface MergedCostTotals {
  todayCny: number;
  monthCny: number;
  rangeCny: number;
  requests: number;
}

export interface MergedDailyPoint {
  /** 本地自然日 YYYY-MM-DD。 */
  date: string;
  mobileCny: number;
  pcCny: number;
  totalCny: number;
  mobileTokens?: number;
  pcTokens?: number;
  totalTokens?: number;
  mobileInputTokens?: number;
  mobileOutputTokens?: number;
  pcInputTokens?: number;
  pcOutputTokens?: number;
}

export interface CostScopeView {
  scope: CostScope;
  totals: MergedCostTotals;
  dailyTrend: readonly MergedDailyPoint[];
}

export interface CostOverviewMerge {
  all: CostScopeView;
  mobile: CostScopeView;
  pc: CostScopeView;
  /** 电脑端数据是否可用（不可用 / 未配置时三套视图中的 pc 金额均为 0）。 */
  ccSwitchAvailable: boolean;
  usdToCnyRate: number;
  /** 仅表示展示口径：true 时才把电脑端折算金额纳入预警展示。 */
  includePcInAlerts: boolean;
}

export interface LedgerItem {
  /** 带来源前缀的唯一键，避免手机端与电脑端撞号。 */
  id: string;
  source: CostSourceTag;
  occurredAtMs: number;
  /** 可读标题：手机端为模型名，电脑端为工具可读名（OpenCode/Codex…）。 */
  title: string;
  /** 次级说明：手机端为服务商名，电脑端为服务商名或模型。 */
  subtitle: string | null;
  modelOrTool: string;
  inputTokens: number;
  outputTokens: number;
  costUsd: number | null;
  costCny: number;
  /** 手机端请求状态或电脑端 HTTP 状态码（字符串）。 */
  status: string | null;
}

/** 同步失败的固定分类；成功为 null。 */
export type CcSwitchSyncFailureReason =
  | 'not_configured'
  | 'unavailable'
  | 'network';

export interface CcSwitchSyncResult {
  available: boolean;
  reason: CcSwitchSyncFailureReason | null;
  summary: CcSwitchSummary | null;
  /** 固定中文文案，绝不包含地址、令牌或服务端原文。 */
  message: string | null;
  fetchedAt: number;
}

/**
 * 手机端金额常量：CostCenterSnapshot 的金额单位为 micro CNY。
 * 这里只作为换算常量，供合并层与测试引用。
 */
export const MICRO_CNY_PER_CNY = 1_000_000 as const;

/** 展示/换算常量（类型放这里是为了让消费方无需重复硬编码）。 */
export const CC_SWITCH_USD_CURRENCY: 'USD' = 'USD';

export type CcSwitchMoney = MicroCny;
