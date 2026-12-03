import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { act, renderHook, waitFor } from '@testing-library/react-native';
import { setJmeRuntime, type JmeRuntime } from '@/services/jme/jmeProvider';
import type { JmeProjectsResult } from '@/services/jme/jmeClient';
import type { JmeProjectSummary } from '@/types/jme';
import { useProjectDirectory } from '@/hooks/useProjectDirectory';

/**
 * MCE-01B：项目目录拉取的降级与防串味。
 *
 * P2-10：挂载时不再自动请求 `/mce/projects`，只有显式调用 `reload()` 才发请求。
 *
 * - 后端可用 → ready（直接展示服务端回退后的 display_name / memory_count）；
 * - 后端不可达 / 503 mce_disabled / 未配置 → offline，只允许手动输入或解绑；
 * - 连续 reload 时，旧响应不得覆盖新响应。
 */

const projects: readonly JmeProjectSummary[] = [
  {
    project_id: 'proj-1',
    display_name: 'Jarvis AI',
    memory_count: 12,
    last_active_at: '2026-11-20T00:00:00Z',
  },
];

const staleProjects: readonly JmeProjectSummary[] = [
  {
    project_id: 'stale',
    display_name: '过期项目',
    memory_count: 0,
    last_active_at: null,
  },
];

function okResult(
  data: readonly JmeProjectSummary[],
): JmeProjectsResult {
  return { data, total: data.length };
}

function runtimeWith(
  listProjects: JmeRuntime['client']['listProjects'],
): JmeRuntime {
  return {
    client: { listProjects } as unknown as JmeRuntime['client'],
    tokenStore: {
      readJmeToken: async () => 'test-token',
    } as JmeRuntime['tokenStore'],
    retrieval: {} as JmeRuntime['retrieval'],
    extraction: {} as JmeRuntime['extraction'],
    getSettings: (async () => ({ enabled: true })) as JmeRuntime['getSettings'],
  };
}

afterEach(() => {
  setJmeRuntime(null);
});

describe('useProjectDirectory', () => {
  it('挂载时不发起项目目录请求（P2-10）', async () => {
    const listProjects = jest.fn(async () => okResult(projects));
    setJmeRuntime(runtimeWith(listProjects as JmeRuntime['client']['listProjects']));

    const { result: hook } = await renderHook(() => useProjectDirectory());

    expect(listProjects).not.toHaveBeenCalled();
    expect(hook.current.state.status).toBe('idle');
    expect(hook.current.loading).toBe(false);
  });

  it('按需 reload 成功时进入 ready，并保留后端返回的展示字段', async () => {
    const listProjects = jest.fn(async () => okResult(projects));
    setJmeRuntime(runtimeWith(listProjects as JmeRuntime['client']['listProjects']));

    const { result: hook } = await renderHook(() => useProjectDirectory());

    await act(async () => {
      await hook.current.reload();
    });

    expect(listProjects).toHaveBeenCalledTimes(1);
    expect(hook.current.state.status).toBe('ready');
    expect(hook.current.offline).toBe(false);
    expect(hook.current.error).toBeNull();
    const state = hook.current.state;
    expect(state.status === 'ready' && state.projects[0]?.display_name).toBe(
      'Jarvis AI',
    );
    expect(state.status === 'ready' && state.projects[0]?.memory_count).toBe(12);
  });

  it('后端抛错（超时 / 503 mce_disabled）时降级为 offline，不抛异常', async () => {
    const listProjects = jest.fn(async () => {
      throw Object.assign(new Error('mce_disabled'), { code: 'mce_disabled' });
    });
    setJmeRuntime(runtimeWith(listProjects as JmeRuntime['client']['listProjects']));

    const { result: hook } = await renderHook(() => useProjectDirectory());

    await act(async () => {
      await hook.current.reload();
    });

    expect(hook.current.state.status).toBe('offline');
    expect(hook.current.offline).toBe(true);
    expect(hook.current.error).not.toBeNull();
  });

  it('JME 未配置时直接 offline', async () => {
    setJmeRuntime(null);
    const { result: hook } = await renderHook(() => useProjectDirectory());

    await act(async () => {
      await hook.current.reload();
    });

    expect(hook.current.state.status).toBe('offline');
  });

  it('连续 reload 时旧响应被丢弃，只有最后一次生效', async () => {
    const resolvers: Array<(value: JmeProjectsResult) => void> = [];
    const listProjects = jest.fn(
      () =>
        new Promise<JmeProjectsResult>((resolve) => {
          resolvers.push(resolve);
        }),
    );
    setJmeRuntime(runtimeWith(listProjects as JmeRuntime['client']['listProjects']));
    const { result: hook } = await renderHook(() => useProjectDirectory());

    // P2-10：挂载不发请求，第一次请求来自显式 reload。
    await act(async () => {
      void hook.current.reload();
    });
    expect(listProjects).toHaveBeenCalledTimes(1);
    expect(hook.current.state.status).toBe('loading');

    await act(async () => {
      void hook.current.reload();
    });
    expect(listProjects).toHaveBeenCalledTimes(2);

    // 只放行最后一次（第 2 次）响应，再补放已过期的一次。
    await act(async () => {
      resolvers[1]?.(okResult(projects));
    });
    await act(async () => {
      resolvers[0]?.(okResult(staleProjects));
    });

    await waitFor(() => {
      expect(hook.current.state.status).toBe('ready');
    });
    const state = hook.current.state;
    expect(state.status === 'ready' && state.projects[0]?.project_id).toBe(
      'proj-1',
    );
    expect(state.status === 'ready' && state.total).toBe(1);
  });
});
