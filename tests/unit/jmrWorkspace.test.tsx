import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

const mockRefresh = jest.fn(async () => undefined);
const mockLoadStatus = jest.fn(async () => undefined);
const mockLoadProposals = jest.fn(async () => undefined);
const mockSetFilter = jest.fn(async (_filter: string) => undefined);
const mockLoadDetail = jest.fn(async (_proposalId: string) => undefined);
const mockClearDetail = jest.fn();
const mockLoadRuns = jest.fn(async () => undefined);
const mockLoadHistory = jest.fn(async () => undefined);
const mockReview = jest.fn(async (..._args: [string, string, string?]) => null);
const mockControlRun = jest.fn(async (_taskId: string, _action: string) => true);
const mockLoadOverview = jest.fn(async () => undefined);
const mockLoadCandidates = jest.fn(async () => undefined);
const mockReviewCandidate = jest.fn(async (_id: string, _decision: string) => undefined);
const mockPreviewGovernance = jest.fn(
  async (_kind: 'merge' | 'expire') => '发现 1 组可自动合并的等价记忆。',
);
const mockRunGovernance = jest.fn(async (_kind: 'merge' | 'expire') => true);

type MockState = Record<string, unknown>;

let mockState: MockState = {};

jest.mock('@/stores/jmrStore', () => ({
  JMR_REVIEW_ACTOR: 'JarvisAI-iOS',
  useJmrStore: (selector: (state: MockState) => unknown) => selector(mockState),
}));

jest.mock('@/stores/jmeStore', () => ({
  useJmeStore: (selector: (state: MockState) => unknown) => selector(mockState),
}));

jest.mock('@/stores/jmeManagementStore', () => ({
  useJmeManagementStore: (selector: (state: MockState) => unknown) =>
    selector(mockState),
}));

import { JmrWorkspace } from '@/features/jmr/JmrWorkspace';
import { useSettingsStore } from '@/stores/settingsStore';

const PROPOSAL = {
  proposal_id: 'proposal-1',
  rule: 'CONFLICT',
  status: 'PENDING',
  source_table: 'memory_corrections',
  source_memory_ids: ['m1', 'm2'],
  lineage: [],
  task_id: 'task-1',
  run_id: 'run-1',
  algorithm_version: 'jmr-v1',
  projection_digest: 'digest',
  confidence: 0.55,
  claim_type: 'FACT',
  sensitivity: 'NORMAL',
  conflict_class: 'WORDING_DIFF',
  generation: 1,
  evidence: [],
  source_fingerprint: 'fp',
  source_watermark: 'wm',
  created_at: '2026-11-17T02:00:00Z',
  expires_at: '2026-12-17T02:00:00Z',
  review: { status: 'PENDING', authoritative: false, source: 'stored_snapshot' },
  corrupt_reason: null,
};

const DETAIL = {
  ...PROPOSAL,
  before_state_json:
    '{"content":"我养了两只猫","created_at":"2026-11-10T00:00:00Z","memory_id":"m1","status":"ACTIVE"}',
  after_state_json:
    '{"content":"用户养有两只猫","created_at":"2026-11-11T00:00:00Z","memory_id":"m2","status":"ACTIVE"}',
};

const APPROVED = {
  ...PROPOSAL,
  proposal_id: 'proposal-2',
  status: 'APPROVED',
};

const RUN = {
  task_id: 'task-1',
  status: 'RUNNING',
  run_id: 'run-1',
  event_count: 3,
  last_event: 'START',
  failure_reason: '',
  retry_count: 0,
  retry_eligible: false,
  created_at: null,
};

const STATUS = {
  governance_active: false,
  p1_schema_installed: true,
  p1_tables_present: ['p1_tasks', 'p1_task_events'],
  algorithm_version: 'jmr-v1',
  llm_online: false,
  notes: [],
  expired_pending: 0,
  breaker_tripped: false,
  automatic_execution_authorized: false,
  daily_spend_cny: 0,
  monthly_spend_cny: 0,
  daily_budget_cny: 0,
  monthly_budget_cny: 0,
};

