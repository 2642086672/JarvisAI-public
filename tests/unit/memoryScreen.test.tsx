import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import MemoryScreen from '../../app/(tabs)/memory';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
}));

import { router as mockedRouter } from 'expo-router';

const mockLoadOverview = jest.fn(async () => undefined);
const mockLoadMemories = jest.fn(async () => undefined);
const mockLoadCandidates = jest.fn(async () => undefined);
const mockLoadMemoryOverview = jest.fn(async (_options?: { quiet?: boolean }) => undefined);
const mockOrganizeMemoryOverview = jest.fn(async () => undefined);
const mockUpdateMemory = jest.fn(async (_id: string, _content: string) => true);
const mockRequestForget = jest.fn(async (_id: string) => true);
const mockConfirmForget = jest.fn(async () => true);
const mockCancelForget = jest.fn();
const mockRefreshJmr = jest.fn(async () => undefined);
const mockHydrate = jest.fn(async () => undefined);
const mockRunGovernance = jest.fn(async (_kind: 'merge' | 'expire') => true);
const mockPreviewGovernance = jest.fn(
  async (_kind: 'merge' | 'expire') => '发现 1 组可自动合并的等价记忆。',
);
const mockReviewCandidate = jest.fn(async (_id: string, _decision: string) => undefined);

type MockState = Record<string, unknown>;

const defaultState: MockState = {
  settings: { enabled: true },
  hydrate: mockHydrate,
  error: null,
  loading: false,
  memories: [],
  memoryTotal: 0,
  overview: {
    activeMemories: 0,
    autoMemories: 0,
    sensitivePending: 0,
    lastUpdatedAt: null,
  },
  governance: {
    active: 0,
    archived: 0,
    merged: 0,
    deleted: 0,
    auto_written: 0,
    pending_sensitive: 0,
    pending_conflicts: 0,
    expiring: 0,
    expired_pending: 0,
    recent_events: [],
  },
  governanceBusy: false,
  governanceMessage: null,
  runGovernance: mockRunGovernance,
  previewGovernance: mockPreviewGovernance,
  candidates: [],
  reviewCandidate: mockReviewCandidate,
  loadOverview: mockLoadOverview,
  loadMemories: mockLoadMemories,
  loadCandidates: mockLoadCandidates,
  loadMemoryOverview: mockLoadMemoryOverview,
  organizeMemoryOverview: mockOrganizeMemoryOverview,
  memoryOverview: null,
  memoryOverviewLoading: false,
  memoryOverviewRefreshing: false,
  memoryOverviewError: null,
  memoryOverviewOrganizing: false,
  memoryOverviewOrganizeNote: null,
  updateMemory: mockUpdateMemory,
  requestForget: mockRequestForget,
  confirmForget: mockConfirmForget,
  cancelForget: mockCancelForget,
  pendingTotal: 5,
  refresh: mockRefreshJmr,
};

let mockState: MockState = { ...defaultState };

jest.mock('@/stores/jmeStore', () => ({
  useJmeStore: (selector: (value: MockState) => unknown) => selector(mockState),
}));

jest.mock('@/stores/jmeManagementStore', () => ({
  useJmeManagementStore: (selector: (value: MockState) => unknown) => selector(mockState),
}));

jest.mock('@/stores/jmrStore', () => ({
  useJmrStore: (selector: (value: MockState) => unknown) => selector(mockState),
}));

jest.mock('@/services/jme/jmeProvider', () => ({
  initializeJmeRuntime: jest.fn(async () => ({})),
}));

jest.mock('@/features/jmr', () => {
  const React = require('react');
  const RN = jest.requireActual('react-native') as typeof import('react-native');
  return {
    JmrWorkspace: () => React.createElement(RN.Text, null, 'JMR Workspace'),
  };
});

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function memory(id: string, content: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    content,
    memory_type: 'PROFILE',
    summary: null,
    status: 'ACTIVE',
    importance: 8,
    confidence: 0.9,
    created_at: '2026-11-17T02:00:00Z',
    updated_at: '2026-11-17T02:00:00Z',
    metadata: { candidate_id: 'c1', extracted: true, engine: 'auto-memory' },
    ...extra,
  };
}

function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <MemoryScreen />
    </SafeAreaProvider>,
  );
}

