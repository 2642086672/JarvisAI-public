import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import CostScreen from '../../app/(tabs)/budget';
import { readCostCenterSnapshot } from '@/services/cost/costCenterProvider';
import { useCostStore } from '@/stores/costStore';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('@/services/cost/costCenterProvider', () => ({
  readCostCenterSnapshot: jest.fn(),
}));

const mockRead = readCostCenterSnapshot as jest.MockedFunction<
  typeof readCostCenterSnapshot
>;

const SCOPE = (key: 'dev' | 'daily' | 'monthly' | 'perRequest', label: string) => ({
  key,
  label,
  configured: false,
  totalMicroCny: null,
  usedMicroCny: null,
  reservedMicroCny: null,
  remainingMicroCny: null,
  usageRatio: null,
});

describe('cost screen (real data only, no fabricated demo)', () => {
  beforeEach(() => {
    mockRead.mockReset();
    mockRead.mockResolvedValue({
      generatedAt: Date.now(),
      range: 'today',
      today: { costMicroCny: 0, requests: 0, inputTokens: 0, outputTokens: 0 },
      month: { costMicroCny: 0, requests: 0, inputTokens: 0, outputTokens: 0 },
      total: { costMicroCny: 0, requests: 0, inputTokens: 0, outputTokens: 0 },
      budget: {
        dev: SCOPE('dev', '开发预算'),
        daily: SCOPE('daily', '日预算'),
        monthly: SCOPE('monthly', '月预算'),
        perRequest: SCOPE('perRequest', '单次调用预算'),
      },
      governance: { level: null, hardStop: false, abnormalRecords: [] },
      records: [],
      hasUsage: false,
    });
    useCostStore.getState().reset();
  });

  afterEach(() => {
    cleanup();
    useCostStore.getState().reset();
  });

  it('renders the real cost surface and never the old demo values', async () => {
    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { height: 852, width: 393, x: 0, y: 0 },
          insets: { bottom: 34, left: 0, right: 0, top: 59 },
        }}
      >
        <CostScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('成本总览')).toBeTruthy();
    });
    expect(screen.getAllByText('暂无数据').length).toBeGreaterThan(0);
    expect(screen.getAllByText('未配置').length).toBeGreaterThan(0);
    expect(screen.queryByText('¥12.34')).toBeNull();
    expect(screen.queryByText(/¥100\.00/)).toBeNull();
    expect(screen.queryByText('128,400')).toBeNull();
    expect(screen.queryByText('32,800')).toBeNull();
    expect(screen.queryByText('DeepSeek Flash')).toBeNull();
    expect(screen.queryByText('DeepSeek Pro')).toBeNull();
    expect(screen.queryByText('GPT Mini')).toBeNull();
    expect(screen.queryByText('演示数据，不是真实账单')).toBeNull();
  });

  it('exposes no clear, restore or write actions', async () => {
    await render(
      <SafeAreaProvider
        initialMetrics={{
          frame: { height: 852, width: 393, x: 0, y: 0 },
          insets: { bottom: 34, left: 0, right: 0, top: 59 },
        }}
      >
        <CostScreen />
      </SafeAreaProvider>,
    );

    await waitFor(() => {
      expect(screen.getByText('成本总览')).toBeTruthy();
    });
    expect(screen.queryByText('恢复演示数据')).toBeNull();
    expect(screen.queryByText('清空')).toBeNull();
    expect(screen.queryByText('清空演示数据')).toBeNull();
  });
});
