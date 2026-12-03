import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render, screen } from '@testing-library/react-native';
import { ProjectPickerSheet } from '@/components/chat/ProjectPickerSheet';
import type { JmeProjectSummary } from '@/types/jme';

/**
 * MCE-01B：项目选择面板。
 *
 * 后端可达时展示项目目录（含记忆数）；不可达时降级为「手动输入 / 取消关联」，
 * 不崩溃、不卡死。组件本身不写存储，选择结果通过回调回传。
 */

const projects: readonly JmeProjectSummary[] = [
  {
    project_id: 'proj-1',
    display_name: 'Jarvis AI',
    memory_count: 12,
    last_active_at: '2026-11-20T00:00:00Z',
  },
  {
    project_id: 'proj-2',
    display_name: 'MCE',
    memory_count: 0,
    last_active_at: null,
  },
];

function setup(overrides: Partial<React.ComponentProps<typeof ProjectPickerSheet>> = {}) {
  const onSelect = jest.fn();
  const onClear = jest.fn();
  const onCancel = jest.fn();
  const onReload = jest.fn();
  const props = {
    visible: true,
    currentProjectId: null,
    currentProjectName: null,
    loading: false,
    offline: false,
    projects,
    error: null,
    onSelect,
    onClear,
    onCancel,
    onReload,
    ...overrides,
  };
  return {
    onSelect,
    onClear,
    onCancel,
    onReload,
    render: async () => {
      await render(<ProjectPickerSheet {...props} />);
    },
  };
}

afterEach(() => {
  cleanup();
});

describe('ProjectPickerSheet', () => {
  it('展示后端返回的项目名与记忆数，点击后回传项目', async () => {
    const harness = setup();
    await harness.render();

    expect(screen.getByText('Jarvis AI')).toBeTruthy();
    expect(screen.getByText('12 条记忆')).toBeTruthy();
    expect(screen.getByText('MCE')).toBeTruthy();
    expect(screen.getByText('0 条记忆')).toBeTruthy();

    fireEvent.press(screen.getByTestId('project-option-proj-1'));
    expect(harness.onSelect).toHaveBeenCalledWith({
      projectId: 'proj-1',
      projectName: 'Jarvis AI',
    });
  });

  it('已绑定会话展示当前项目，并可取消关联', async () => {
    const harness = setup({
      currentProjectId: 'proj-1',
      currentProjectName: 'Jarvis AI',
    });
    await harness.render();

    expect(screen.getByText(/当前项目：Jarvis AI/)).toBeTruthy();
    fireEvent.press(screen.getByTestId('project-picker-clear'));
    expect(harness.onClear).toHaveBeenCalledTimes(1);
  });

  it('后端不可达时降级为手动输入与取消关联，不崩溃', async () => {
    const harness = setup({
      offline: true,
      projects: [],
      currentProjectId: 'proj-1',
      currentProjectName: 'Jarvis AI',
    });
    await harness.render();

    expect(screen.getByTestId('project-picker-offline-hint')).toBeTruthy();
    expect(
      screen.getByText('后端不可用，仅支持手动输入或取消关联。'),
    ).toBeTruthy();
    expect(screen.getByTestId('project-picker-clear')).toBeTruthy();
    expect(screen.getByTestId('project-manual-input')).toBeTruthy();
  });

  it('手动输入项目标识后绑定，项目名留空由 UI 回退', async () => {
    const harness = setup();
    await harness.render();

    await fireEvent.changeText(
      screen.getByTestId('project-manual-input'),
      'proj-manual',
    );
    await fireEvent.press(screen.getByTestId('project-manual-submit'));

    expect(harness.onSelect).toHaveBeenCalledWith({
      projectId: 'proj-manual',
      projectName: null,
    });
  });

  it('手动输入为空时给出中文提示且不提交', async () => {
    const harness = setup();
    await harness.render();

    await fireEvent.changeText(screen.getByTestId('project-manual-input'), '   ');
    await fireEvent.press(screen.getByTestId('project-manual-submit'));

    expect(screen.getByTestId('project-manual-error')).toBeTruthy();
    expect(screen.getByText('项目标识不能为空。')).toBeTruthy();
    expect(harness.onSelect).not.toHaveBeenCalled();
  });

  it('手动输入超过后端长度上限时给出提示且不提交', async () => {
    const harness = setup();
    await harness.render();

    await fireEvent.changeText(
      screen.getByTestId('project-manual-input'),
      'a'.repeat(65),
    );
    await fireEvent.press(screen.getByTestId('project-manual-submit'));

    expect(screen.getByText('项目标识不能超过 64 个字符。')).toBeTruthy();
    expect(harness.onSelect).not.toHaveBeenCalled();
  });

  it('手动输入包含控制字符时给出提示且不提交', async () => {
    const harness = setup();
    await harness.render();

    await fireEvent.changeText(
      screen.getByTestId('project-manual-input'),
      'proj\u0007bad',
    );
    await fireEvent.press(screen.getByTestId('project-manual-submit'));

    expect(screen.getByText('项目标识不能包含控制字符。')).toBeTruthy();
    expect(harness.onSelect).not.toHaveBeenCalled();
  });

  it('手动输入区域包在 KeyboardAvoidingView 中，避免键盘遮挡（P2-6）', async () => {
    const harness = setup();
    await harness.render();

    expect(screen.getByTestId('project-picker-keyboard-avoid')).toBeTruthy();
    expect(screen.getByTestId('project-manual-input')).toBeTruthy();
  });

  it('提供重新拉取与关闭入口', async () => {
    const harness = setup();
    await harness.render();

    fireEvent.press(screen.getByTestId('project-picker-reload'));
    expect(harness.onReload).toHaveBeenCalledTimes(1);
    fireEvent.press(screen.getByTestId('project-picker-close'));
    expect(harness.onCancel).toHaveBeenCalledTimes(1);
  });
});