describe('memory screen (auto memory + JMR workspace)', () => {
  beforeEach(() => {
    for (const fn of [
      mockLoadOverview,
      mockLoadMemories,
      mockLoadCandidates,
      mockLoadMemoryOverview,
      mockOrganizeMemoryOverview,
      mockUpdateMemory,
      mockRequestForget,
      mockConfirmForget,
      mockRefreshJmr,
      mockHydrate,
    ]) {
      fn.mockClear();
    }
    mockState = { ...defaultState };
    (mockedRouter.push as jest.Mock).mockClear();
  });

  afterEach(() => {
    cleanup();
  });

  it('renders real overview counts and auto memory without demo wording', async () => {
    mockState = {
      ...mockState,
      memories: [memory('m1', '我叫梅凯龙')],
      memoryTotal: 1,
      overview: {
        activeMemories: 1,
        autoMemories: 1,
        sensitivePending: 2,
        lastUpdatedAt: '2026-11-17T02:00:00Z',
      },
    };
    await renderScreen();

    expect(await screen.findByText('我叫梅凯龙')).toBeTruthy();
    expect(screen.getAllByText('自动写入').length).toBeGreaterThan(0);
    expect(screen.getByText(/2 条敏感信息已保护/)).toBeTruthy();
    expect(screen.queryByText(/演示数据/)).toBeNull();
    expect(mockLoadOverview).toHaveBeenCalled();
  });

  it('filters memories by text without mutating data', async () => {
    mockState = {
      ...mockState,
      memories: [memory('a', '真实记忆A'), memory('b', '另一条B')],
      memoryTotal: 2,
    };
    await renderScreen();

    await fireEvent.changeText(screen.getByLabelText('搜索记忆'), 'A');
    expect(screen.getByText('1 / 2 条记忆')).toBeTruthy();
    expect(screen.queryByText('另一条B')).toBeNull();
  });

  it('shows loading state without pretending data exists', async () => {
    mockState = { ...defaultState, loading: true };
    await renderScreen();
    expect(await screen.findByText('正在读取 JME 记忆…')).toBeTruthy();
  });

  it('shows an empty result as empty, not failure', async () => {
    mockState = { ...defaultState, loading: false, memories: [], memoryTotal: 0 };
    await renderScreen();
    expect(await screen.findByText('暂无记忆')).toBeTruthy();
  });

  it('renders JMR workspace inside the pending tab, not a fifth tab', async () => {
    await renderScreen();
    await screen.findByText('整理');
    await fireEvent.press(screen.getByText('整理'));
    expect(await screen.findByText('JMR Workspace')).toBeTruthy();
  });

  it('loads the memory overview on mount and shows real excerpts', async () => {
    mockState = {
      ...mockState,
      memories: [memory('m1', '我叫梅凯龙')],
      memoryTotal: 1,
      memoryOverview: {
        generated_at: '2026-11-18T08:00:00Z',
        source_version: 'v1',
        eligible_count: 1,
        excluded_count: 0,
        excluded_reasons: {},
        recent_days: 30,
        recent_min_importance: 6.5,
        ai_enhanced: false,
        categories: [
          {
            key: 'profile',
            title: '个人画像',
            summary: '我叫梅凯龙',
            item_count: 1,
            items: [
              {
                memory_id: 'm1',
                memory_type: 'PROFILE',
                excerpt: '我叫梅凯龙',
                created_at: '2026-11-17T02:00:00Z',
                updated_at: '2026-11-17T02:00:00Z',
              },
            ],
            truncated: false,
            uncertain: false,
            conflicts: [],
            available: true,
          },
        ],
      },
    };
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('memory-overview-toggle'));

    expect(screen.getByTestId('memory-overview-summary-profile')).toBeTruthy();
    expect(mockLoadMemoryOverview).toHaveBeenCalled();
  });

  it('opens the original memory from an overview excerpt', async () => {
    mockState = {
      ...mockState,
      memories: [memory('m1', '我叫梅凯龙')],
      memoryTotal: 1,
      memoryOverview: {
        generated_at: '2026-11-18T08:00:00Z',
        source_version: 'v1',
        eligible_count: 1,
        excluded_count: 0,
        excluded_reasons: {},
        recent_days: 30,
        recent_min_importance: 6.5,
        ai_enhanced: false,
        categories: [
          {
            key: 'profile',
            title: '个人画像',
            summary: '我叫梅凯龙',
            item_count: 1,
            items: [
              {
                memory_id: 'm1',
                memory_type: 'PROFILE',
                excerpt: '我叫梅凯龙',
                created_at: '2026-11-17T02:00:00Z',
                updated_at: '2026-11-17T02:00:00Z',
              },
            ],
            truncated: false,
            uncertain: false,
            conflicts: [],
            available: true,
          },
        ],
      },
    };
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('memory-overview-toggle'));

    await fireEvent.press(screen.getByLabelText('查看原始记忆：我叫梅凯龙'));
    expect(await screen.findByText('编辑记忆')).toBeTruthy();
  });

  it('shows the overview empty state when nothing is eligible', async () => {
    mockState = {
      ...mockState,
      memoryOverview: {
        generated_at: '2026-11-18T08:00:00Z',
        source_version: 'v1',
        eligible_count: 0,
        excluded_count: 0,
        excluded_reasons: {},
        recent_days: 30,
        recent_min_importance: 6.5,
        ai_enhanced: false,
        categories: [],
      },
    };
    await renderScreen();
    await fireEvent.press(await screen.findByTestId('memory-overview-toggle'));
    expect(await screen.findByText(/暂无可用于汇总的记忆/)).toBeTruthy();
  });

  it('hides the overview panel inside the 整理 tab', async () => {
    await renderScreen();
    await screen.findByText('整理');
    expect(screen.getByText('记忆汇总')).toBeTruthy();
    await fireEvent.press(screen.getByText('整理'));
    expect(screen.queryByText('记忆汇总')).toBeNull();
  });

  it('opens edit modal and saves through the store', async () => {
    mockState = { ...mockState, memories: [memory('m1', '旧内容')], memoryTotal: 1 };
    await renderScreen();

    await screen.findByText('修改');
    await fireEvent.press(screen.getByText('修改'));
    expect(screen.getByText('编辑记忆')).toBeTruthy();
    await fireEvent.changeText(screen.getByLabelText('记忆内容'), '新内容');
    await fireEvent.press(screen.getByText('保存修改'));

    await waitFor(() => {
      expect(mockUpdateMemory).toHaveBeenCalledWith('m1', '新内容');
    });
  });

  it('requests a two-step forget and never deletes directly', async () => {
    mockState = { ...mockState, memories: [memory('m1', '要遗忘的记忆')], memoryTotal: 1 };
    await renderScreen();

    await screen.findByText('遗忘');
    await fireEvent.press(screen.getByText('遗忘'));
    await waitFor(() => {
      expect(mockRequestForget).toHaveBeenCalledWith('m1');
    });
    expect(mockConfirmForget).not.toHaveBeenCalled();
  });

  it('shows an explicit error banner instead of pretending success', async () => {
    mockState = { ...defaultState, error: 'JME 拒绝访问。' };
    await renderScreen();
    expect(await screen.findByText('操作失败')).toBeTruthy();
    expect(screen.getByText('JME 拒绝访问。')).toBeTruthy();
  });

  it('refresh calls all real readers', async () => {
    await renderScreen();
    await screen.findByText('刷新');
    await fireEvent.press(screen.getByText('刷新'));
    await waitFor(() => {
      expect(mockLoadOverview).toHaveBeenCalled();
      expect(mockLoadMemories).toHaveBeenCalled();
      expect(mockLoadCandidates).toHaveBeenCalled();
      expect(mockRefreshJmr).toHaveBeenCalled();
    });
  });

  it('shows automatic memory counts and no per-item approval for ordinary memories', async () => {
    mockState = {
      ...defaultState,
      overview: {
        activeMemories: 3,
        autoMemories: 3,
        sensitivePending: 0,
        lastUpdatedAt: '2026-11-17T02:00:00Z',
      },
    };
    await renderScreen();

    expect(await screen.findByText('自动保存')).toBeTruthy();
    // Ordinary memories must never expose an approve button.
    expect(screen.queryByText('批准')).toBeNull();
    expect(screen.queryByText('拒绝')).toBeNull();
  });

  it('delegates governance actions to the care center instead of duplicating them', async () => {
    await renderScreen();

    // The memory list must not contain the old one-tap governance buttons.
    expect(screen.queryByText('整理重复')).toBeNull();
    expect(screen.queryByText('清理过期')).toBeNull();

    await fireEvent.press(await screen.findByText('整理'));
    expect(await screen.findByText('JMR Workspace')).toBeTruthy();
  });

  it('sends the primary gradient action to the existing JMR review workspace', async () => {
    await renderScreen();

    await fireEvent.press(screen.getByText('候选审批 / JMR 审核'));
    expect(await screen.findByText('JMR Workspace')).toBeTruthy();
  });

  it('keeps the read-only JKG graph entry and only navigates, never writes', async () => {
    await renderScreen();

    expect(screen.getByText('知识图谱')).toBeTruthy();
    expect(screen.queryByText(/添加记忆/)).toBeNull();
    await fireEvent.press(screen.getByText('知识图谱'));
    expect(mockedRouter.push).toHaveBeenCalledWith('/jkg');
  });
});