const GOVERNANCE = {
  active: 171,
  archived: 12,
  merged: 7,
  deleted: 5,
  auto_written: 3,
  pending_sensitive: 2,
  pending_conflicts: 0,
  expiring: 0,
  expired_pending: 0,
  recent_events: [
    {
      memory_id: 'memory-a',
      action: 'CREATE',
      created_at: '2026-11-18T05:00:00Z',
      engine: 'auto-memory',
    },
    {
      memory_id: 'memory-b',
      action: 'AUTO_UPDATE',
      created_at: '2026-11-18T04:00:00Z',
      engine: 'auto_governance',
    },
    {
      memory_id: 'memory-c',
      action: 'AUTO_MERGE_CONFIRM',
      created_at: '2026-11-18T03:00:00Z',
      engine: 'auto_governance',
    },
    {
      memory_id: 'memory-d',
      action: 'AUTO_EXPIRE',
      created_at: '2026-11-18T02:00:00Z',
      engine: 'auto_governance',
    },
  ],
};

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function baseState(overrides: MockState = {}): MockState {
  return {
    settings: { enabled: true },
    overview: {
      activeMemories: 171,
      autoMemories: 3,
      sensitivePending: 2,
      lastUpdatedAt: '2026-11-18T05:00:00Z',
    },
    governance: GOVERNANCE,
    candidates: [],
    error: null,
    loading: false,
    governanceBusy: false,
    governanceMessage: null,
    loadOverview: mockLoadOverview,
    loadCandidates: mockLoadCandidates,
    reviewCandidate: mockReviewCandidate,
    previewGovernance: mockPreviewGovernance,
    runGovernance: mockRunGovernance,
    statusInfo: STATUS,
    statusPhase: 'ready',
    statusError: null,
    pendingTotal: 1,
    pendingError: null,
    proposals: [PROPOSAL],
    proposalsTotal: 1,
    proposalsPage: 1,
    proposalsPageSize: 10,
    proposalsStatusFilter: 'PENDING',
    proposalsPhase: 'ready',
    proposalsError: null,
    selectedProposalId: null,
    detail: null,
    detailPhase: 'idle',
    detailError: null,
    runs: [RUN],
    runsPhase: 'ready',
    runsError: null,
    historyProposals: [APPROVED],
    historyPhase: 'ready',
    historyError: null,
    reviewPhase: 'idle',
    reviewError: null,
    reviewReceipt: null,
    reviewProposalId: null,
    controlPhase: 'idle',
    controlTaskId: null,
    controlAction: null,
    controlError: null,
    controlMessage: null,
    refresh: mockRefresh,
    loadStatus: mockLoadStatus,
    loadProposals: mockLoadProposals,
    setProposalsStatusFilter: mockSetFilter,
    loadDetail: mockLoadDetail,
    clearDetail: mockClearDetail,
    loadRuns: mockLoadRuns,
    loadHistoryProposals: mockLoadHistory,
    review: mockReview,
    controlRun: mockControlRun,
    ...overrides,
  };
}

function renderWorkspace() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <JmrWorkspace />
    </SafeAreaProvider>,
  );
}

