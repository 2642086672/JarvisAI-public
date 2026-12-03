import { afterEach, describe, expect, it, jest } from '@jest/globals';
import { cleanup, fireEvent, render } from '@testing-library/react-native';
import { waitFor } from '@testing-library/react-native';
import { ModelReasoningBar } from '@/components/chat/ModelReasoningBar';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { useChatStore } from '@/stores/chatStore';
import type { ToolCallTrace } from '@/types/tools';
import { createFakeChatEngine } from './helpers/fakeChatEngine';

/**
 * AGENT-TOOLS-01：联网开关 UI 与 store 状态。
 */

afterEach(async () => {
  await cleanup();
  setChatEngine(null);
  useChatStore.getState().reset();
});

describe('ModelReasoningBar 联网开关', () => {
  it('默认关闭，点击回调切换', async () => {
    const onToggleWebSearch = jest.fn();
    const view = await render(
      <ModelReasoningBar
        modelName="DeepSeek-V3"
        onChangeReasoningEffort={() => undefined}
        onOpenModelPicker={() => undefined}
        onToggleWebSearch={onToggleWebSearch}
        reasoningEffort="default"
        webSearchEnabled={false}
      />,
    );

    const toggle = view.getByTestId('web-search-toggle');
    expect(toggle.props.accessibilityState).toEqual({ checked: false });
    expect(toggle.props.accessibilityLabel).toBe('联网已关闭，点击开启');

    await fireEvent.press(toggle);
    expect(onToggleWebSearch).toHaveBeenCalledTimes(1);
  });

  it('开启态无障碍状态与高亮语义正确', async () => {
    const view = await render(
      <ModelReasoningBar
        modelName="DeepSeek-V3"
        onChangeReasoningEffort={() => undefined}
        onOpenModelPicker={() => undefined}
        onToggleWebSearch={() => undefined}
        reasoningEffort="default"
        webSearchEnabled
      />,
    );
    const toggle = view.getByTestId('web-search-toggle');
    expect(toggle.props.accessibilityState).toEqual({ checked: true });
    expect(toggle.props.accessibilityLabel).toBe('联网已开启，点击关闭');
  });

  it('未传回调时保持旧布局（不渲染联网胶囊）', async () => {
    const view = await render(
      <ModelReasoningBar
        modelName="DeepSeek-V3"
        onChangeReasoningEffort={() => undefined}
        onOpenModelPicker={() => undefined}
        reasoningEffort="default"
      />,
    );
    expect(view.queryByTestId('web-search-toggle')).toBeNull();
  });
});

describe('chatStore 联网开关', () => {
  it('默认关闭，可切换且 reset 后回到关闭', () => {
    expect(useChatStore.getState().webSearchEnabled).toBe(false);
    useChatStore.getState().setWebSearchEnabled(true);
    expect(useChatStore.getState().webSearchEnabled).toBe(true);
    useChatStore.getState().reset();
    expect(useChatStore.getState().webSearchEnabled).toBe(false);
  });

  it('sendMessage 把联网开关与工具轨迹接入 store', async () => {
    const base: ToolCallTrace = {
      id: 'call_store_1',
      name: 'web_search',
      label: '联网搜索',
      argsSummary: '天气',
      status: 'running',
      startedAt: 1,
      durationMs: null,
      sources: [],
      errorMessage: null,
    };
    const done: ToolCallTrace = {
      ...base,
      status: 'success',
      durationMs: 30,
      sources: [{ title: '来源', url: 'https://example.com' }],
      summary: '1 条来源',
    };
    const engine = createFakeChatEngine({ toolEvents: [base, done] });
    setChatEngine(engine);
    useChatStore.getState().setWebSearchEnabled(true);

    const result = await useChatStore.getState().sendMessage('查天气');
    expect(result.ok).toBe(true);
    await waitFor(() => {
      expect(useChatStore.getState().isGenerating).toBe(false);
    });
    expect(engine.lastWebSearchEnabled).toBe(true);

    if (!result.ok) {
      return;
    }
    const assistant = useChatStore.getState().messagesByConversation[
      result.conversationId
    ]?.[1];
    expect(assistant).toBeDefined();
    if (assistant === undefined) {
      return;
    }
    const traces = useChatStore.getState().toolTraces[assistant.id];
    expect(traces).toHaveLength(1);
    expect(traces?.[0]).toMatchObject({
      id: 'call_store_1',
      status: 'success',
      summary: '1 条来源',
    });
  });
});