import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import type {
  CostBudgetScope,
  CostBudgetView,
  CostCenterSnapshot,
  CostGovernanceView,
  CostTotals,
  CostUsageRecord,
} from '@/types/cost';
import { readCostCenterSnapshot } from '@/services/cost/costCenterProvider';
import CostScreen from '../../app/(tabs)/budget';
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

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function totals(
  costMicroCny = 0,
  requests = 0,
  inputTokens = 0,
  outputTokens = 0,
): CostTotals {
  return { costMicroCny, requests, inputTokens, outputTokens };
}

function scope(
  key: CostBudgetScope['key'],
  label: string,
  values?: {
    totalMicroCny: number;
    usedMicroCny: number;
    reservedMicroCny: number;
  },
): CostBudgetScope {
  if (values === undefined) {
    return {
      key,
      label,
      configured: false,
      totalMicroCny: null,
      usedMicroCny: null,
      reservedMicroCny: null,
      remainingMicroCny: null,
      usageRatio: null,
    };
  }
  const consumed = values.usedMicroCny + values.reservedMicroCny;
  return {
    key,
    label,
    configured: true,
    totalMicroCny: values.totalMicroCny,
    usedMicroCny: values.usedMicroCny,
    reservedMicroCny: values.reservedMicroCny,
    remainingMicroCny: Math.max(
      values.totalMicroCny - consumed,
      0,
    ),
    usageRatio: consumed / values.totalMicroCny,
  };
}

function budget(options?: {
  used?: number;
  reserved?: number;
  total?: number;
}): CostBudgetView {
  return {
    dev: scope('dev', '开发预算', {
      totalMicroCny: options?.total ?? 20_000_000,
      usedMicroCny: options?.used ?? 5_500_000,
      reservedMicroCny: options?.reserved ?? 500_000,
    }),
    daily: scope('daily', '日预算'),
    monthly: scope('monthly', '月预算'),
    perRequest: scope('perRequest', '单次调用预算'),
  };
}

function unconfiguredBudget(): CostBudgetView {
  return {
    dev: scope('dev', '开发预算'),
    daily: scope('daily', '日预算'),
    monthly: scope('monthly', '月预算'),
    perRequest: scope('perRequest', '单次调用预算'),
  };
}

function record(overrides: Partial<CostUsageRecord> = {}): CostUsageRecord {
  const inputTokens = overrides.inputTokens ?? 123;
  const outputTokens = overrides.outputTokens ?? 45;
  return {
    id: 'usage_1',
    createdAt: new Date(2026, 10, 17, 9, 5, 0).getTime(),
    messageId: null,
    requestId: 'usage_1',
    providerName: 'DeepSeek',
    modelName: 'deepseek-chat',
    inputTokens,
    outputTokens,
    totalTokens: inputTokens + outputTokens,
    costMicroCny: 1_234_000,
    usageSource: 'provider',
    requestStatus: 'success',
    ...overrides,
  };
}

function governance(
  level: CostGovernanceView['level'],
  abnormalRecords: readonly CostUsageRecord[] = [],
): CostGovernanceView {
  return {
    level,
    hardStop: level === 'exhausted',
    abnormalRecords,
  };
}

function snapshot(
  overrides: Partial<CostCenterSnapshot> = {},
): CostCenterSnapshot {
  return {
    generatedAt: new Date(2026, 10, 17, 12, 0, 0).getTime(),
    range: 'today',
    today: totals(1_500_000, 2, 1_000, 200),
    month: totals(3_500_000, 4, 2_500, 500),
    total: totals(5_500_000, 6, 4_000, 800),
    budget: budget(),
    governance: governance('ok'),
    records: [record()],
    hasUsage: true,
    ...overrides,
  };
}

function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <CostScreen />
    </SafeAreaProvider>,
  );
}

async function waitForOverview() {
  await waitFor(() => {
    expect(screen.getByText('成本总览')).toBeTruthy();
  });
}

