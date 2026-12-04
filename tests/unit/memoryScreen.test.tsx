import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import MemoryScreen from '../../app/(tabs)/memory';
import type { UnifiedMemory } from '@/services/memory/types';

jest.mock('expo-symbols', () => ({
  SymbolView: () => null,
}));

jest.mock('expo-router', () => ({
  router: { push: jest.fn() },
}));

import { router as mockedRouter } from 'expo-router';

const mockRefresh = jest.fn(async (_query?: string) => undefined);
const mockCreateMemory = jest.fn(async (_content: string) => true);
const mockUpdateMemory = jest.fn(async (_id: string, _patch: Record<string, unknown>) => true);
const mockDeleteMemory = jest.fn(async (_id: string) => true);
const mockSyncNow = jest.fn(async () => null);

type MockUnifiedState = {
  backend: 'remote_desktop' | 'local_app';
  degraded: boolean;
  connected: boolean;
  memoryCount: number;
  pendingSyncCount: number;
  items: readonly UnifiedMemory[];
  total: number;
  searchDegraded: boolean;
  loading: boolean;
  syncing: boolean;
  error: string | null;
  lastSyncedAt: string | null;
  refresh: typeof mockRefresh;
  createMemory: typeof mockCreateMemory;
  updateMemory: typeof mockUpdateMemory;
  deleteMemory: typeof mockDeleteMemory;
  syncNow: typeof mockSyncNow;
};

const defaultState: MockUnifiedState = {
  backend: 'remote_desktop',
  degraded: false,
  connected: true,
  memoryCount: 0,
  pendingSyncCount: 0,
  items: [],
  total: 0,
  searchDegraded: false,
  loading: false,
  syncing: false,
  error: null,
  lastSyncedAt: null,
  refresh: mockRefresh,
  createMemory: mockCreateMemory,
  updateMemory: mockUpdateMemory,
  deleteMemory: mockDeleteMemory,
  syncNow: mockSyncNow,
};

let mockState: MockUnifiedState = { ...defaultState };

jest.mock('@/stores/unifiedMemoryStore', () => ({
  useUnifiedMemoryStore: (selector: (value: MockUnifiedState) => unknown) => selector(mockState),
}));

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function memory(
  id: string,
  content: string,
  extra: Partial<UnifiedMemory> = {},
): UnifiedMemory {
  return {
    id,
    content,
    summary: null,
    memoryType: 'PROFILE',
    importance: 8,
    confidence: 0.9,
    status: 'ACTIVE',
    createdAt: '2026-11-17T02:00:00Z',
    updatedAt: '2026-11-17T02:00:00Z',
    ...extra,
  };
}

async function renderScreen() {
  return render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <MemoryScreen />
    </SafeAreaProvider>,
  );
}

