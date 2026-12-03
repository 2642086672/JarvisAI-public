import { afterEach, describe, expect, it, jest } from '@jest/globals';
import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import {
  MemoryOverviewPanel,
  formatUpdatedAt,
} from '@/components/memory/MemoryOverviewPanel';
import type { JmeOverview, JmeOverviewCategory } from '@/types/jmeOverview';

const SAFE_AREA_METRICS = {
  frame: { height: 852, width: 393, x: 0, y: 0 },
  insets: { bottom: 34, left: 0, right: 0, top: 59 },
};

function category(
  key: string,
  title: string,
  overrides: Partial<JmeOverviewCategory> = {},
): JmeOverviewCategory {
  return {
    key,
    title,
    summary: `${title}摘要`,
    item_count: 1,
    items: [
      {
        memory_id: `${key}-mem-1`,
        memory_type: 'SEMANTIC',
        excerpt: `${title}原始记忆`,
        created_at: '2026-11-17T02:00:00Z',
        updated_at: '2026-11-17T02:00:00Z',
      },
    ],
    truncated: false,
    uncertain: false,
    conflicts: [],
    available: true,
    ...overrides,
  };
}

function overview(overrides: Partial<JmeOverview> = {}): JmeOverview {
  return {
    generated_at: '2026-11-18T08:00:00Z',
    source_version: 'abc123',
    eligible_count: 3,
    excluded_count: 1,
    excluded_reasons: { personal_sensitive: 1 },
    recent_days: 30,
    recent_min_importance: 6.5,
    categories: [
      category('profile', '个人画像'),
      category('work', '工作与职业'),
      category('interests', '兴趣与偏好'),
      category('projects', '长期项目'),
    ],
    ai_enhanced: false,
    ...overrides,
  };
}

async function renderPanel(
  props: Partial<React.ComponentProps<typeof MemoryOverviewPanel>> = {},
) {
  const onOpenMemory = jest.fn();
  const onRefresh = jest.fn();
  const onRetry = jest.fn();
  const onOrganize = jest.fn();
  await render(
    <SafeAreaProvider initialMetrics={SAFE_AREA_METRICS}>
      <MemoryOverviewPanel
        enabled
        error={null}
        loading={false}
        onOpenMemory={onOpenMemory}
        onOrganize={onOrganize}
        onRefresh={onRefresh}
        onRetry={onRetry}
        organizeNote={null}
        organizing={false}
        overview={overview()}
        refreshing={false}
        {...props}
      />
    </SafeAreaProvider>,
  );
  return { onOpenMemory, onRefresh, onRetry, onOrganize };
}

afterEach(() => {
  cleanup();
});