describe('cost center screen (real SQLite data, read-only)', () => {
  beforeEach(() => {
    mockRead.mockReset();
    mockRead.mockResolvedValue(snapshot());
    useCostStore.getState().reset();
  });

  afterEach(() => {
    cleanup();
    useCostStore.getState().reset();
  });

  it('renders real overview amounts, tokens, budget and usage percentage', async () => {
    await renderScreen();
    await waitForOverview();

    expect(screen.getByText('¥1.50')).toBeTruthy();
    expect(screen.getByText('¥3.50')).toBeTruthy();
    expect(screen.getByText('¥20.00')).toBeTruthy();
    expect(screen.getByText('¥5.50')).toBeTruthy();
    expect(screen.getByText('¥0.50')).toBeTruthy();
    expect(screen.getByText('使用 30%')).toBeTruthy();
    expect(screen.getByText('6 次')).toBeTruthy();
    expect(screen.getByText('4,000')).toBeTruthy();
    expect(screen.getByText('800')).toBeTruthy();
  });

  it('shows "暂无数据/未配置" instead of fake zero amounts when empty', async () => {
    mockRead.mockResolvedValue(
      snapshot({
        today: totals(),
        month: totals(),
        total: totals(),
        budget: unconfiguredBudget(),
        governance: governance(null),
        records: [],
        hasUsage: false,
      }),
    );

    await renderScreen();
    await waitFor(() => {
      expect(screen.getByText('预算未配置')).toBeTruthy();
    });

    expect(screen.getAllByText('暂无数据').length).toBeGreaterThanOrEqual(5);
    expect(screen.getAllByText('未配置').length).toBeGreaterThanOrEqual(4);
    expect(screen.queryByText('¥0.00')).toBeNull();
    expect(screen.queryByText('¥20.00')).toBeNull();
    expect(screen.queryByText(/使用 \d/)).toBeNull();
  });

  it('records tab shows request id, provider/model, tokens, cost and sources', async () => {
    mockRead.mockResolvedValue(
      snapshot({
        range: 'today',
        records: [record({ requestId: 'msg_123', messageId: 'msg_123' })],
      }),
    );

    await renderScreen();
    await waitForOverview();
    fireEvent.press(screen.getByText('流水'));

    await waitFor(() => {
      expect(screen.getByText(/请求 ID：msg_123/)).toBeTruthy();
    });
    expect(screen.getByText('DeepSeek · deepseek-chat')).toBeTruthy();
    expect(screen.getByText('实际成本 ¥1.23')).toBeTruthy();
    expect(screen.getByText(/输入 123/)).toBeTruthy();
    expect(screen.getByText(/总计 168/)).toBeTruthy();
    expect(screen.getByText('request_status：成功')).toBeTruthy();
    expect(screen.getByText('usage_source：官方 usage')).toBeTruthy();
  });

  it('record range filter reloads with today/month/all', async () => {
    await renderScreen();
    await waitForOverview();
    fireEvent.press(screen.getByText('流水'));

    await waitFor(() => {
      expect(screen.getByText('全部')).toBeTruthy();
    });
    fireEvent.press(screen.getByText('全部'));

    await waitFor(() => {
      expect(mockRead).toHaveBeenLastCalledWith(
        expect.objectContaining({ range: 'all' }),
      );
    });
    await waitFor(() => {
      expect(screen.getByText('最近 1 条（最多 50 条）')).toBeTruthy();
    });
  });

  it('budget tab reads 20 CNY and marks daily/monthly/per-request as not configured', async () => {
    await renderScreen();
    await waitForOverview();
    fireEvent.press(screen.getByText('预算'));

    await waitFor(() => {
      expect(screen.getByText('其他预算维度')).toBeTruthy();
    });
    expect(screen.getByText('日预算')).toBeTruthy();
    expect(screen.getByText('月预算')).toBeTruthy();
    expect(screen.getByText('单次调用预算')).toBeTruthy();
    expect(screen.getByText('¥20.00')).toBeTruthy();
    expect(screen.getAllByText('未配置')).toHaveLength(3);
  });

  it('shows hard stop banner only when governance level is exhausted', async () => {
    mockRead.mockResolvedValue(
      snapshot({
        budget: budget({ used: 20_000_000, reserved: 0 }),
        governance: governance('exhausted', [
          record({
            id: 'usage_failed',
            requestId: 'usage_failed',
            requestStatus: 'failed',
            usageSource: 'estimated',
          }),
        ]),
      }),
    );

    await renderScreen();
    await waitForOverview();
    fireEvent.press(screen.getByText('治理'));

    await waitFor(() => {
      expect(screen.getByText('预算已用尽 · 硬停止')).toBeTruthy();
    });
    expect(screen.getByText('已用尽 · 硬停止')).toBeTruthy();
    expect(screen.getByText('异常')).toBeTruthy();
    expect(screen.getByText(/请求 ID：usage_failed/)).toBeTruthy();
    expect(screen.queryByText('暂无异常记录。')).toBeNull();
  });

  it('does not show any hard-stop status for warn levels', async () => {
    mockRead.mockResolvedValue(
      snapshot({
        budget: budget({ used: 16_500_000, reserved: 0 }),
        governance: governance('warn80'),
      }),
    );

    await renderScreen();
    await waitForOverview();
    fireEvent.press(screen.getByText('治理'));

    await waitFor(() => {
      expect(screen.getByText('预警 80%')).toBeTruthy();
    });
    expect(screen.queryByText(/硬停止/)).toBeNull();
    expect(screen.getByText('预算预警')).toBeTruthy();
  });

  it('shows an explicit error state and can retry', async () => {
    mockRead.mockRejectedValueOnce(new Error('database unavailable'));

    await renderScreen();

    await waitFor(() => {
      expect(screen.getByText('读取失败')).toBeTruthy();
    });
    expect(screen.getByText('无法读取成本数据')).toBeTruthy();
    expect(screen.queryByText('成本总览')).toBeNull();

    mockRead.mockResolvedValue(snapshot());
    fireEvent.press(screen.getByText('重试'));

    await waitForOverview();
  });
});
