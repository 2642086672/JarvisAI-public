import type { CostTrendPoint, TrendRange } from './CostTrendCard';
import { dayKeyFromMs, dayLabelFromMs } from './costAmounts';

/**
 * 趋势序列对齐：把「只有有流水日期」的真实数据补齐成连续自然日窗口。
 *
 * - 窗口按设备本地时区计算，最后一天为 `nowMs` 所在自然日（或自定义结束日）；
 * - 缺失日期补 0（不是伪造金额，而是「当天没有调用」的真实结果）；
 * - 输出按日期升序。
 */

function parseLocalDay(raw: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw.trim());
  if (!match) {
    return null;
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const date = new Date(year, month - 1, day);
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null;
  }
  date.setHours(0, 0, 0, 0);
  return date;
}

export function buildTrendPoints(
  byDay: ReadonlyMap<string, number>,
  nowMs: number,
  days: TrendRange,
  tokenByDay?: ReadonlyMap<string, number>,
  customRange?: { startDate: string; endDate: string } | null,
): CostTrendPoint[] {
  const anchor = new Date(nowMs);
  anchor.setHours(0, 0, 0, 0);

  let start = anchor;
  let count: number = days === 'custom' ? 7 : days;

  if (days === 'custom' && customRange) {
    const parsedStart = parseLocalDay(customRange.startDate);
    const parsedEnd = parseLocalDay(customRange.endDate);
    if (parsedStart && parsedEnd && parsedStart.getTime() <= parsedEnd.getTime()) {
      start = parsedStart;
      const diffDays = Math.round((parsedEnd.getTime() - parsedStart.getTime()) / 86_400_000) + 1;
      count = Math.max(1, Math.min(90, diffDays));
    }
  } else {
    const startCopy = new Date(anchor.getTime());
    startCopy.setDate(startCopy.getDate() - (count - 1));
    start = startCopy;
  }

  const points: CostTrendPoint[] = [];
  for (let offset = 0; offset < count; offset += 1) {
    const date = new Date(start.getTime());
    date.setDate(date.getDate() + offset);
    const key = dayKeyFromMs(date.getTime());
    points.push({
      key,
      label: dayLabelFromMs(date.getTime()),
      costMicroCny: byDay.get(key) ?? 0,
      tokens: tokenByDay?.get(key) ?? 0,
    });
  }
  return points;
}
