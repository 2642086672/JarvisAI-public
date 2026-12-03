import { describe, expect, it, jest } from '@jest/globals';
import {
  LocalOverviewStore,
  applyLocalSummary,
  isDueForAutoOrganize,
  isSummaryCurrent,
  parseLocalOverviewState,
  serializeLocalOverviewState,
  type LocalOverviewState,
  type OverviewStorage,
} from '@/services/ai/localOverviewCache';
import type { JmeOverview, JmeOverviewCategory } from '@/types/jmeOverview';

function category(
  key: string,
  overrides: Partial<JmeOverviewCategory> = {},
): JmeOverviewCategory {
  return {
    key,
    title: key,
    summary: '原文摘录',
    item_count: 1,
    items: [
      {
        memory_id: `${key}-1`,
        memory_type: 'SEMANTIC',
        excerpt: '用户喜欢跑步',
        created_at: '2026-11-18T00:00:00Z',
        updated_at: '2026-11-18T00:00:00Z',
      },
    ],
    truncated: false,
    uncertain: false,
    conflicts: [],
    available: true,
    ...overrides,
  };
}

function overview(sourceVersion = 'v1'): JmeOverview {
  return {
    generated_at: '2026-11-19T00:00:00Z',
    source_version: sourceVersion,
    eligible_count: 1,
    excluded_count: 0,
    excluded_reasons: {},
    recent_days: 30,
    recent_min_importance: 6.5,
    categories: [category('profile'), category('work')],
    ai_enhanced: false,
    ai_state: 'none',
  };
}

function memoryStorage(initial: string | null = null): OverviewStorage & {
  value: string | null;
} {
  const box = {
    value: initial,
    read: jest.fn(async () => box.value),
    write: jest.fn(async (next: string) => {
      box.value = next;
    }),
  };
  return box as unknown as OverviewStorage & { value: string | null };
}

describe('local overview cache · parsing', () => {
  it('returns empty state for absent or corrupt values', () => {
    expect(parseLocalOverviewState(null).summary).toBeNull();
    expect(parseLocalOverviewState('not json').summary).toBeNull();
    expect(parseLocalOverviewState('[]').summary).toBeNull();
  });

  it('drops a summary with no usable text', () => {
    const state = parseLocalOverviewState(
      JSON.stringify({
        summary: {
          sourceVersion: 'v1',
          generatedAt: 'now',
          model: 'm',
          summaries: {},
        },
      }),
    );
    expect(state.summary).toBeNull();
  });

  it('drops non-string summary entries', () => {
    const state = parseLocalOverviewState(
      JSON.stringify({
        summary: {
          sourceVersion: 'v1',
          generatedAt: 'now',
          model: 'm',
          summaries: { profile: 'ok', work: 42 },
        },
      }),
    );
    expect(state.summary?.summaries).toEqual({ profile: 'ok' });
  });

  it('round-trips a valid state', () => {
    const state: LocalOverviewState = {
      summary: {
        sourceVersion: 'v1',
        generatedAt: '2026-11-19T00:00:00Z',
        model: 'deepseek-chat',
        summaries: { profile: '说明' },
      },
      lastAttemptAt: '2026-11-19T00:00:00Z',
    };
    const parsed = parseLocalOverviewState(serializeLocalOverviewState(state));
    expect(parsed.lastAttemptAt).toBe(state.lastAttemptAt);
    expect(parsed.summary?.sourceVersion).toBe('v1');
    expect(parsed.summary?.summaries).toEqual({ profile: '说明' });
    // R2/B-3：来源默认补为 local，用于界面如实显示整理来源。
    expect(parsed.summary?.source).toBe('local');
  });
});

