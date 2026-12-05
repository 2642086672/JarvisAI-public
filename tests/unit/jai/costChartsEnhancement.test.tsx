import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render } from '@testing-library/react-native';
import { CostBreakdownCard } from '@/components/cost/CostBreakdownCard';
import { CostTrendCard } from '@/components/cost/CostTrendCard';

jest.mock('@/hooks/useColorTheme', () => ({
  useColorTheme: () => ({
    colors: {
      card: '#FFFFFF',
      text: '#111111',
      textSecondary: '#666666',
      textTertiary: '#999999',
      accent: '#007AFF',
      brandStart: '#5AC8FA',
      separator: '#E5E5EA',
      controlBg: '#F2F2F7',
      bgSecondary: '#F2F2F7',
      userBubbleText: '#FFFFFF',
      bgElevated: '#FFFFFF',
      cardBorder: '#E5E5EA',
    },
    radii: { card: 16 },
    cardShadow: {},
  }),
}));

describe('CostTrendCard & CostBreakdownCard enhancements', () => {
  it('shows selected day detail when tapping a bar in CostTrendCard', async () => {
    const { getByTestId, getByText } = await render(
      <CostTrendCard
        mode={7}
        onChangeMode={jest.fn()}
        points={[
          { key: '2026-12-04', label: '12-04', costMicroCny: 100_000, tokens: 1000 },
          { key: '2026-12-05', label: '12-05', costMicroCny: 250_000, tokens: 2500 },
        ]}
      />,
    );

    await fireEvent.press(getByTestId('cost-trend-card-bar-2026-12-05'));
    expect(getByTestId('cost-trend-card-selected-detail')).toBeTruthy();
    expect(getByText(/2026-12-05/)).toBeTruthy();
  });

  it('renders horizontal proportion bars in CostBreakdownCard', async () => {
    const { getByTestId, getByText } = await render(
      <CostBreakdownCard
        rows={[
          { key: 'app-opencode', name: 'OpenCode', usd: 0.75, cny: 5.4 },
          { key: 'app-codex', name: 'Codex', usd: 0.25, cny: 1.8 },
        ]}
        title="电脑端 · 按工具"
      />,
    );

    expect(getByTestId('breakdown-bar-app-opencode')).toBeTruthy();
    expect(getByTestId('breakdown-bar-app-codex')).toBeTruthy();
    expect(getByText(/75%/)).toBeTruthy();
    expect(getByText(/25%/)).toBeTruthy();
  });
});
