import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render } from '@testing-library/react-native';
import {
  JaiVizPendingPlaceholder,
  JaiVizRenderer,
} from '@/components/viz/JaiVizRenderer';

jest.mock('@/hooks/useColorTheme', () => ({
  useColorTheme: () => ({
    colors: {
      bgElevated: '#FFFFFF',
      bgSecondary: '#F2F2F7',
      cardBorder: '#E5E5EA',
      separator: '#E5E5EA',
      text: '#111111',
      textSecondary: '#666666',
      textTertiary: '#999999',
      accent: '#007AFF',
      danger: '#FF3B30',
    },
  }),
}));

describe('JaiVizRenderer', () => {
  it('renders pending placeholder', async () => {
    const { getByTestId, getByText } = await render(<JaiVizPendingPlaceholder />);
    expect(getByTestId('jai-viz-pending')).toBeTruthy();
    expect(getByText('正在生成可视化视图…')).toBeTruthy();
  });

  it('renders metric_grid, breakdown_bar, comparison_table, and timeline_steps', async () => {
    const { getByTestId, getByText, rerender } = await render(
      <JaiVizRenderer
        spec={{
          type: 'metric_grid',
          title: '核心指标',
          items: [
            { label: '手机端', value: '¥0.01', subtext: '16 次', tone: 'accent' },
            { label: '电脑端', value: '$15.99', tone: 'good' },
          ],
        }}
      />,
    );
    expect(getByTestId('jai-viz-metric-grid')).toBeTruthy();
    expect(getByText('¥0.01')).toBeTruthy();

    await rerender(
      <JaiVizRenderer
        spec={{
          type: 'breakdown_bar',
          title: 'Token 占比',
          segments: [
            { label: '输入', value: 30 },
            { label: '输出', value: 70 },
          ],
        }}
      />,
    );
    expect(getByTestId('jai-viz-breakdown-bar')).toBeTruthy();
    expect(getByText('30%')).toBeTruthy();
    expect(getByText('70%')).toBeTruthy();

    await rerender(
      <JaiVizRenderer
        spec={{
          type: 'comparison_table',
          title: '方案对比',
          headers: ['方案', '成本'],
          rows: [['Flash', '低']],
        }}
      />,
    );
    expect(getByTestId('jai-viz-comparison-table')).toBeTruthy();
    expect(getByText('Flash')).toBeTruthy();

    await rerender(
      <JaiVizRenderer
        spec={{
          type: 'timeline_steps',
          title: '执行流程',
          steps: [{ title: '检索记忆', badge: 'L0', detail: '命中 2 条', done: true }],
        }}
      />,
    );
    expect(getByTestId('jai-viz-timeline-steps')).toBeTruthy();
    expect(getByText('检索记忆')).toBeTruthy();
  });

  it('supports interactive bar_chart selection and checklist toggling', async () => {
    const { getByTestId, getByText, rerender } = await render(
      <JaiVizRenderer
        spec={{
          type: 'bar_chart',
          title: '近 2 天趋势',
          items: [
            { label: '12-04', value: 100, unit: 'tok' },
            { label: '12-05', value: 250, unit: 'tok' },
          ],
        }}
      />,
    );
    expect(getByTestId('jai-viz-bar-chart')).toBeTruthy();
    await fireEvent.press(getByTestId('jai-viz-bar-0'));
    expect(getByText(/12-04：100 tok/)).toBeTruthy();

    await rerender(
      <JaiVizRenderer
        spec={{
          type: 'checklist',
          title: '部署清单',
          items: [
            { id: 'c1', text: '运行单测', checked: false },
            { id: 'c2', text: '提交分支', checked: true },
          ],
        }}
      />,
    );
    const checkRow = getByTestId('jai-viz-check-c1');
    expect(checkRow.props.accessibilityState.checked).toBe(false);
    await fireEvent.press(checkRow);
    expect(getByTestId('jai-viz-check-c1').props.accessibilityState.checked).toBe(true);
  });

  it('renders line_chart with interactive node selection and key_value_card', async () => {
    const { getByTestId, getByText, rerender } = await render(
      <JaiVizRenderer
        spec={{
          type: 'line_chart',
          title: 'AAPL 5日收盘',
          unit: 'USD',
          trend: 'up',
          points: [
            { label: '12-04', value: 225.0 },
            { label: '12-05', value: 230.5 },
          ],
        }}
      />,
    );
    expect(getByTestId('jai-viz-line-chart')).toBeTruthy();
    await fireEvent.press(getByTestId('jai-viz-line-node-0'));
    expect(getByText(/12-04：225 USD/)).toBeTruthy();

    await rerender(
      <JaiVizRenderer
        spec={{
          type: 'key_value_card',
          title: '参数摘要',
          rows: [{ label: '处理器', value: 'M4 Pro', badge: '旗舰' }],
        }}
      />,
    );
    expect(getByTestId('jai-viz-key-value')).toBeTruthy();
    expect(getByText('M4 Pro')).toBeTruthy();
    expect(getByText('旗舰')).toBeTruthy();
  });
});
