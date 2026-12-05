import { describe, expect, it } from '@jest/globals';
import { assembleJaiContext } from '@/services/jai/contextAssembler';
import type { JaiExecutionTrace } from '@/services/jai/types';
import type { ChatMessage } from '@/types/chat';

describe('JAI contextAssembler', () => {
  const history: ChatMessage[] = [
    {
      id: 'u1',
      conversationId: 'c1',
      role: 'user',
      content: '电脑呢？',
      status: 'done',
      isMock: false,
      errorCode: null,
      createdAt: 1,
      updatedAt: 1,
    },
  ];

  it('injects lastVerifiedTrace summary and real-tool-result instruction', () => {
    const lastVerifiedTrace: JaiExecutionTrace = {
      intent: 'plan_and_act',
      intentSource: 'rule',
      modelTierUsed: { fastModel: null, primaryModel: 'deepseek-flash' },
      steps: [
        {
          id: 'step_1',
          title: '查询成本与用量',
          toolName: 'cost_summary',
          args: { range: 'today' },
          riskLevel: 'L0',
          status: 'succeeded',
          retries: 0,
          summary: '手机 4 次 · 电脑端 $0.42',
          outputPreview: '{"mobile":{"requests":4},"desktop_cc_switch":{"connected":true}}',
        },
      ],
      pendingApproval: null,
      summary: '已完成 1 步',
      totalDurationMs: 50,
    };

    const assembled = assembleJaiContext({
      intent: 'plan_and_act',
      baseSystemPrompt: null,
      persona: null,
      memoryContext: null,
      tools: [],
      lastVerifiedTrace,
      stepFindings: ['步骤「查询成本与用量」成功：{"mobile":{"requests":4}}'],
      contextWindowTokens: 16000,
      maxOutputTokens: 1024,
      history,
    });

    expect(assembled.systemPrompt).toContain('[上轮真实工具查询摘要]');
    expect(assembled.systemPrompt).toContain('以上为 Jarvis 真实工具查询结果');
    expect(assembled.systemPrompt).toContain('desktop_cc_switch');
  });
});
