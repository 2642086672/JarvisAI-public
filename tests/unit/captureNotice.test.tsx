import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { router } from 'expo-router';
import { CaptureNoticeBar } from '@/components/chat/CaptureNoticeBar';
import type { ChatCaptureNotice } from '@/stores/chatStore';

/**
 * MCE-01B：捕获到待审候选后的非打断提示条。
 *
 * - 措辞必须是「候选记忆」，绝不显示成已保存；
 * - 点击直达 /jme 候选审批区；
 * - 前端不触发任何批准或直写。
 */

jest.mock('expo-router', () => ({ router: { push: jest.fn() } }));

function notice(
  overrides: Partial<ChatCaptureNotice> = {},
): ChatCaptureNotice {
  return {
    conversationId: 'conv_1',
    count: 1,
    projectId: null,
    projectName: null,
    ...overrides,
  };
}

afterEach(() => {
  cleanup();
  jest.clearAllMocks();
});

describe('CaptureNoticeBar', () => {
  it('绑定项目时提示项目候选记忆，点击跳转 /jme', async () => {
    const onPress = jest.fn();
    await render(
      <CaptureNoticeBar
        notice={notice({
          projectId: 'proj-1',
          projectName: 'Jarvis AI',
        })}
        onPress={onPress}
        onDismiss={() => undefined}
      />,
    );

    expect(screen.getByText('捕获到 1 条项目候选记忆 · 去审核')).toBeTruthy();
    fireEvent.press(screen.getByTestId('capture-notice'));
    expect(onPress).toHaveBeenCalledTimes(1);
  });

  it('通用模式提示候选记忆，并明确不是已保存', async () => {
    await render(
      <CaptureNoticeBar
        notice={notice({ count: 3 })}
        onPress={() => undefined}
        onDismiss={() => undefined}
      />,
    );

    expect(screen.getByText('捕获到 3 条候选记忆 · 去审核')).toBeTruthy();
    expect(screen.queryByText(/已保存/)).toBeNull();
    expect(screen.queryByText(/已写入/)).toBeNull();
  });

  it('没有候选时不渲染提示条', async () => {
    await render(
      <CaptureNoticeBar
        notice={null}
        onPress={() => undefined}
        onDismiss={() => undefined}
      />,
    );
    expect(screen.queryByTestId('capture-notice-bar')).toBeNull();
  });

  it('可关闭提示条', async () => {
    const onDismiss = jest.fn();
    await render(
      <CaptureNoticeBar
        notice={notice()}
        onPress={() => undefined}
        onDismiss={onDismiss}
      />,
    );
    fireEvent.press(screen.getByTestId('capture-notice-dismiss'));
    expect(onDismiss).toHaveBeenCalledTimes(1);
  });

  it('聊天页跳转候选审批区使用 /jme 路由', async () => {
    await render(
      <CaptureNoticeBar
        notice={notice({ projectId: 'proj-1', projectName: 'Jarvis AI' })}
        onPress={() => router.push('/jme')}
        onDismiss={() => undefined}
      />,
    );
    fireEvent.press(screen.getByTestId('capture-notice'));
    expect(router.push).toHaveBeenCalledWith('/jme');
  });
});
