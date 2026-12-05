import { describe, expect, it, jest } from '@jest/globals';
import { JaiOrchestrator } from '@/services/jai/jaiOrchestrator';
import { JaiToolRegistry } from '@/services/jai/toolRegistry';
import type { JaiCompletionFn } from '@/services/jai/types';
import type { ChatMessage } from '@/types/chat';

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

describe('JAI automatic 2-step deep read (web_search -> web_fetch)', () => {
  it('automatically appends and executes web_fetch for Top 2 URLs after web_search', async () => {
    const webSearchExec = jest.fn(async () => ({
      content: '简短搜索摘要：React Native 新版本发布了架构升级。',
      summary: '2 条来源',
      sources: [
        { title: '官方博客', url: 'https://reactnative.dev/blog/1' },
        { title: '更新日志', url: 'https://reactnative.dev/blog/2' },
        { title: '第三条', url: 'https://reactnative.dev/blog/3' },
      ],
    }));
    const webFetchExec = jest.fn(async (args: Record<string, unknown>) => ({
      content: `正文详情来自 ${String(args.url)}：包含完整性能提升 40% 的数据。`,
      summary: '已读取网页',
    }));

    const registry = new JaiToolRegistry()
      .register({
        name: 'web_search',
        label: '联网搜索',
        description: '联网搜索',
        riskLevel: 'L0',
        allowedArgKeys: ['query'],
        requiredArgKeys: ['query'],
        execute: webSearchExec,
      })
      .register({
        name: 'web_fetch',
        label: '读取网页',
        description: '读取网页',
        riskLevel: 'L0',
        allowedArgKeys: ['url'],
        requiredArgKeys: ['url'],
        execute: webFetchExec,
      });

    let finalPrompt = '';
    const complete = jest.fn<JaiCompletionFn>(async (req) => {
      if (req.messages[0]?.content.includes('规划器')) {
        return {
          content: JSON.stringify({
            steps: [
              {
                title: '搜索最新版本详情',
                toolName: 'web_search',
                args: { query: 'React Native 最新版本' },
              },
            ],
          }),
          usage: null,
          usageSource: 'estimated' as const,
          costMicroCny: 0,
          latencyMs: 5,
          providerRequestId: null,
          finishReason: 'stop',
        };
      }
      finalPrompt = req.messages[0]?.content ?? '';
      return {
        content: '根据深读正文，新版本性能提升 40%。',
        usage: null,
        usageSource: 'estimated' as const,
        costMicroCny: 0,
        latencyMs: 5,
        providerRequestId: null,
        finishReason: 'stop',
      };
    });

    const res = await new JaiOrchestrator().run({
      userMessage: '最新 React Native 发布详情与性能对比',
      history: makeHistory('最新 React Native 发布详情与性能对比'),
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
    expect(webFetchExec).toHaveBeenCalledTimes(2);
    expect(res.trace.steps).toHaveLength(3);
    expect(res.trace.steps[1]?.toolName).toBe('web_fetch');
    expect(res.trace.steps[2]?.toolName).toBe('web_fetch');
    expect(finalPrompt).toContain('性能提升 40%');
  });
});