describe('JmrWorkspace（智能记忆整理中心）', () => {
  beforeEach(() => {
    mockLoadOverview.mockClear();
    mockLoadCandidates.mockClear();
    mockLoadDetail.mockClear();
    mockSetFilter.mockClear();
    mockReview.mockClear();
    mockPreviewGovernance.mockClear();
    mockRunGovernance.mockClear();
    mockControlRun.mockClear();
    mockLoadHistory.mockClear();
    useSettingsStore.getState().reset();
    mockState = baseState();
  });

  afterEach(() => {
    cleanup();
    useSettingsStore.getState().reset();
  });

  it('展示真实概览、维护状态和整理历史，不使用演示数字', async () => {
    await renderWorkspace();

    expect(mockLoadOverview).toHaveBeenCalled();
    expect(mockLoadCandidates).toHaveBeenCalled();
    expect(mockLoadHistory).toHaveBeenCalled();
    expect(screen.getByText('贾维斯在替你维护记忆')).toBeTruthy();
    expect(screen.getByText('长期记忆')).toBeTruthy();
    expect(screen.getByText('171')).toBeTruthy();
    expect(screen.getByText('普通记忆自动保存')).toBeTruthy();
    expect(screen.getByText('累计 3 条由对话自动保存，无需逐条审核。')).toBeTruthy();
    expect(screen.getByText('自动保存了一条记忆')).toBeTruthy();
    expect(screen.getByText('确认了一条记忆差异')).toBeTruthy();
    expect(screen.queryByText(/演示数据/)).toBeNull();
  });

  it('只把真实待确认差异放入“需要你留意”，并可打开详情', async () => {
    await renderWorkspace();

    expect(screen.getByText('记忆差异 1 条')).toBeTruthy();
    await fireEvent.press(screen.getByText('涉及 2 条记忆的差异'));

    expect(mockLoadDetail).toHaveBeenCalledWith('proposal-1');
  });

  it('详情展示双方原文与处理影响，确认后才调用审核接口', async () => {
    mockState = baseState({
      detail: DETAIL,
      detailPhase: 'ready',
      selectedProposalId: 'proposal-1',
    });
    await renderWorkspace();

    await fireEvent.press(screen.getByText('涉及 2 条记忆的差异'));

    expect(await screen.findByText('记忆差异详情')).toBeTruthy();
    expect(screen.getByText('我养了两只猫')).toBeTruthy();
    expect(screen.getByText('用户养有两只猫')).toBeTruthy();
    expect(screen.getByText('只记录本次判断，不改写任何记忆内容。')).toBeTruthy();
    expect(mockReview).not.toHaveBeenCalled();

    await fireEvent.press(screen.getByText('保留现状，结束检查'));
    expect(screen.getByText('结束本次检查？')).toBeTruthy();
    await fireEvent.press(screen.getByText('确认'));

    await waitFor(() =>
      expect(mockReview).toHaveBeenCalledWith('proposal-1', 'approve', ''),
    );
  });

  it('忽略建议同样需要二次确认，并明确不会改写记忆', async () => {
    mockState = baseState({
      detail: DETAIL,
      detailPhase: 'ready',
      selectedProposalId: 'proposal-1',
    });
    await renderWorkspace();

    await fireEvent.press(screen.getByText('涉及 2 条记忆的差异'));
    await fireEvent.press(screen.getByText('判断为误报，忽略'));

    expect(screen.getByText('忽略这条建议？')).toBeTruthy();
    expect(
      screen.getByText('只会关闭这条建议，不会改写、合并或删除任何记忆。'),
    ).toBeTruthy();
    await fireEvent.press(screen.getByText('确认忽略'));

    await waitFor(() =>
      expect(mockReview).toHaveBeenCalledWith('proposal-1', 'reject', ''),
    );
  });

  it('状态筛选调用真实加载动作，完整列表按需展开', async () => {
    await renderWorkspace();

    expect(screen.queryByText('已确认')).toBeNull();
    await fireEvent.press(screen.getByText('查看全部 1 条'));
    await fireEvent.press(screen.getByText('已确认'));

    expect(mockSetFilter).toHaveBeenCalledWith('APPROVED');
  });

  it('JMR 不可用时明确提示，不伪造空成功状态', async () => {
    mockState = baseState({
      statusInfo: null,
      statusPhase: 'unavailable',
      statusError: '无法连接 JMR 后端，请检查 JME 服务地址或网络。',
      pendingTotal: null,
      proposals: [],
      proposalsTotal: 0,
      proposalsPhase: 'unavailable',
      proposalsError: '无法连接 JMR 后端，请检查 JME 服务地址或网络。',
      historyProposals: [],
      governance: { ...GOVERNANCE, pending_sensitive: 0, recent_events: [] },
    });

    await renderWorkspace();

    expect(screen.getAllByText(/整理建议：后端不可用/).length).toBeGreaterThan(0);
    expect(screen.getAllByText(/无法连接 JMR 后端/).length).toBeGreaterThan(0);
    expect(screen.queryByText('没有待确认的差异')).toBeNull();
    expect(screen.getByText('目前没有需要你判断的问题')).toBeTruthy();
  });

  it('没有待确认事项时展示真实空状态', async () => {
    mockState = baseState({
      pendingTotal: 0,
      proposals: [],
      proposalsTotal: 0,
      governance: {
        ...GOVERNANCE,
        pending_sensitive: 0,
        recent_events: [],
      },
      historyProposals: [],
    });
    await renderWorkspace();

    expect(screen.getByText('目前没有需要你判断的问题')).toBeTruthy();
    expect(
      screen.getAllByText(/还没有整理记录/).length,
    ).toBeGreaterThan(0);
  });

  it('高级工具先预览再执行，不在普通界面暴露技术字段', async () => {
    await renderWorkspace();

    expect(screen.queryByText('P1 任务表')).toBeNull();
    await fireEvent.press(screen.getByText('高级诊断与维护工具'));
    expect(screen.getByText('P1 任务表')).toBeTruthy();

    await fireEvent.press(screen.getByText('检查并整理重复记忆'));
    await waitFor(() =>
      expect(mockPreviewGovernance).toHaveBeenCalledWith('merge'),
    );

    await fireEvent.press(screen.getByText('检查并归档过期记忆'));
    await waitFor(() =>
      expect(mockPreviewGovernance).toHaveBeenCalledWith('expire'),
    );
  });

  it('深色主题下仍渲染关键内容', async () => {
    useSettingsStore.setState({ themePreference: 'dark' });
    await renderWorkspace();

    expect(screen.getByText('贾维斯在替你维护记忆')).toBeTruthy();
    expect(screen.getByText('记忆维护状态')).toBeTruthy();
    expect(screen.getByText('整理历史')).toBeTruthy();
  });
});
