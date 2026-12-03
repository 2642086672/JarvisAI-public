import { useCallback, useRef, useState } from 'react';
import { getJmeRuntime, initializeJmeRuntime } from '@/services/jme/jmeProvider';
import type { JmeProjectSummary } from '@/types/jme';
import { logger } from '@/utils/logger';

/**
 * MCE-01B：项目目录拉取状态。
 *
 * - `idle`    尚未开始（首帧）；
 * - `loading` 正在拉取；
 * - `ready`   后端返回了项目列表（可能为空集）；
 * - `offline` 后端不可达/未配置/已关闭：调用方必须降级为
 *             「仅允许手动输入或解绑」，不得崩溃或卡死。
 */
export type ProjectDirectoryState =
  | { status: 'idle' }
  | { status: 'loading' }
  | { status: 'ready'; projects: readonly JmeProjectSummary[]; total: number }
  | { status: 'offline' };

export type ProjectDirectory = {
  state: ProjectDirectoryState;
  /** true = 后端不可用；此时只允许手动输入或解绑。 */
  offline: boolean;
  loading: boolean;
  error: string | null;
  reload: () => Promise<void>;
};

const PAGE_SIZE = 50;

/**
 * 拉取项目目录。
 *
 * P2-10：不再在挂载时自动请求 `/mce/projects`。调用方（ChatScreen）在
 * 打开 `ProjectPickerSheet` 时才调用 `reload()`，避免无谓的后端请求。
 *
 * 防串味：每次 reload 分配递增序列号，只有最后一次请求的响应可以写入
 * state。快速打开/关闭或连续切换会话时，旧响应会被直接丢弃。
 */
export function useProjectDirectory(): ProjectDirectory {
  const [state, setState] = useState<ProjectDirectoryState>({ status: 'idle' });
  const [error, setError] = useState<string | null>(null);
  const sequenceRef = useRef(0);

  const reload = useCallback(async () => {
    const sequence = sequenceRef.current + 1;
    sequenceRef.current = sequence;
    setState({ status: 'loading' });

    try {
      const runtime = getJmeRuntime() ?? (await initializeJmeRuntime());
      if (runtime === null) {
        if (sequenceRef.current !== sequence) {
          return;
        }
        setState({ status: 'offline' });
        setError('JME 未配置，无法拉取项目列表。');
        return;
      }
      const token = await runtime.tokenStore.readJmeToken();
      if (token === null) {
        if (sequenceRef.current !== sequence) {
          return;
        }
        setState({ status: 'offline' });
        setError('未配置 JME API Token，无法拉取项目列表。');
        return;
      }
      const result = await runtime.client.listProjects(token, {
        page: 1,
        pageSize: PAGE_SIZE,
      });
      if (sequenceRef.current !== sequence) {
        return;
      }
      setState({
        status: 'ready',
        projects: result.data,
        total: result.total,
      });
      setError(null);
    } catch (caught) {
      // 503 mce_disabled / 超时 / 网络异常 / 4xx：统一降级，不向上抛。
      if (sequenceRef.current !== sequence) {
        return;
      }
      logger.warn('项目目录拉取失败，降级为手动输入', {
        message: caught instanceof Error ? caught.message : String(caught),
      });
      setState({ status: 'offline' });
      setError('无法拉取项目列表，已切换为手动输入。');
    }
  }, []);

  return {
    state,
    offline: state.status === 'offline',
    loading: state.status === 'loading',
    error,
    reload,
  };
}
