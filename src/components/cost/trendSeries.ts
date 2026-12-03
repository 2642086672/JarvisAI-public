import type { CostTrendPoint, TrendRange } from './CostTrendCard';
import { dayKeyFromMs, dayLabelFromMs } from './costAmounts';

/**
 * 趋势序列对齐：把「只有有流水日期」的真实数据补齐成连续自然日窗口。
 *
 * - 窗口按设备本地时区计算，最后一天为 `nowMs` 所在自然日；
 * - 缺失日期补 0（不是伪造金额，而是「当天没有调用」的真实结果）；
 * - 输出按日期升序，长度严格等于 days。
 */

export function buildTrendPoints(
  byDay: ReadonlyMap<string, number>,
  nowMs: number,
  days: TrendRange,
): CostTrendPoint[] {
  const anchor = new Date(nowMs);
  anchor.setHours(0, 0, 0, 0);

  const points: CostTrendPoint[] = [];
  for (let offset = days - 1; offset >= 0; offset -= 1) {
    const date = new Date(anchor.getTime());
    date.setDate(date.getDate() - offset);
    const key = dayKeyFromMs(date.getTime());
    points.push({
      key,
      label: dayLabelFromMs(date.getTime()),
      costMicroCny: byDay.get(key) ?? 0,
    });
  }
  return points;
}
