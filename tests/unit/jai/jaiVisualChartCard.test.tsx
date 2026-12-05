import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render } from '@testing-library/react-native';
import { JaiVisualChartCard } from '@/components/JaiVisualChartCard';
import type { JaiCostBreakdownVisualData } from '@/services/jai/types';

jest.mock('@/hooks/useColorTheme', () => ({
  useColorTheme: () => ({
    colors: {
      bgElevated: '#FFFFFF',
      bgSecondary: '#F2F2F7',
      cardBorder: '#E5E5EA',
      text: '#111111',
      textSecondary: '#666666',
      textTertiary: '#999999',
      accent: '#007AFF',
      danger: '#FF3B30',
    },
  }),
}));

describe('JaiVisualChartCard', () => {
  const baseData: JaiCostBreakdownVisualData = {
    type: 'cost_breakdown',
    title: '双端用量与成本概览',
    mobile: {
      requests: 5,
      costCny: '¥0.25',
      costCnyNumber: 0.25,
      inputTokens: 1200,
      outputTokens: 600,
      totalTokens: 1800,
      budgetRatio: 0.5,
      budgetUsedLabel: '¥10.00',
      budgetTotalLabel: '¥20.00',
    },
    desktop: {
      connected: true,
      todayUsd: 0.42,
      monthUsd: 3.15,
      inputTokens: 5000,
      outputTokens: 2000,
      cacheTokens: 1200,
      totalTokens: 8200,
    },
    dailyTrend: [
      { date: '2026-12-04', label: '12-04', costLabel: '$0.30', tokens: 4000, value: 4000 },
      { date: '2026-12-05', label: '12-05', costLabel: '$0.42', tokens: 8200, value: 8200 },
    ],
  };

  it('renders dual-end KPIs, interactive 7-day trend bar, and green budget bar (<70%)', async () => {
    const { getByTestId, getByText } = await render(
      <JaiVisualChartCard data={baseData} />,
    );

    expect(getByTestId('jai-visual-chart-card')).toBeTruthy();
    expect(getByText('¥0.25')).toBeTruthy();
    expect(getByText('$0.4200')).toBeTruthy();

    await fireEvent.press(getByTestId('jai-trend-bar-2026-12-04'));
    expect(getByTestId('jai-visual-trend-detail').props.children.join('')).toContain('2026-12-04');

    const budgetFill = getByTestId('jai-visual-budget-fill');
    expect(budgetFill.props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ backgroundColor: '#34C759' })]),
    );
  });

  it('switches budget progress bar color at 70% (orange) and 90% (red)', async () => {
    const warnData: JaiCostBreakdownVisualData = {
      ...baseData,
      mobile: { ...baseData.mobile, budgetRatio: 0.78 },
    };
    const { getByTestId, rerender } = await render(
      <JaiVisualChartCard data={warnData} />,
    );
    expect(getByTestId('jai-visual-budget-fill').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ backgroundColor: '#FF9500' })]),
    );

    const dangerData: JaiCostBreakdownVisualData = {
      ...baseData,
      mobile: { ...baseData.mobile, budgetRatio: 0.95 },
    };
    await rerender(<JaiVisualChartCard data={dangerData} />);
    expect(getByTestId('jai-visual-budget-fill').props.style).toEqual(
      expect.arrayContaining([expect.objectContaining({ backgroundColor: '#FF3B30' })]),
    );
  });
});
