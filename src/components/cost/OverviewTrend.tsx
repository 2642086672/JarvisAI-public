import { useMemo, useState } from 'react';
import type { CostOverviewMerge, CostScope } from '@/types/ccSwitchUsage';
import { CostTrendCard, type TrendRange } from './CostTrendCard';
import { buildTrendPoints } from './trendSeries';

/**
 * 三态（全部 / 手机端 / 电脑端）成本趋势。
 *
 * 数据直接来自 `mergeCostOverview` 的完整 `dailyTrend`（不截断），
 * 再按 7/30 天窗口补 0 对齐；金额统一换算成 micro CNY 后绘图。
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

type OverviewTrendProps = {
  merge: CostOverviewMerge;
  scope: CostScope;
  nowMs: number;
};

export function OverviewTrend({ merge, scope, nowMs }: OverviewTrendProps) {
  const [mode, setMode] = useState<TrendRange>(30);
  const points = useMemo(
    () => buildTrendPoints(scopeSeries(merge, scope), nowMs, mode),
    [merge, scope, nowMs, mode],
  );

  const scopeLabel =
    scope === 'mobile' ? '手机端' : scope === 'pc' ? '电脑端' : '手机端 + 电脑端折算';

  return (
    <CostTrendCard
      emptyDescription={`近 ${mode} 天没有按日流水，暂不绘制趋势。`}
      footer="按本地日期聚合；缺失日期补 0，金额按当前汇率折算后四舍五入展示。"
      mode={mode}
      onChangeMode={setMode}
      points={points}
      scopeLabel={scopeLabel}
    />
  );
}
