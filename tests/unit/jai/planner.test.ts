import { describe, expect, it, jest } from '@jest/globals';
import { generatePlan } from '@/services/jai/planner';
import { JaiToolRegistry } from '@/services/jai/toolRegistry';
import type { JaiCompletionFn } from '@/services/jai/types';

describe('JAI planner', () => {
  const registry = new JaiToolRegistry()
    .register({
      name: 'cost_summary',
      label: '查询成本',
      description: '查询本地成本与 token 用量',
      riskLevel: 'L0',
      allowedArgKeys: ['range'],
      requiredArgKeys: [],
      async execute() {
        return { content: 'ok' };
      },
    })
    .register({
      name: 'pc_bridge_status',
      label: '电脑状态',
      description: '查询电脑工作台状态',
      riskLevel: 'L0',
      allowedArgKeys: [],
      requiredArgKeys: [],
      async execute() {
        return { content: 'ok' };
      },
    });

  it('strips <think>...</think> and markdown fences before extracting JSON', async () => {
    const complete = jest.fn<JaiCompletionFn>(async () => ({
      content: [
        '<think>',
        '用户想看今天的 token 用量，应该调用 cost_summary 工具，range 为 today。',
        '</think>',
        '```json',
        '{"steps":[{"title":"查询今日用量","toolName":"cost_summary","args":{"range":"today"}}]}',
        '```',
      ].join('\n'),
      usage: null,
      usageSource: 'estimated' as const,
      costMicroCny: 10,
      latencyMs: 5,
      providerRequestId: null,
      finishReason: 'stop',
    }));

    const res = await generatePlan({
      userMessage: '我用了多少 token 今天',
      tools: registry.list(),
      toolRegistry: registry,
      complete,
      signal: new AbortController().signal,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.steps).toHaveLength(1);
      expect(res.steps[0]?.toolName).toBe('cost_summary');
      expect(res.steps[0]?.args).toEqual({ range: 'today' });
    }
  });

  it('falls back deterministically to cost_summary when thinking model output is malformed', async () => {
    const complete = jest.fn<JaiCompletionFn>(async () => ({
      content: '<think>思考了一半被截断了，没有输出 JSON',
      usage: null,
      usageSource: 'estimated' as const,
      costMicroCny: 10,
      latencyMs: 5,
      providerRequestId: null,
      finishReason: 'length',
    }));

    const res = await generatePlan({
      userMessage: '我用了多少 token 今天',
      tools: registry.list(),
      toolRegistry: registry,
      complete,
      signal: new AbortController().signal,
    });

    expect(res.ok).toBe(true);
    if (res.ok) {
      expect(res.steps).toHaveLength(1);
      expect(res.steps[0]?.toolName).toBe('cost_summary');
      expect(res.steps[0]?.args).toEqual({ range: 'today' });
      expect(res.steps[0]?.riskLevel).toBe('L0');
    }
  });
});