describe('local overview cache · applying', () => {
  it('attaches cached summaries and marks the overview enhanced', () => {
    const merged = applyLocalSummary(overview(), {
      sourceVersion: 'v1',
      generatedAt: 'now',
      model: 'm',
      summaries: { profile: '模型说明' },
    });
    expect(merged.categories[0]?.ai_summary).toBe('模型说明');
    expect(merged.categories[1]?.ai_summary).toBeUndefined();
    expect(merged.ai_enhanced).toBe(true);
  });

  it('leaves the overview untouched when there is no cache', () => {
    const original = overview();
    expect(applyLocalSummary(original, null)).toBe(original);
  });

  it('refuses to apply a summary from a different memory version', () => {
    // R2/B-2：遗忘或更新记忆后，旧摘要绝不能继续展示。
    const merged = applyLocalSummary(overview('v2'), {
      sourceVersion: 'v1',
      generatedAt: 'now',
      model: 'm',
      summaries: { profile: '旧摘要' },
    });
    expect(merged).toEqual(overview('v2'));
    expect(merged.categories[0]?.ai_summary).toBeUndefined();
    expect(merged.ai_enhanced).toBe(false);
  });

  it('never invents a summary for a category missing from the cache', () => {
    const merged = applyLocalSummary(overview(), {
      sourceVersion: 'v1',
      generatedAt: 'now',
      model: 'm',
      summaries: { work: '工作说明' },
    });
    expect(merged.categories[0]?.ai_summary).toBeUndefined();
    expect(merged.categories[1]?.ai_summary).toBe('工作说明');
  });
});

describe('local overview cache · freshness', () => {
  const summary = {
    sourceVersion: 'v1',
    generatedAt: '2026-11-19T00:00:00Z',
    model: 'm',
    summaries: { profile: '说明' },
  };

  it('matches only the same source version', () => {
    expect(isSummaryCurrent(summary, 'v1')).toBe(true);
    expect(isSummaryCurrent(summary, 'v2')).toBe(false);
    expect(isSummaryCurrent(null, 'v1')).toBe(false);
  });

  it('is due immediately when never attempted', () => {
    expect(isDueForAutoOrganize(null, 24)).toBe(true);
  });

  it('is not due before the interval elapses', () => {
    const now = new Date('2026-11-19T12:00:00Z');
    expect(isDueForAutoOrganize('2026-11-19T00:00:00Z', 24, now)).toBe(false);
  });

  it('is due after the interval elapses', () => {
    const now = new Date('2026-11-20T01:00:00Z');
    expect(isDueForAutoOrganize('2026-11-19T00:00:00Z', 24, now)).toBe(true);
  });

  it('never auto-organizes when the interval is zero', () => {
    expect(isDueForAutoOrganize(null, 0)).toBe(false);
  });

  it('treats an unparsable timestamp as due', () => {
    expect(isDueForAutoOrganize('not-a-date', 24)).toBe(true);
  });
});

describe('local overview cache · store', () => {
  it('persists and reloads state', async () => {
    const storage = memoryStorage();
    const store = new LocalOverviewStore(storage);
    await store.save({
      summary: {
        sourceVersion: 'v1',
        generatedAt: 'now',
        model: 'm',
        summaries: { profile: '说明' },
      },
      lastAttemptAt: 'now',
    });
    const loaded = await store.load();
    expect(loaded.summary?.summaries.profile).toBe('说明');
  });

  it('clears the cache', async () => {
    const storage = memoryStorage(
      JSON.stringify({
        summary: {
          sourceVersion: 'v1',
          generatedAt: 'now',
          model: 'm',
          summaries: { profile: '说明' },
        },
      }),
    );
    const store = new LocalOverviewStore(storage);
    await store.clear();
    expect((await store.load()).summary).toBeNull();
  });

  it('survives a failing storage backend', async () => {
    const store = new LocalOverviewStore({
      read: jest.fn(async () => {
        throw new Error('disk');
      }),
      write: jest.fn(async () => {
        throw new Error('disk');
      }),
    });
    expect((await store.load()).summary).toBeNull();
    await expect(store.save({ summary: null, lastAttemptAt: null })).resolves.toBe(
      undefined,
    );
  });
});
