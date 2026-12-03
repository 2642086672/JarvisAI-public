import type { MicroCny } from '@/types/jarvis-contracts';
import { budgetLevelFor } from '@/services/budget/budgetGuard';
import type {
  CostGovernanceLevel,
  CostRange,
  CostRequestStatus,
  CostUsageSource,
} from '@/types/cost';
import { formatMicroCny } from '@/utils/format';

/**
 * 成本中心纯函数：时间边界、治理级别、展示格式化与文案映射。
 * 所有金额输入均为 micro CNY 整数。
 */

export const COST_RANGE_OPTIONS: readonly {
  value: CostRange;
  label: string;
}[] = [
  { value: 'today', label: '今日' },
  { value: 'month', label: '本月' },
  { value: 'all', label: '全部' },
];

export const REQUEST_STATUS_LABELS: Record<CostRequestStatus, string> = {
  success: '成功',
  failed: '失败',
  aborted: '已取消',
  interrupted: '中断',
};

export const USAGE_SOURCE_LABELS: Record<CostUsageSource, string> = {
  provider: '官方 usage',
  estimated: '本地估算',
  reserved: '预留入账',
  manual: '手动登记',
  none: '无 usage',
};


/** 本地时区的今日 00:00。 */
export function startOfLocalDay(nowMs: number): number {
  const date = new Date(nowMs);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** 本地时区的本月 1 日 00:00。 */
export function startOfLocalMonth(nowMs: number): number {
  const date = new Date(nowMs);
  date.setDate(1);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

/** 时间筛选对应的起始时间；'all' 返回 null（无下界）。 */
export function rangeStartMs(range: CostRange, nowMs: number): number | null {
  switch (range) {
    case 'today':
      return startOfLocalDay(nowMs);
    case 'month':
      return startOfLocalMonth(nowMs);
    case 'all':
      return null;
  }
}

/**
 * 与 BudgetGuard 完全一致的口径：已用 + 在途预留 / 预算总额。
 * 没有真实预算周期时返回 null（无法判断），不得伪装成 ok。
 */
export function governanceLevelFor(
  usedMicroCny: MicroCny,
  reservedMicroCny: MicroCny,
  totalMicroCny: MicroCny | null,
  thresholds?: readonly [number, number, number],
): CostGovernanceLevel | null {
  if (totalMicroCny === null || totalMicroCny <= 0) {
    return null;
  }
  return budgetLevelFor(
    usedMicroCny + reservedMicroCny,
    totalMicroCny,
    thresholds,
  );
}

/** 等级标签随用户自定义阈值变化，必须读取实际阈值而不是写死 50/80/90。 */
export function governanceLevelLabel(
  level: CostGovernanceLevel,
  thresholds: readonly [number, number, number] = [50, 80, 90],
  hardStopEnabled = true,
): string {
  switch (level) {
    case 'ok':
      return '正常';
    case 'warn50':
      return `预警 ${thresholds[0]}%`;
    case 'warn80':
      return `预警 ${thresholds[1]}%`;
    case 'warn90':
      return `预警 ${thresholds[2]}%`;
    case 'exhausted':
      return hardStopEnabled ? '已用尽 · 硬停止' : '已用尽 · 硬停已关闭';
  }
}

/** micro CNY → ¥x.xx；null 表示“未配置”，绝不渲染为 ¥0.00。 */
export function formatCnyAmount(
  microCny: MicroCny | null,
  digits = 2,
): string {
  return microCny === null ? '未配置' : formatMicroCny(microCny, digits);
}

/** 比例 → 百分比，最多保留一位小数；null 表示“未配置”。 */
export function formatCostPercent(ratio: number | null): string {
  if (ratio === null || !Number.isFinite(ratio)) {
    return '未配置';
  }
  const percent = Math.max(0, ratio) * 100;
  return `${Math.round(percent * 10) / 10}%`;
}

export function isAbnormalUsage(record: {
  requestStatus: CostRequestStatus;
  usageSource: CostUsageSource;
}): boolean {
  return record.requestStatus !== 'success' || record.usageSource === 'reserved';
}
