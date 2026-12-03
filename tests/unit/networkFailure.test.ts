import { afterEach, beforeEach, describe, expect, it } from '@jest/globals';
import { waitFor } from '@testing-library/react-native';
import { useChatStore } from '@/stores/chatStore';
import { setChatEngine } from '@/services/ai/chatEngineProvider';
import type { ChatMessage } from '@/types/chat';
import {
  createFakeChatEngine,
  FAKE_REPLY_TEXT,
} from './helpers/fakeChatEngine';

/**
 * T06 网络异常测试（自动化部分）。
 *
 * 通过注入可控的 ChatEngine 模拟网络层结果，验证 chatStore 的消息状态是否如实：
 * - 失败绝不伪装成 done；
 * - 未确认结果时不提示完成；
 * - 失败不触发记忆提取；
 * - 网络恢复后可重发并正常完成；
 * - 连续快速发送被去重，不产生重复请求。
 *
 * 真实物理断网、真机超时与 UI 体感不在此覆盖，见报告 NOT TESTED 部分。
 */

async function waitForIdle(): Promise<void> {
  await waitFor(
    () => {
      expect(useChatStore.getState().isGenerating).toBe(false);
    },
    { interval: 20, timeout: 5000 },
  );
}

function messagesOf(conversationId: string): readonly ChatMessage[] {
  return useChatStore.getState().messagesByConversation[conversationId] ?? [];
}

function lastAssistant(conversationId: string): ChatMessage | undefined {
  return messagesOf(conversationId).filter((m) => m.role === 'assistant').at(-1);
}

describe('network failure handling (T06, automated)', () => {
  beforeEach(() => {
    useChatStore.getState().reset();
  });

  afterEach(() => {
    setChatEngine(null);
    useChatStore.getState().reset();
  });

  it('normal send completes and shows the real reply', async () => {
    setChatEngine(createFakeChatEngine());

    const result = await useChatStore.getState().sendMessage('你好');
    expect(result.ok).toBe(true);
    if (!result.ok) {
      return;
    }
    await waitForIdle();

    const reply = lastAssistant(result.conversationId);
    expect(reply?.status).toBe('done');
    expect(reply?.content).toBe(FAKE_REPLY_TEXT);
    expect(useChatStore.getState().lastChatError).toBeNull();
  });

  it('network drop mid-request is marked as error, never done', async () => {
    setChatEngine(
      createFakeChatEngine({
        fail: { phase: 'network', message: '网络连接中断' },
      }),
    );

    const result = await useChatStore.getState().sendMessage('你好');
    if (!result.ok) {
      throw new Error('send should start');
    }
    await waitForIdle();

    const reply = lastAssistant(result.conversationId);
    expect(reply?.status).toBe('error');
    expect(reply?.status).not.toBe('done');
    expect(reply?.errorCode).toBe('network');
    expect(useChatStore.getState().lastChatError?.phase).toBe('network');
  });

  it('request timeout is reported as timeout, not as success', async () => {
    setChatEngine(
      createFakeChatEngine({
        fail: { phase: 'timeout', message: '请求超时' },
      }),
    );

    const result = await useChatStore.getState().sendMessage('你好');
    if (!result.ok) {
      throw new Error('send should start');
    }
    await waitForIdle();

    const reply = lastAssistant(result.conversationId);
    expect(reply?.status).toBe('error');
    expect(reply?.errorCode).toBe('timeout');
    expect(useChatStore.getState().lastChatError?.phase).toBe('timeout');
  });

  it('backend unavailable (HTTP 503) is reported with status code', async () => {
    setChatEngine(
      createFakeChatEngine({
        fail: {
          phase: 'http',
          message: '服务暂不可用',
          httpStatus: 503,
          providerCode: 'service_unavailable',
        },
      }),
    );

    const result = await useChatStore.getState().sendMessage('你好');
    if (!result.ok) {
      throw new Error('send should start');
    }
    await waitForIdle();

    const error = useChatStore.getState().lastChatError;
    expect(error?.phase).toBe('http');
    expect(error?.httpStatus).toBe(503);
    expect(lastAssistant(result.conversationId)?.status).toBe('error');
  });

  it('resending after the network recovers completes normally', async () => {
    // 第一次：网络中断失败。
    setChatEngine(
      createFakeChatEngine({
        fail: { phase: 'network', message: '网络连接中断' },
      }),
    );
    const first = await useChatStore.getState().sendMessage('第一次');
    if (!first.ok) {
      throw new Error('first send should start');
    }
    await waitForIdle();
    expect(lastAssistant(first.conversationId)?.status).toBe('error');

    // 网络恢复：换用正常引擎再次发送。
    setChatEngine(createFakeChatEngine());
    const second = await useChatStore.getState().sendMessage('重新发送');
    if (!second.ok) {
      throw new Error('resend should start');
    }
    await waitForIdle();

    const reply = lastAssistant(second.conversationId);
    expect(reply?.status).toBe('done');
    expect(reply?.content).toBe(FAKE_REPLY_TEXT);
    expect(useChatStore.getState().lastChatError).toBeNull();
  });

  it('rapid consecutive sends are de-duplicated (busy), no duplicate request', async () => {
    const engine = createFakeChatEngine({ chunkDelayMs: 20 });
    setChatEngine(engine);

    const first = await useChatStore.getState().sendMessage('第一条');
    const second = await useChatStore.getState().sendMessage('第二条');
    const third = await useChatStore.getState().sendMessage('第三条');

    expect(first.ok).toBe(true);
    expect(second).toEqual({ ok: false, reason: 'busy' });
    expect(third).toEqual({ ok: false, reason: 'busy' });

    await waitForIdle();
    // 只有第一条真正触发了引擎调用，没有重复提交。
    expect(engine.runCalls).toBe(1);
  });

  it('a failed reply is stored as error and not as a completed reply', async () => {
    setChatEngine(
      createFakeChatEngine({
        fail: { phase: 'network', message: '网络连接中断' },
      }),
    );

    const result = await useChatStore.getState().sendMessage('这是一条足够长的消息用于测试');
    if (!result.ok) {
      throw new Error('send should start');
    }
    await waitForIdle();

    // 只断言消息状态为 error、不是 done。
    // 注意：未直接断言"记忆提取未被调度"，该行为由 chatStore 代码路径保证（失败分支不调用
    // scheduleMemoryExtraction），此处不宣称已被测试覆盖。
    expect(lastAssistant(result.conversationId)?.status).toBe('error');
    expect(lastAssistant(result.conversationId)?.status).not.toBe('done');
  });
});