describe('memory screen (unifiedJmeService)', () => {
  beforeEach(() => {
    for (const fn of [
      mockRefresh,
      mockCreateMemory,
      mockUpdateMemory,
      mockDeleteMemory,
      mockSyncNow,
    ]) {
      fn.mockClear();
    }
    mockState = { ...defaultState };
    (mockedRouter.push as jest.Mock).mockClear();
  });

  afterEach(() => {
    cleanup();
    jest.restoreAllMocks();
  });

  it('loads via unifiedMemoryStore and shows remote desktop JME mode', async () => {
    mockState = {
      ...mockState,
      backend: 'remote_desktop',
      memoryCount: 1,
      total: 1,
      items: [memory('m1', '我叫梅凯龙')],
    };
    await renderScreen();

    await waitFor(() => {
      expect(mockRefresh).toHaveBeenCalledTimes(1);
    });
    expect(await screen.findByText('桌面端 JME')).toBeTruthy();
    expect(screen.getByText(/当前已连接桌面端内置 JME（共 1 条记忆）/)).toBeTruthy();
    expect(screen.getByText('我叫梅凯龙')).toBeTruthy();
  });

  it('shows local offline JME mode cleanly when degraded without fetch failed banner', async () => {
    mockState = {
      ...mockState,
      backend: 'local_app',
      degraded: true,
      memoryCount: 2,
      pendingSyncCount: 1,
      total: 2,
      items: [memory('m1', '离线记录', { pendingSync: true })],
    };
    await renderScreen();

    expect(await screen.findByText('本地离线 JME')).toBeTruthy();
    expect(screen.getByText(/桌面端暂不可达，已无缝切换为本地离线 JME（待同步 1 条）/)).toBeTruthy();
    expect(screen.queryByText(/fetch failed/i)).toBeNull();
  });

  it('filters memories by query and type', async () => {
    mockState = {
      ...mockState,
      memoryCount: 2,
      total: 2,
      items: [
        memory('m1', '我叫梅凯龙', { memoryType: 'PROFILE' }),
        memory('m2', '项目使用 Expo Router', { memoryType: 'PROJECT' }),
      ],
    };
    await renderScreen();

    expect(await screen.findByText('我叫梅凯龙')).toBeTruthy();
    expect(screen.getByText('项目使用 Expo Router')).toBeTruthy();

    await fireEvent.changeText(screen.getByLabelText('搜索记忆'), 'Expo');
    await waitFor(() => {
      expect(screen.queryByText('我叫梅凯龙')).toBeNull();
    });
    expect(screen.getByText('项目使用 Expo Router')).toBeTruthy();
  });

  it('supports creating, editing, and deleting a memory through unifiedMemoryStore', async () => {
    const alertSpy = jest.spyOn(Alert, 'alert').mockImplementation((_t, _m, buttons) => {
      const confirm = buttons?.find((b) => b.style === 'destructive');
      confirm?.onPress?.();
    });

    mockState = {
      ...mockState,
      memoryCount: 1,
      total: 1,
      items: [memory('m1', '原始记忆内容')],
    };
    await renderScreen();

    await fireEvent.press(await screen.findByText('新增'));
    await fireEvent.changeText(await screen.findByPlaceholderText('输入记忆内容'), '新增的长期记忆');
    await fireEvent.press(screen.getByText('保存修改'));
    await waitFor(() => {
      expect(mockCreateMemory).toHaveBeenCalledWith('新增的长期记忆');
    });

    await fireEvent.press(screen.getByText('修改'));
    await fireEvent.changeText(await screen.findByPlaceholderText('输入记忆内容'), '修改后的记忆');
    await fireEvent.press(screen.getByText('保存修改'));
    await waitFor(() => {
      expect(mockUpdateMemory).toHaveBeenCalledWith('m1', { content: '修改后的记忆' });
    });

    await fireEvent.press(screen.getByText('遗忘'));
    expect(alertSpy).toHaveBeenCalled();
    await waitFor(() => {
      expect(mockDeleteMemory).toHaveBeenCalledWith('m1');
    });
  });

  it('switches to organize tab and renders unified status counts and sync button', async () => {
    mockState = {
      ...mockState,
      backend: 'local_app',
      memoryCount: 3,
      pendingSyncCount: 2,
      total: 3,
      items: [
        memory('m1', '活跃一'),
        memory('m2', '活跃二'),
        memory('m3', '已归档', { status: 'ARCHIVED' }),
      ],
    };
    await renderScreen();

    fireEvent.press(screen.getByTestId('memory-primary-action'));

    expect(await screen.findByText('本地离线 JME · 整理与同步状态')).toBeTruthy();
    expect(screen.getByText('长期记忆总数')).toBeTruthy();
    expect(screen.getByText('自动保存 / 活跃')).toBeTruthy();
    expect(screen.getByText('待同步变更')).toBeTruthy();
    expect(screen.getByText('待确认项')).toBeTruthy();

    fireEvent.press(screen.getByText('立即同步'));
    await waitFor(() => {
      expect(mockSyncNow).toHaveBeenCalledTimes(1);
    });
  });

  it('navigates to JKG screen from knowledge graph card', async () => {
    await renderScreen();
    fireEvent.press(await screen.findByText('知识图谱'));
    expect(mockedRouter.push).toHaveBeenCalledWith('/jkg');
  });
});
