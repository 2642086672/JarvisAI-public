import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render } from '@testing-library/react-native';
import { JaiPlanTraceCard } from '@/components/JaiPlanTraceCard';
import type { JaiExecutionTrace } from '@/services/jai/types';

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

describe('JaiPlanTraceCard', () => {
  const baseTrace: JaiExecutionTrace = {
    intent: 'plan_and_act',
    intentSource: 'rule',
    modelTierUsed: { fastModel: 'gpt-4o-mini', primaryModel: 'gpt-4o' },
    steps: [
      {
        id: 'step_1',
        title: '搜索记忆',
        toolName: 'memory_search',
        args: { query: '偏好' },
        riskLevel: 'L0',
        status: 'succeeded',
        retries: 0,
        durationMs: 120,
        summary: '命中 2 条记忆',
      },
      {
        id: 'step_2',
        title: '查询成本',
        toolName: 'cost_summary',
        args: { range: 'today' },
        riskLevel: 'L0',
        status: 'succeeded',
        retries: 0,
        durationMs: 45,
        summary: '3 次请求',
      },
    ],
    pendingApproval: null,
    summary: '已完成 2 步：搜索记忆 · 查询成本',
    totalDurationMs: 165,
  };

  it('renders collapsed summary by default and expands steps on press', async () => {
    const { getByTestId, queryByTestId, getByText } = await render(
      <JaiPlanTraceCard trace={baseTrace} />,
    );

    expect(getByText('已完成 2 步：搜索记忆 · 查询成本')).toBeTruthy();
    expect(queryByTestId('jai-trace-steps')).toBeNull();

    await fireEvent.press(getByTestId('jai-trace-toggle'));
    expect(getByTestId('jai-trace-steps')).toBeTruthy();
    expect(getByText('命中 2 条记忆')).toBeTruthy();
  });

  it('renders L2/L3 approval card and fires approve/reject callbacks', async () => {
    const onApprove = jest.fn<(id: string) => void>();
    const onReject = jest.fn<(id: string) => void>();
    const traceWithApproval: JaiExecutionTrace = {
      ...baseTrace,
      pendingApproval: {
        requestId: 'req-99',
        stepId: 'step_3',
        toolName: 'remote_agent_dispatch',
        toolLabel: '远程派发任务',
        riskLevel: 'L2',
        argsSummary: 'projectId=proj-1, message=run tests',
        reason: '需要您的明确批准',
        createdAt: 1000,
      },
    };

    const { getByTestId, getByText } = await render(
      <JaiPlanTraceCard
        onApprove={onApprove}
        onReject={onReject}
        trace={traceWithApproval}
      />,
    );

    expect(getByTestId('jai-approval-card')).toBeTruthy();
    expect(getByText('L2 受控操作')).toBeTruthy();

    await fireEvent.press(getByTestId('jai-approval-reject'));
    expect(onReject).toHaveBeenCalledWith('req-99');

    await fireEvent.press(getByTestId('jai-approval-approve'));
    expect(onApprove).toHaveBeenCalledWith('req-99');
  });
});
