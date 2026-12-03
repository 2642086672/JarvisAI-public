import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render } from '@testing-library/react-native';
import { MessageBubble } from '@/components/chat/MessageBubble';
import { ToolCallTraceBar } from '@/components/chat/ToolCallTraceBar';
import type { ChatMessage } from '@/types/chat';
import type { ToolCallTrace } from '@/types/tools';

/**
 * AGENT-TOOLS-01：工具调用状态胶囊。
 * 运行态加载文案、完成态折叠/展开、来源跳转与气泡集成。
 */

afterEach(async () => {
  await cleanup();
});

function trace(overrides: Partial<ToolCallTrace> = {}): ToolCallTrace {
  return {
    id: 'call_1',
    name: 'web_search',
    label: '联网搜索',
    argsSummary: '北京天气',
    status: 'success',
    startedAt: 1,
    durationMs: 1200,
    sources: [
      { title: '来源一', url: 'https://source.example/1' },
      { title: '来源二', url: 'https://source.example/2' },
    ],
    errorMessage: null,
    summary: '2 条来源',
    ...overrides,
  };
}

describe('ToolCallTraceBar', () => {
  it('运行中展示柔和加载文案，不展示折叠箭头', async () => {
    const view = await render(
      <ToolCallTraceBar
        traces={[
          trace({
            status: 'running',
            durationMs: null,
            sources: [],
            summary: undefined,
          }),
        ]}
      />,
    );
    expect(view.getByText('正在联网搜索「北京天气」')).toBeTruthy();
    expect(view.getByTestId('tool-trace-call_1').props.accessibilityRole).toBe('text');
  });

  it('读取网页运行态文案', async () => {
    const view = await render(
      <ToolCallTraceBar
        traces={[
          trace({
            name: 'web_fetch',
            label: '读取网页',
            argsSummary: 'https://example.com',
            status: 'running',
            durationMs: null,
            sources: [],
          }),
        ]}
      />,
    );
    expect(view.getByText('正在读取网页…')).toBeTruthy();
  });

  it('完成态折叠为一行，点击展开来源并跳转', async () => {
    const onOpenSource = jest.fn();
    const view = await render(
      <ToolCallTraceBar onOpenSource={onOpenSource} traces={[trace()]} />,
    );

    expect(view.getByText('已联网搜索 · 2 条来源')).toBeTruthy();
    expect(view.queryByText('来源一')).toBeNull();

    await fireEvent.press(view.getByTestId('tool-trace-call_1'));
    expect(view.getByText('来源一')).toBeTruthy();
    expect(view.getByText('来源二')).toBeTruthy();
    expect(view.getByText(/耗时：1\.2s/)).toBeTruthy();

    await fireEvent.press(view.getByTestId('tool-trace-source-call_1-1'));
    expect(onOpenSource).toHaveBeenCalledWith('https://source.example/2');

    await fireEvent.press(view.getByTestId('tool-trace-call_1'));
    expect(view.queryByText('来源一')).toBeNull();
  });

  it('错误态展示失败文案与错误原因', async () => {
    const view = await render(
      <ToolCallTraceBar
        traces={[
          trace({
            status: 'error',
            durationMs: 50,
            sources: [],
            summary: undefined,
            errorMessage: '上游 500',
          }),
        ]}
      />,
    );
    expect(view.getByText('联网搜索失败')).toBeTruthy();
    await fireEvent.press(view.getByTestId('tool-trace-call_1'));
    expect(view.getByText('上游 500')).toBeTruthy();
  });

  it('空轨迹不渲染容器', async () => {
    const view = await render(<ToolCallTraceBar traces={[]} />);
    expect(view.queryByTestId('tool-trace-bar')).toBeNull();
  });
});

describe('MessageBubble 集成', () => {
  const message: ChatMessage = {
    id: 'msg_a1',
    conversationId: 'conv_1',
    role: 'assistant',
    content: '答案正文',
    status: 'done',
    isMock: false,
    createdAt: 1,
    updatedAt: 1,
  };

  it('助手消息显示工具轨迹，且正文仍然可见', async () => {
    const view = await render(
      <MessageBubble
        message={message}
        onLongPress={() => undefined}
        toolTraces={[trace()]}
      />,
    );
    expect(view.getByTestId('tool-trace-bar')).toBeTruthy();
    expect(view.getByText('已联网搜索 · 2 条来源')).toBeTruthy();
    expect(view.getByText('答案正文')).toBeTruthy();
  });

  it('无工具轨迹时不渲染状态条', async () => {
    const view = await render(
      <MessageBubble message={message} onLongPress={() => undefined} />,
    );
    expect(view.queryByTestId('tool-trace-bar')).toBeNull();
  });
});