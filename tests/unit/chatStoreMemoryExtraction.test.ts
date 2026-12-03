import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { waitFor } from '@testing-library/react-native';
import { useChatStore } from '@/stores/chatStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import { setJmeRuntime, type JmeRuntime } from '@/services/jme/jmeProvider';
import { DEFAULT_JME_SETTINGS } from '@/types/jme';
import {
  createFakeChatEngine,
  FAKE_REPLY_TEXT,
} from './helpers/fakeChatEngine';

/**
 * JME-6：聊天完成后触发记忆提取的接线测试。
 * 验证：成功回复调度一次；失败回复不调度；去重由服务层保证。
 */

const fakeExtraction = {
  schedule: jest.fn() as jest.Mock,
};

function makeRuntime(): JmeRuntime {
  return {
    client: {} as JmeRuntime['client'],
    tokenStore: {} as JmeRuntime['tokenStore'],
    retrieval: {} as JmeRuntime['retrieval'],
    extraction: fakeExtraction as unknown as JmeRuntime['extraction'],
    getSettings: async () => DEFAULT_JME_SETTINGS,
  };
}

async function waitForGenerationToFinish(): Promise<void> {
  await waitFor(
    () => {
      expect(useChatStore.getState().isGenerating).toBe(false);
    },
    { interval: 20, timeout: 5000 },
  );
}

describe('chatStore memory extraction wiring', () => {
  beforeEach(() => {
    setChatEngine(createFakeChatEngine());
    useChatStore.getState().reset();
    setJmeRuntime(makeRuntime());
    fakeExtraction.schedule.mockClear();
  });

  afterEach(() => {
    setChatEngine(null);
    useChatStore.getState().reset();
    setJmeRuntime(null);
  });

  it('成功回复后调度一次记忆提取', async () => {
    const result = await useChatStore
      .getState()
      .sendMessage('帮我整理今天的工作计划');
    expect(result.ok).toBe(true);
    await waitForGenerationToFinish();
    await waitFor(() => {
      expect(fakeExtraction.schedule).toHaveBeenCalledTimes(1);
    });

    const call = fakeExtraction.schedule.mock.calls[0]?.[0] as {
      userMessage: string;
      assistantMessage: string;
      dedupeKey: string;
    };
    expect(call.userMessage).toBe('帮我整理今天的工作计划');
    expect(call.assistantMessage).toBe(FAKE_REPLY_TEXT);
    expect(call.dedupeKey.length).toBeGreaterThan(0);
  });

  it('生成失败时不调度记忆提取', async () => {
    setChatEngine(
      createFakeChatEngine({
        fail: { phase: 'network', message: '网络不可用' },
      }),
    );
    const result = await useChatStore.getState().sendMessage('一条会失败的消息');
    expect(result.ok).toBe(true);
    await waitForGenerationToFinish();
    expect(fakeExtraction.schedule).not.toHaveBeenCalled();
  });

  it('JME 未初始化时不调度，聊天照常完成', async () => {
    setJmeRuntime(null);
    const result = await useChatStore.getState().sendMessage('JME 未初始化');
    expect(result.ok).toBe(true);
    await waitForGenerationToFinish();
    expect(fakeExtraction.schedule).not.toHaveBeenCalled();
  });

  describe('会话级记忆开关（JME-MEMORY-CONTEXT-01）', () => {
    it('默认会话允许注入记忆', async () => {
      const engine = createFakeChatEngine();
      const run = jest.spyOn(engine, 'run');
      setChatEngine(engine);

      await useChatStore.getState().sendMessage('帮我整理今天的工作计划');
      await waitForGenerationToFinish();

      expect(run.mock.calls[0]?.[0].memoryContextEnabled).toBe(true);
    });

    it('关闭后本次请求不再检索记忆', async () => {
      const engine = createFakeChatEngine();
      const run = jest.spyOn(engine, 'run');
      setChatEngine(engine);

      const conversationId = useChatStore.getState().createConversation();
      useChatStore.getState().setConversationMemoryMode(conversationId, 'off');
      expect(
        useChatStore
          .getState()
          .conversations.find((item) => item.id === conversationId)?.memoryMode,
      ).toBe('off');

      await useChatStore.getState().sendMessage('关闭记忆后的问题');
      await waitForGenerationToFinish();

      expect(run.mock.calls[0]?.[0].memoryContextEnabled).toBe(false);
    });
  });

  it('明确记忆请求会调用 auto-remember，并把回执写入状态', async () => {
    const autoRemember = jest.fn(
      async (_token: string, _input: { text: string; conversationId: string }) => ({
      status: 'SAVED' as const,
      code: 'auto_saved',
      message: '已保存到长期记忆。',
      candidate_id: 'candidate-1',
      memory_id: 'memory-1',
      content: '我喜欢喝咖啡',
      memory_type: 'SEMANTIC' as const,
      sensitive_categories: [],
      error_type: null,
      }),
    );
    const runtime = makeRuntime();
    setJmeRuntime({
      ...runtime,
      getSettings: async () => ({ ...DEFAULT_JME_SETTINGS, enabled: true }),
      tokenStore: {
        readJmeToken: async () => 'test-token',
      } as JmeRuntime['tokenStore'],
      client: { autoRemember } as unknown as JmeRuntime['client'],
    });

    const result = await useChatStore
      .getState()
      .sendMessage('记住我喜欢喝咖啡');
    expect(result.ok).toBe(true);
    await waitForGenerationToFinish();
    await waitFor(() => {
      expect(autoRemember).toHaveBeenCalledTimes(1);
      expect(useChatStore.getState().memoryReceipt?.status).toBe('SAVED');
    });
    const call = autoRemember.mock.calls[0]?.[1] as {
      text: string;
      conversationId: string;
    };
    expect(call.text).toBe('记住我喜欢喝咖啡');
    expect(call.conversationId.length).toBeGreaterThan(0);
  });
});
