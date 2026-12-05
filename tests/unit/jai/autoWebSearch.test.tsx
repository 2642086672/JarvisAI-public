import { describe, expect, it, jest } from '@jest/globals';
import { fireEvent, render } from '@testing-library/react-native';
import { ModelReasoningBar } from '@/components/chat/ModelReasoningBar';
import { classifyIntentByRules, needsAutoWebSearch } from '@/services/jai/intentRouter';
import { JaiOrchestrator } from '@/services/jai/jaiOrchestrator';
import { JaiToolRegistry } from '@/services/jai/toolRegistry';
import type { JaiCompletionFn } from '@/services/jai/types';
import type { ChatMessage } from '@/types/chat';

jest.mock('@/hooks/useColorTheme', () => ({
  useColorTheme: () => ({
    colors: {
      controlBg: '#F2F2F7',
      separator: '#E5E5EA',
      text: '#111111',
      textSecondary: '#666666',
      textTertiary: '#999999',
      accent: '#007AFF',
      primaryFill: '#007AFF',
      primaryFillText: '#FFFFFF',
    },
  }),
}));

function makeHistory(text: string): ChatMessage[] {
  return [
    {
      id: 'u1',
      conversationId: 'c1',
      role: 'user',
      content: text,
      status: 'done',
      isMock: false,
      errorCode: null,
      createdAt: 1,
      updatedAt: 1,
    },
  ];
}

describe('JAI 3-state auto web search', () => {
  it('detects time-sensitive queries in auto mode, skips casual chat, and blocks in off mode', () => {
    expect(needsAutoWebSearch('今天苹果股价多少？')).toBe(true);
    expect(needsAutoWebSearch('最新 React Native 发布新闻')).toBe(true);
    expect(needsAutoWebSearch('解释一下 TypeScript 泛型')).toBe(false);
    expect(needsAutoWebSearch('我用了多少 token 今天')).toBe(false);

    expect(classifyIntentByRules('今天北京天气怎么样', { webSearchMode: 'auto' })).toEqual({
      intent: 'plan_and_act',
      confident: true,
      autoWebSearch: true,
    });

    expect(classifyIntentByRules('解释一下 TypeScript 泛型', { webSearchMode: 'auto' })).toEqual({
      intent: 'direct_chat',
      confident: true,
    });

    expect(classifyIntentByRules('今天北京天气怎么样', { webSearchMode: 'off' })).toEqual({
      intent: 'direct_chat',
      confident: true,
    });

    expect(classifyIntentByRules('帮我写一段祝福语', { webSearchMode: 'on' })).toEqual({
      intent: 'plan_and_act',
      confident: true,
      autoWebSearch: true,
    });
  });

  it('executes web_search automatically in auto mode and records autoWebSearch + sources on trace', async () => {
    const webSearchExec = jest.fn(async () => ({
      content: '今天北京晴，最高 8°C。',
      summary: '1 条来源',
      sources: [{ title: '中国天气网', url: 'https://www.weather.com.cn' }],
    }));
    const registry = new JaiToolRegistry().register({
      name: 'web_search',
      label: '联网搜索',
      description: '联网搜索',
      riskLevel: 'L0',
      allowedArgKeys: ['query'],
      requiredArgKeys: ['query'],
      execute: webSearchExec,
    });

    const complete = jest.fn<JaiCompletionFn>(async (req) => {
      if (req.messages[0]?.content.includes('规划器')) {
        return {
          content: '{"steps":[]}',
          usage: null,
          usageSource: 'estimated' as const,
          costMicroCny: 0,
          latencyMs: 5,
          providerRequestId: null,
          finishReason: 'stop',
        };
      }
      return {
        content: '今天北京晴，最高 8°C。',
        usage: null,
        usageSource: 'estimated' as const,
        costMicroCny: 0,
        latencyMs: 5,
        providerRequestId: null,
        finishReason: 'stop',
      };
    });

    const res = await new JaiOrchestrator().run({
      userMessage: '今天北京天气怎么样',
      history: makeHistory('今天北京天气怎么样'),
      baseSystemPrompt: null,
      persona: null,
      memoryContext: null,
      contextWindowTokens: 16000,
      maxOutputTokens: 1024,
      primaryModelLabel: 'deepseek-flash',
      fastModelLabel: null,
      toolRegistry: registry,
      webSearchMode: 'auto',
      complete,
      signal: new AbortController().signal,
    });

    expect(res.handled).toBe(true);
    expect(webSearchExec).toHaveBeenCalledTimes(1);
    expect(res.trace.steps[0]?.autoWebSearch).toBe(true);
    expect(res.trace.steps[0]?.sources).toEqual([
      { title: '中国天气网', url: 'https://www.weather.com.cn' },
    ]);
    expect(res.trace.steps[0]?.summary).toContain('已自主联网检索');

    // When webSearchMode = 'off', time-sensitive query bypasses web_search completely
    const offRes = await new JaiOrchestrator().run({
      userMessage: '今天北京天气怎么样',
      history: makeHistory('今天北京天气怎么样'),
      baseSystemPrompt: null,
      persona: null,
      memoryContext: null,
      contextWindowTokens: 16000,
      maxOutputTokens: 1024,
      primaryModelLabel: 'deepseek-flash',
      fastModelLabel: null,
      toolRegistry: registry,
      webSearchMode: 'off',
      complete,
      signal: new AbortController().signal,
    });
    expect(offRes.handled).toBe(false);
    expect(webSearchExec).toHaveBeenCalledTimes(1);
  });

  it('cycles 3-state web search chip in ModelReasoningBar', async () => {
    const onCycle = jest.fn();
    const { getByTestId, getByText, rerender } = await render(
      <ModelReasoningBar
        modelName="DeepSeek"
        onChangeReasoningEffort={() => undefined}
        onCycleWebSearchMode={onCycle}
        onOpenModelPicker={() => undefined}
        reasoningEffort="default"
        webSearchMode="auto"
      />,
    );

    expect(getByText('自动联网')).toBeTruthy();
    await fireEvent.press(getByTestId('web-search-toggle'));
    expect(onCycle).toHaveBeenCalledTimes(1);

    await rerender(
      <ModelReasoningBar
        modelName="DeepSeek"
        onChangeReasoningEffort={() => undefined}
        onCycleWebSearchMode={onCycle}
        onOpenModelPicker={() => undefined}
        reasoningEffort="default"
        webSearchMode="on"
      />,
    );
    expect(getByText('强制联网')).toBeTruthy();

    await rerender(
      <ModelReasoningBar
        modelName="DeepSeek"
        onChangeReasoningEffort={() => undefined}
        onCycleWebSearchMode={onCycle}
        onOpenModelPicker={() => undefined}
        reasoningEffort="default"
        webSearchMode="off"
      />,
    );
    expect(getByText('关闭联网')).toBeTruthy();
  });
});