describe('memory overview panel', () => {
  it('shows the title, update time and category summaries', async () => {
    await renderPanel();
    expect(screen.getByText('记忆汇总')).toBeTruthy();
    expect(screen.getByTestId('memory-overview-updated')).toBeTruthy();
    expect(screen.getByTestId('memory-overview-summary-profile')).toBeTruthy();
    expect(screen.getByText('个人画像摘要')).toBeTruthy();
  });

  it('collapses to three categories and expands on demand', async () => {
    await renderPanel();
    expect(screen.queryByText('长期项目摘要')).toBeNull();

    fireEvent.press(screen.getByLabelText('展开全部记忆汇总'));

    await waitFor(() => {
      expect(screen.getByText('长期项目摘要')).toBeTruthy();
    });
    fireEvent.press(screen.getByLabelText('收起记忆汇总'));
    await waitFor(() => {
      expect(screen.queryByText('长期项目摘要')).toBeNull();
    });
  });

  it('opens the original memory when a summary is pressed', async () => {
    const { onOpenMemory } = await renderPanel();
    fireEvent.press(screen.getByLabelText('查看原始记忆：个人画像原始记忆'));
    expect(onOpenMemory).toHaveBeenCalledWith('profile-mem-1');
  });

  it('shows an empty state without inventing content', async () => {
    await renderPanel({
      overview: overview({
        eligible_count: 0,
        categories: [
          category('profile', '个人画像', {
            available: false,
            items: [],
            summary: '',
            item_count: 0,
          }),
        ],
      }),
    });
    expect(screen.getByText(/暂无可用于汇总的记忆/)).toBeTruthy();
    expect(screen.queryByText('个人画像摘要')).toBeNull();
  });

  it('shows a loading hint while the first load runs', async () => {
    await renderPanel({ overview: null, loading: true });
    expect(screen.getByText('正在汇总真实记忆…')).toBeTruthy();
  });

  it('surfaces a network error and offers retry', async () => {
    const { onRetry } = await renderPanel({
      overview: null,
      error: '网络请求超时。',
    });
    expect(screen.getByText('网络请求超时。')).toBeTruthy();
    fireEvent.press(screen.getByLabelText('重试加载记忆汇总'));
    expect(onRetry).toHaveBeenCalled();
  });

  it('keeps the last good result visible when a refresh fails', async () => {
    await renderPanel({ error: '网络请求超时。' });
    expect(screen.getByText(/当前显示的是上次成功结果/)).toBeTruthy();
    expect(screen.getByText('个人画像摘要')).toBeTruthy();
  });

  it('triggers a refresh from the header button', async () => {
    const { onRefresh } = await renderPanel();
    fireEvent.press(screen.getByLabelText('刷新记忆汇总'));
    expect(onRefresh).toHaveBeenCalled();
  });

  it('marks a category as uncertain without picking a value', async () => {
    await renderPanel({
      overview: overview({
        categories: [
          category('profile', '个人画像', {
            uncertain: true,
            conflicts: [
              {
                attribute: ['name'],
                memory_ids: ['a', 'b'],
                note: '多条记忆给出了不同的姓名；汇总保留全部原文，不判定哪一条正确。',
              },
            ],
          }),
        ],
      }),
    });
    expect(screen.getByTestId('memory-overview-uncertain-profile')).toBeTruthy();
    expect(screen.getByText(/不判定哪一条正确/)).toBeTruthy();
  });

  it('explains what was excluded without echoing the content', async () => {
    await renderPanel();
    expect(screen.getByText(/已排除 1 条受保护或失效记忆/)).toBeTruthy();
  });

  it('does not render summaries when JME is disabled', async () => {
    await renderPanel({ enabled: false, overview: null });
    expect(screen.getByText(/启用 JME 后/)).toBeTruthy();
  });

  it('offers server-side reorganization', async () => {
    const { onOrganize } = await renderPanel();
    fireEvent.press(screen.getByLabelText('重新整理记忆汇总'));
    expect(onOrganize).toHaveBeenCalled();
  });

  it('shows the organize note and the server marker', async () => {
    await renderPanel({
      organizeNote: '已用默认模型整理 2 个分类。',
      overview: overview({ ai_enhanced: true }),
    });
    expect(screen.getByTestId('memory-overview-organize-note')).toBeTruthy();
    expect(screen.getByText('由本地模型整理')).toBeTruthy();
  });

  it('prefers the AI summary over the raw excerpt when present', async () => {
    await renderPanel({
      overview: overview({
        categories: [
          category('profile', '个人画像', { ai_summary: '模型写出的说明' }),
        ],
      }),
    });
    expect(screen.getByText('模型写出的说明')).toBeTruthy();
    expect(screen.queryByText('个人画像摘要')).toBeNull();
  });

  it('disables the organize button while organizing', async () => {
    await renderPanel({ organizing: true });
    expect(screen.getByText('重新整理中…')).toBeTruthy();
  });

  it('hides the organize button when nothing is eligible', async () => {
    await renderPanel({
      overview: overview({ eligible_count: 0, categories: [] }),
    });
    expect(screen.queryByLabelText('重新整理记忆汇总')).toBeNull();
  });

  it('marks a stale overview so the user knows it needs regenerating', async () => {
    await renderPanel({
      overview: overview({ ai_state: 'stale', ai_enhanced: false }),
    });
    expect(screen.getByTestId('memory-overview-stale')).toBeTruthy();
  });

  it('labels a summary as locally organized', async () => {
    await renderPanel({
      overview: overview({
        ai_state: 'current',
        ai_enhanced: true,
      }),
    });
    expect(screen.getByTestId('memory-overview-ai-model')).toBeTruthy();
    expect(screen.getByText('由本地模型整理')).toBeTruthy();
  });

  it('shows the AI accuracy disclaimer whenever a summary is model-written', async () => {
    await renderPanel({
      overview: overview({ ai_state: 'current', ai_enhanced: true }),
    });
    const disclaimer = screen.getByTestId('memory-overview-ai-disclaimer');
    expect(disclaimer).toBeTruthy();
    expect(screen.getByText(/可能存在误差/)).toBeTruthy();
  });

  it('does not claim a source when only the deterministic excerpt is shown', async () => {
    await renderPanel({ overview: overview({ ai_enhanced: false }) });
    expect(screen.queryByTestId('memory-overview-ai-model')).toBeNull();
    expect(screen.queryByTestId('memory-overview-ai-disclaimer')).toBeNull();
  });
});

describe('formatUpdatedAt', () => {
  it('formats a valid ISO timestamp', () => {
    expect(formatUpdatedAt('2026-11-18T08:05:00Z')).toMatch(
      /^2026-11-18 \d{2}:\d{2}$/,
    );
  });

  it('returns the placeholder for an empty value', () => {
    expect(formatUpdatedAt('')).toBe('尚未加载');
  });

  it('returns the raw text when it cannot be parsed', () => {
    expect(formatUpdatedAt('not-a-date')).toBe('not-a-date');
  });
});
