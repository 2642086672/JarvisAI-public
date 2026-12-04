import { useMemo, useState } from 'react';
import { useCcSwitchCostStore } from '@/stores/ccSwitchCostStore';
import type { CostOverviewMerge, CostScope } from '@/types/ccSwitchUsage';
import { CostTrendCard, type TrendRange, type TrendTokenSummary } from './CostTrendCard';
import { dayKeyFromMs } from './costAmounts';
import { buildTrendPoints } from './trendSeries';

/**
 * 三态（全部 / 手机端 / 电脑端）成本趋势。
 *
 * 数据直接来自 `mergeCostOverview` 的完整 `dailyTrend`（不截断），
 * 支持 当日 / 7 天 / 30 天 / 自定义时间窗口补 0 对齐，并汇总展示对应时间范围的 Token 用量。
 */

const MICRO_CNY_PER_CNY = 1_000_000;

function scopeSeries(
  merge: CostOverviewMerge,
  scope: CostScope,
): Map<string, number> {
  const view = scope === 'mobile' ? merge.mobile : scope === 'pc' ? merge.pc : merge.all;
  const map = new Map<string, number>();
  for (const point of view.dailyTrend) {
    const cny =
      scope === 'mobile'
        ? point.mobileCny
        : scope === 'pc'
          ? point.pcCny
          : point.totalCny;
    map.set(point.date, Math.round(cny * MICRO_CNY_PER_CNY));
  }
  return map;
}

function scopeTokenMaps(merge: CostOverviewMerge, scope: CostScope) {
  const view = scope === 'mobile' ? merge.mobile : scope === 'pc' ? merge.pc : merge.all;
  const totalMap = new Map<string, number>();
  const detailMap = new Map<string, { input: number; output: number }>();
  for (const point of view.dailyTrend) {
    const total =
      scope === 'mobile'
        ? point.mobileTokens ?? 0
        : scope === 'pc'
          ? point.pcTokens ?? 0
          : point.totalTokens ?? 0;
    const input =
      scope === 'mobile'
        ? point.mobileInputTokens ?? 0
        : scope === 'pc'
          ? point.pcInputTokens ?? 0
          : (point.mobileInputTokens ?? 0) + (point.pcInputTokens ?? 0);
    const output =
      scope === 'mobile'
        ? point.mobileOutputTokens ?? 0
        : scope === 'pc'
          ? point.pcOutputTokens ?? 0
          : (point.mobileOutputTokens ?? 0) + (point.pcOutputTokens ?? 0);
    totalMap.set(point.date, total);
    detailMap.set(point.date, { input, output });
  }
  return { totalMap, detailMap };
}

type OverviewTrendProps = {
  merge: CostOverviewMerge;
  scope: CostScope;
  nowMs: number;
};

export function OverviewTrend({ merge, scope, nowMs }: OverviewTrendProps) {
  const todayStr = dayKeyFromMs(nowMs);
  const weekAgoDate = new Date(nowMs);
  weekAgoDate.setDate(weekAgoDate.getDate() - 6);
  const defaultStart = dayKeyFromMs(weekAgoDate.getTime());

  const [mode, setMode] = useState<TrendRange>(30);
  const [customStart, setCustomStart] = useState(defaultStart);
  const [customEnd, setCustomEnd] = useState(todayStr);
  const syncCcSwitch = useCcSwitchCostStore((state) => state.sync);

  const { totalMap, detailMap } = useMemo(
    () => scopeTokenMaps(merge, scope),
    [merge, scope],
  );

  const points = useMemo(
    () =>
      buildTrendPoints(
        scopeSeries(merge, scope),
        nowMs,
        mode,
        totalMap,
        mode === 'custom' ? { startDate: customStart, endDate: customEnd } : null,
      ),
    [merge, scope, nowMs, mode, totalMap, customStart, customEnd],
  );

  const tokenSummary = useMemo<TrendTokenSummary>(() => {
    let totalTokens = 0;
    let inputTokens = 0;
    let outputTokens = 0;
    for (const point of points) {
      totalTokens += point.tokens ?? 0;
      const detail = detailMap.get(point.key);
      if (detail) {
        inputTokens += detail.input;
        outputTokens += detail.output;
      }
    }
    return { totalTokens, inputTokens, outputTokens };
  }, [points, detailMap]);

  const handleChangeMode = (next: TrendRange) => {
    setMode(next);
    if (scope !== 'mobile') {
      if (next === 'custom') {
        void syncCcSwitch(30, { startDate: customStart, endDate: customEnd });
      } else {
        void syncCcSwitch(next);
      }
    }
  };

  const handleApplyCustom = (startDate: string, endDate: string) => {
    if (!startDate || !endDate) {
      return;
    }
    setCustomStart(startDate);
    setCustomEnd(endDate);
    if (scope !== 'mobile') {
      void syncCcSwitch(30, { startDate, endDate });
    }
  };

  const scopeLabel =
    scope === 'mobile' ? '手机端' : scope === 'pc' ? '电脑端' : '手机端 + 电脑端折算';

  return (
    <CostTrendCard
      customEndDate={customEnd}
      customStartDate={customStart}
      emptyDescription={
        mode === 1
          ? '当日没有按日流水，暂不绘制趋势。'
          : mode === 'custom'
            ? `${customStart} ~ ${customEnd} 没有按日流水，暂不绘制趋势。`
            : `近 ${mode} 天没有按日流水，暂不绘制趋势。`
      }
      footer="按本地日期聚合；缺失日期补 0，金额按当前汇率折算后四舍五入展示。"
      mode={mode}
      onApplyCustomRange={handleApplyCustom}
      onChangeMode={handleChangeMode}
      points={points}
      scopeLabel={scopeLabel}
      tokenSummary={tokenSummary}
    />
  );
}
